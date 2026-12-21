import "server-only";
import https from "node:https";
import tls from "node:tls";
import type { Duplex } from "node:stream";

// Cliente de SAP Business One Service Layer (skill sap-service-layer-lectura).
// - Solo servidor. Credenciales solo por variables de entorno.
// - Certificado autofirmado: se acepta solo el certificado cuya huella SHA-256 es SAP_SL_CERT_SHA256
//   (certificate pinning). Nunca se apaga la validación TLS de forma global.
// - Este archivo solo expone lectura (GET). Las escrituras aprobadas viven en ./escritura.ts.

type Config = {
  base: URL; // termina en "/" (p. ej. https://host:50000/b1s/v1/)
  companyDb: string;
  usuario: string;
  clave: string;
  huella: string; // hex en mayúsculas, sin separadores
};

export class ErrorSap extends Error {
  readonly status: number;
  readonly codigo: string | number | null;
  constructor(mensaje: string, status: number, codigo: string | number | null = null) {
    super(mensaje);
    this.name = "ErrorSap";
    this.status = status;
    this.codigo = codigo;
  }
}

const normalizarHuella = (h: string) => h.replace(/[^0-9a-f]/gi, "").toUpperCase();

let config: Config | null = null;

function leerConfig(): Config {
  if (config) return config;
  const faltan = ["SAP_BASE_URL", "SAP_COMPANY_DB", "SAP_USERNAME", "SAP_PASSWORD", "SAP_SL_CERT_SHA256"].filter(
    (k) => !process.env[k]?.trim(),
  );
  if (faltan.length) throw new Error(`Falta configurar la conexión a SAP: ${faltan.join(", ")}.`);

  // Se acepta la URL con o sin "/Login" al final.
  const texto = process.env.SAP_BASE_URL!.trim().replace(/\/+$/, "").replace(/\/Login$/i, "");
  const base = new URL(`${texto}/`);
  if (base.protocol !== "https:") throw new Error("SAP_BASE_URL debe usar https.");

  const huella = normalizarHuella(process.env.SAP_SL_CERT_SHA256!);
  if (huella.length !== 64) throw new Error("SAP_SL_CERT_SHA256 no es una huella SHA-256 válida.");

  config = {
    base,
    companyDb: process.env.SAP_COMPANY_DB!.trim(),
    usuario: process.env.SAP_USERNAME!.trim(),
    clave: process.env.SAP_PASSWORD!,
    huella,
  };
  return config;
}

/** Base de datos (compañía) de SAP a la que apunta la app. */
export function companiaSap(): string {
  return leerConfig().companyDb;
}

// Agente HTTPS que abre la conexión, compara la huella del certificado y solo entonces entrega el socket.
// Así ningún byte de la petición (ni la clave del login) sale hacia un servidor con otro certificado.
class AgenteFijado extends https.Agent {
  private readonly huella: string;
  constructor(huella: string) {
    super({ keepAlive: true, maxSockets: 4 });
    this.huella = huella;
  }
  createConnection(
    opciones: tls.ConnectionOptions,
    listo?: (err: Error | null, socket: Duplex) => void,
  ): Duplex | null | undefined {
    const socket = tls.connect({ ...opciones, rejectUnauthorized: false });
    const alFallar = (err: Error) => listo?.(err, socket);
    socket.once("error", alFallar);
    socket.once("secureConnect", () => {
      socket.off("error", alFallar);
      const recibida = normalizarHuella(socket.getPeerCertificate()?.fingerprint256 ?? "");
      if (recibida !== this.huella) {
        const err = new Error("El certificado del servidor de SAP no coincide con SAP_SL_CERT_SHA256. Conexión rechazada.");
        socket.on("error", () => undefined); // el error se informa por el callback, no como evento suelto
        socket.destroy();
        listo?.(err, socket);
        return;
      }
      listo?.(null, socket);
    });
    return undefined; // se entrega por el callback cuando la huella está verificada
  }
}

let agente: AgenteFijado | null = null;
const obtenerAgente = () => (agente ??= new AgenteFijado(leerConfig().huella));

type Respuesta = { status: number; cookies: string[]; cuerpo: unknown };

const TIEMPO_MAXIMO_MS = 60_000;

/** SAP no respondió (tiempo agotado o conexión cortada): no se sabe si hizo algo. */
export class ErrorSinRespuesta extends Error {}

const esSinRespuesta = (e: unknown) =>
  e instanceof ErrorSinRespuesta ||
  (e instanceof Error && /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EPIPE|socket hang up/i.test(`${(e as NodeJS.ErrnoException).code ?? ""} ${e.message}`));

function peticion(
  metodo: "GET" | "POST" | "PATCH",
  ruta: string,
  opciones: { cuerpo?: unknown; cookie?: string; encabezados?: Record<string, string> } = {},
): Promise<Respuesta> {
  const { base } = leerConfig();
  const url = new URL(ruta.replace(/^\/+/, ""), base);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
    return Promise.reject(new Error("Ruta de SAP fuera del Service Layer configurado."));
  }
  const datos = opciones.cuerpo === undefined ? undefined : Buffer.from(JSON.stringify(opciones.cuerpo));

  return new Promise((resolver, rechazar) => {
    const req = https.request(
      url,
      {
        method: metodo,
        agent: obtenerAgente(),
        headers: {
          Accept: "application/json",
          ...(datos ? { "Content-Type": "application/json", "Content-Length": String(datos.length) } : {}),
          ...(opciones.cookie ? { Cookie: opciones.cookie } : {}),
          ...opciones.encabezados,
        },
      },
      (res) => {
        const trozos: Buffer[] = [];
        res.on("data", (t: Buffer) => trozos.push(t));
        res.on("end", () => {
          const texto = Buffer.concat(trozos).toString("utf8");
          let cuerpo: unknown = texto;
          if (texto) {
            try {
              cuerpo = JSON.parse(texto);
            } catch {
              // se deja el texto tal cual
            }
          }
          const sc = res.headers["set-cookie"];
          resolver({ status: res.statusCode ?? 0, cookies: Array.isArray(sc) ? sc : sc ? [sc] : [], cuerpo });
        });
        res.on("error", rechazar);
      },
    );
    req.setTimeout(TIEMPO_MAXIMO_MS, () => req.destroy(new ErrorSinRespuesta("SAP no respondió a tiempo.")));
    req.on("error", rechazar);
    if (datos) req.write(datos);
    req.end();
  });
}

function mensajeDeError(cuerpo: unknown): { texto: string; codigo: string | number | null } {
  const e = (cuerpo as { error?: { code?: string | number; message?: string | { value?: string } } })?.error;
  if (e) {
    const texto = typeof e.message === "string" ? e.message : (e.message?.value ?? "");
    return { texto, codigo: e.code ?? null };
  }
  return { texto: typeof cuerpo === "string" ? cuerpo.slice(0, 300) : "", codigo: null };
}

function errorDeRespuesta(r: Respuesta, accion: string): ErrorSap {
  const { texto, codigo } = mensajeDeError(r.cuerpo);
  if (/LOG_BACKUP|registro de transacciones|transaction log/i.test(texto)) {
    return new ErrorSap(
      "SAP no está recibiendo conexiones: el registro de transacciones de la base está lleno. Avise al administrador de SAP.",
      r.status,
      codigo,
    );
  }
  if (/update the exchange rate|actualizar el tipo de cambio/i.test(texto)) {
    return new ErrorSap(
      `SAP no tiene cargada la tasa de cambio del día y no deja ${accion}. Pida a Contabilidad que la cargue y vuelva a intentar.`,
      r.status,
      codigo,
    );
  }
  if (/posting period locked|periodo contable bloqueado/i.test(texto)) {
    return new ErrorSap(
      `El periodo contable de hoy está bloqueado en SAP (${leerConfig().companyDb}) y no deja ${accion}. Pida a Contabilidad que lo desbloquee y vuelva a intentar.`,
      r.status,
      codigo,
    );
  }
  return new ErrorSap(`SAP respondió ${r.status} al ${accion}${texto ? `: ${texto}` : "."}`, r.status, codigo);
}

// ===== Sesión (una por compañía) =====
// Normalmente solo se usa la compañía de SAP_COMPANY_DB. La única excepción es leer la tasa de cambio de
// Firplak_SA para copiarla a la compañía de pruebas (ver escritura.ts, asegurarTasaPruebas).
type Sesion = { cookie: string; vence: number };
const sesiones = new Map<string, Sesion>();
const iniciando = new Map<string, Promise<Sesion>>();

async function iniciarSesion(compania: string): Promise<Sesion> {
  const c = leerConfig();
  const login = () => peticion("POST", "Login", { cuerpo: { CompanyDB: compania, UserName: c.usuario, Password: c.clave } });
  // El primer login después de un rato sin uso a veces no responde en 60 s y el siguiente sí (lecciones, «SAP»).
  // Iniciar sesión no crea documentos, así que se reintenta una vez.
  let r: Respuesta;
  try {
    r = await login();
  } catch (e) {
    if (!esSinRespuesta(e)) throw e;
    console.warn(`SAP no respondió al iniciar sesión en ${compania}; se reintenta una vez.`);
    r = await login();
  }
  if (r.status !== 200) throw errorDeRespuesta(r, "iniciar sesión");
  const galletas = r.cookies
    .map((g) => g.split(";")[0].trim())
    .filter((g) => /^(B1SESSION|ROUTEID)=/.test(g));
  if (!galletas.some((g) => g.startsWith("B1SESSION="))) {
    throw new ErrorSap("SAP no devolvió la sesión (B1SESSION).", r.status);
  }
  const minutos = Number((r.cuerpo as { SessionTimeout?: number })?.SessionTimeout) || 30;
  return { cookie: galletas.join("; "), vence: Date.now() + Math.max(1, minutos - 5) * 60_000 };
}

async function obtenerSesion(compania: string, forzar = false): Promise<Sesion> {
  const actual = sesiones.get(compania);
  if (!forzar && actual && Date.now() < actual.vence) return actual;
  let promesa = iniciando.get(compania);
  if (!promesa) {
    promesa = iniciarSesion(compania).finally(() => iniciando.delete(compania));
    iniciando.set(compania, promesa);
  }
  const nueva = await promesa;
  sesiones.set(compania, nueva);
  return nueva;
}

/** Ejecuta una petición con la sesión; ante 401 inicia sesión de nuevo una sola vez. Uso interno del módulo sap. */
export async function conSesion(
  metodo: "GET" | "POST" | "PATCH",
  ruta: string,
  opciones: { cuerpo?: unknown; encabezados?: Record<string, string>; compania?: string } = {},
): Promise<Respuesta> {
  const compania = opciones.compania ?? leerConfig().companyDb;
  let s = await obtenerSesion(compania);
  let r: Respuesta;
  try {
    r = await peticion(metodo, ruta, { ...opciones, cookie: s.cookie });
  } catch (e) {
    // Solo las lecturas se reintentan: una escritura sin respuesta se verifica en SAP antes de repetirla.
    if (metodo !== "GET" || !esSinRespuesta(e)) throw e;
    console.warn(`SAP no respondió a ${ruta.split("?")[0]}; se reintenta una vez.`);
    r = await peticion(metodo, ruta, { ...opciones, cookie: s.cookie });
  }
  if (r.status === 401) {
    s = await obtenerSesion(compania, true);
    r = await peticion(metodo, ruta, { ...opciones, cookie: s.cookie });
  }
  if (r.status >= 200 && r.status < 300) {
    sesiones.set(compania, { ...s, vence: Math.max(s.vence, Date.now() + 20 * 60_000) });
  }
  return r;
}

// ===== Lectura =====

/** GET de una sola respuesta (una entidad o una página). */
export async function slGet<T>(ruta: string): Promise<T> {
  const r = await conSesion("GET", ruta);
  if (r.status !== 200) throw errorDeRespuesta(r, "consultar");
  return r.cuerpo as T;
}

/** GET que recorre todas las páginas (odata.nextLink) con tope de páginas. */
export async function slGetTodo<T>(ruta: string, { tamPagina = 200, maxPaginas = 50 } = {}): Promise<T[]> {
  const filas: T[] = [];
  let siguiente: string | null = ruta;
  for (let pagina = 0; siguiente; pagina++) {
    if (pagina >= maxPaginas) throw new Error(`La consulta a SAP superó ${maxPaginas} páginas; acote el filtro.`);
    const r = await conSesion("GET", siguiente, { encabezados: { Prefer: `odata.maxpagesize=${tamPagina}` } });
    if (r.status !== 200) throw errorDeRespuesta(r, "consultar");
    const cuerpo = r.cuerpo as { value?: T[]; "odata.nextLink"?: string; "@odata.nextLink"?: string };
    filas.push(...(cuerpo.value ?? []));
    siguiente = cuerpo["odata.nextLink"] ?? cuerpo["@odata.nextLink"] ?? null;
  }
  return filas;
}

/** Cuenta registros de una entidad con un filtro OData. */
export async function slContar(entidad: string, filtro?: string): Promise<number> {
  const q = filtro ? `?$filter=${encodeURIComponent(filtro)}` : "";
  const r = await slGet<number | string>(`${entidad}/$count${q}`);
  return Number(r);
}

/** Cierra la sesión (para scripts). En la app la sesión se reutiliza. */
export async function slCerrarSesion(): Promise<void> {
  const abiertas = [...sesiones.values()];
  sesiones.clear();
  for (const s of abiertas) await peticion("POST", "Logout", { cookie: s.cookie }).catch(() => undefined);
  agente?.destroy();
  agente = null;
}

export { errorDeRespuesta };
