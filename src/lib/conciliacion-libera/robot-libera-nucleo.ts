// Núcleo del robot de Libera: solo Node y Playwright, sin Supabase, SharePoint ni alias «@/». Lo usan el servidor de la
// app (robot-libera.ts, cuando corre en el PC de quien carga) y el programa local del PC (scripts/robot-libera-pc.mjs,
// cuando la app corre en Vercel). Node lo carga directo (quita los tipos): solo «import type» y nada de sintaxis que
// genere código (enum, parámetros «public» en constructores).
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Browser, BrowserContext, Frame, Locator, Page } from "playwright-core";
import type { EstadoEnvio, Evidencia } from "./types";

// Robot que sube un archivo de carga a Libera (By Finaktiva). Ficha: llm-wiki/procesos/conciliacion-libera.md.
//
// Libera tiene reCAPTCHA en el inicio de sesión y NO se salta: el robot abre Edge visible en el equipo donde corre la
// app, escribe usuario y clave (de .env.local, nunca se registran) y una persona marca «No soy un robot» y da Ingresar.
// Desde ahí el robot sigue solo: Facturas › Carga de Facturas › elige el archivo › «Facturas y Notas Crédito» +
// «Facturas con valor Positivo y Notas Crédito con valor Negativo» › Continuar › pantalla «FILTROS COLUMNAS ARCHIVO
// PROPIO» › comprueba que «Cantidad Facturas» sea igual a la carga › Enviar.
// No se toman capturas. La copia del Excel en SharePoint y el registro del avance (financiera.libera_envios) los hace
// quien llama: robot-libera.ts (sesión del usuario) o la API /api/robot-libera (programa del PC).

const ESPERA_INGRESO_MS = 5 * 60_000;
const ESPERA_PANTALLA_MS = 60_000;

/** El robot necesita las credenciales de Libera en el entorno y un Edge visible en el equipo. */
export function credencialesLiberaPresentes(): boolean {
  return ["LIBERA_URL", "LIBERA_USUARIO", "LIBERA_CLAVE"].every((k) => Boolean(process.env[k]?.trim()));
}

// Un solo robot a la vez por servidor: Libera es una sola cuenta y una sola ventana.
let ocupado = false;
export const robotOcupado = () => ocupado;

/** Archivo a subir: nombre, contenido (.xlsx) y cuántas facturas tiene. */
export type TrabajoLibera = { archivo: string; libro: Uint8Array; cantidad: number };
export type Avance = { estado: EstadoEnvio; paso?: string; mensaje?: string; cantidad?: number | null; archivos?: Evidencia[] };

class Detener extends Error {
  estado: "error" | "revisar";
  constructor(estado: "error" | "revisar", mensaje: string) { super(mensaje); this.estado = estado; }
}

/**
 * Sube un archivo a Libera y reporta cada paso con `avanzar` (el último llamado es el resultado final: enviada, revisar
 * o error). No lanza errores. `avisoInicial` se suma al primer mensaje (p. ej. si no se guardó la copia en SharePoint).
 */
export async function subirArchivoALibera(datos: TrabajoLibera, avanzar: (a: Avance) => Promise<void>, avisoInicial?: string): Promise<void> {
  if (ocupado) {
    await avanzar({ estado: "error", mensaje: "Ya hay otro envío a Libera en curso en este equipo. Espera a que termine y reintenta." });
    return;
  }
  ocupado = true;
  let navegador: Browser | null = null;
  const carpetaTmp = await fs.mkdtemp(path.join(os.tmpdir(), "financiera-libera-"));
  let pagina: Page | null = null;
  // REGLA: una vez dentro de Libera, NUNCA se cierra el navegador sin haber dado «Salir» y comprobado que la sesión se
  // cerró (si queda abierta, Libera bloquea la cuenta un tiempo). Si no se logra, la ventana queda abierta para que una
  // persona dé «Salir» a mano.
  const sesion = { dentro: false, saliendo: false };
  let resultado: Avance | null = null;
  // Después de responder «Sí» la carga ya pudo entrar a Libera: un error de ahí en adelante es «revisar», no «error».
  let respondioSi = false;

  try {
    // 1. Archivo exacto que se sube (generado desde las filas guardadas de la carga, igual que la descarga).
    const rutaLocal = path.join(carpetaTmp, datos.archivo.replace(/[\\/:*?"<>|]/g, "_"));
    await fs.writeFile(rutaLocal, datos.libro);
    await avanzar({ estado: "en_proceso", paso: "Abriendo Libera", mensaje: avisoInicial });

    // 2. Inicio de sesión: el robot llena usuario y clave; la persona marca el reCAPTCHA y da Ingresar.
    // Playwright se carga solo aquí: importarlo al inicio del módulo rompe las páginas en Vercel (no empaca sus archivos).
    const { chromium } = await import("playwright-core");
    navegador = await chromium.launch({ channel: "msedge", headless: false, args: ["--start-maximized"] })
      .catch(() => { throw new Detener("error", "No se pudo abrir Microsoft Edge en el equipo donde corre la app."); });
    const contexto = await navegador.newContext({ locale: "es-CO", viewport: null, acceptDownloads: false });
    pagina = await contexto.newPage();
    pagina.setDefaultTimeout(20_000);
    const dialogos: string[] = [];
    let enviando = false;
    const aceptarTodo = () => enviando || sesion.saliendo;
    contexto.on("page", (p) => p.on("dialog", (d) => manejarDialogo(d, dialogos, aceptarTodo)));
    pagina.on("dialog", (d) => manejarDialogo(d, dialogos, aceptarTodo));

    // Libera puede tardar en abrir (red lenta, proxy de la empresa): hasta 60 s y un reintento antes de rendirse.
    let abrio = false;
    for (let intento = 1; intento <= 2 && !abrio; intento++) {
      abrio = await pagina.goto(process.env.LIBERA_URL!, { waitUntil: "domcontentloaded", timeout: 60_000 }).then(() => true, (e: unknown) => {
        console.error(`Libera: no abrió (intento ${intento})`, e instanceof Error ? e.message.split("\n")[0] : e);
        return false;
      });
    }
    if (!abrio) {
      throw new Detener("error", "Libera no abrió en este PC (no respondió en 2 intentos de 60 segundos). Revisa que este PC tenga internet y que en Edge abra la dirección de LIBERA_URL; si en Edge tampoco abre, puede ser el proxy o el firewall de la red.");
    }
    await pagina.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    const campoClave = await enMarcos(pagina, (m) => m.locator("input[type=password]"));
    const campoUsuario = await enMarcos(pagina, (m) => m.locator("input[type=text], input[type=email], input:not([type])").filter({ visible: true }));
    if (!campoClave || !campoUsuario) throw new Detener("error", "No se encontró el formulario de inicio de sesión de Libera.");
    await campoUsuario.fill(process.env.LIBERA_USUARIO!);
    await campoClave.fill(process.env.LIBERA_CLAVE!);
    await pagina.bringToFront();
    await avanzar({ estado: "esperando_ingreso", paso: "Marca «No soy un robot» y da «Ingresar» en la ventana de Libera (5 minutos)" });
    // Libera navega (y puede abrir otra ventana) al dar Ingresar: se revisan todas las pestañas cada segundo.
    const entro = await esperar(async () => {
      if (contexto.pages().every((p) => p.isClosed())) throw new Detener("error", "Se cerró la ventana de Libera antes de entrar.");
      for (const p of contexto.pages()) {
        if (p.isClosed() || /Login\.jsp/i.test(p.url())) continue;
        const conClave = await p.evaluate(() => Boolean(document.querySelector("input[type=password]"))).catch(() => true);
        if (!conClave) return p;
      }
      return null;
    }, ESPERA_INGRESO_MS);
    if (!entro) throw new Detener("error", "No se completó el inicio de sesión en Libera en 5 minutos (reCAPTCHA sin marcar, clave incorrecta o una sesión anterior todavía abierta).");
    pagina = entro;
    sesion.dentro = true;
    await pagina.waitForLoadState("networkidle").catch(() => {});
    await pagina.waitForTimeout(1500);
    await avanzar({ estado: "en_proceso", paso: "Entró a Libera" });

    // 3. Facturas › Carga de Facturas.
    // Menú (marco leftFrame, dhtml-menu-builder): «Facturas» es la imagen pagador_facturas.png y su opción «Carga de
    // Facturas» ejecuta startFunction('/otc/manualLoad.start&createNewProcess=true'). Tarda en aparecer después de entrar.
    const menu = await esperar(() => enMarcos(pagina!, (m) => m.locator("div[style*='pagador_facturas.png'] a, img[src*='pagador_facturas.png']").filter({ visible: true })), ESPERA_PANTALLA_MS);
    if (!menu) throw new Detener("error", "No apareció el menú «Facturas» después de entrar.");
    await menu.click();
    await pagina.waitForTimeout(1000);
    const opcionCarga = await esperar(() => enMarcos(pagina!, (m) => m.getByRole("link", { name: /^\s*Carga de Facturas\s*$/i }).filter({ visible: true })), 10_000);
    if (opcionCarga) await opcionCarga.click();
    else {
      // Misma acción que la opción del menú, si el submenú no se deja pulsar.
      let hecho = false;
      for (const m of contexto.pages().flatMap((p) => p.frames())) {
        if (hecho) break;
        hecho = await m.evaluate(() => {
          const w = window as unknown as { startFunction?: (ruta: string) => void };
          if (typeof w.startFunction !== "function") return false;
          w.startFunction("/otc/manualLoad.start&createNewProcess=true");
          return true;
        }).catch(() => false);
      }
      if (!hecho) throw new Detener("error", "No apareció «Carga de Facturas» en el menú.");
    }
    await pagina.waitForLoadState("networkidle").catch(() => {});
    await pagina.waitForTimeout(1500);

    // 4. Elegir archivo y confirmar tipos de documento.
    const entrada = await esperar(() => enMarcos(pagina!, (m) => m.locator("input[type=file]")), 30_000);
    if (!entrada) throw new Detener("error", "No apareció el botón «Elegir archivos» en Carga de Facturas.");
    await entrada.setInputFiles(rutaLocal);
    await avanzar({ estado: "en_proceso", paso: "Archivo elegido" });
    // El cuadro «Confirmar Tipos de Documentos» sale al pulsar «Cargar» (junto a «Elegir archivos»).
    let homologado = false;
    let tipo = await buscarRadio(pagina, TIPO_DOCUMENTOS);
    if (!tipo) {
      const cargar = await enMarcos(pagina, (m) => m.locator("input[type=button][value='Cargar' i], input[type=submit][value='Cargar' i]").or(m.getByRole("button", { name: /^\s*Cargar\s*$/i })).filter({ visible: true }));
      if (!cargar) throw new Detener("error", "No apareció el botón «Cargar» después de elegir el archivo.");
      await cargar.click();
      tipo = await esperar(async () => {
        // Aviso informativo de Libera («…debe contener una hoja sola»): se acepta solo ese.
        const aviso = await enMarcos(pagina!, (m) => m.getByText(/debe contener una hoja sola/i).filter({ visible: true })).catch(() => null);
        if (aviso) {
          const aceptar = await enMarcos(pagina!, (m) => m.getByRole("button", { name: /^\s*Aceptar\s*$/i }).or(m.locator("input[type=button][value='Aceptar' i]")).filter({ visible: true }));
          if (aceptar) { await aceptar.click(); return null; }
        }
        // «Confirmar Envío: ¿El archivo a cargar contiene una Estructura usada previamente?» → Sí (desarrollador, 2026-12-18).
        const estructura = await enMarcos(pagina!, (m) => m.getByText(/Estructura usada previamente/i).filter({ visible: true })).catch(() => null);
        if (estructura) {
          const si = await enMarcos(pagina!, (m) => m.getByRole("button", { name: /^\s*S[ií]\s*$/i }).or(m.locator("input[type=button][value='Si' i], input[type=button][value='Sí' i]")).filter({ visible: true }));
          if (si) { await si.click(); return null; }
        }
        if (!homologado && await enviarHomologacion(contexto)) { homologado = true; return null; }
        return buscarRadio(pagina!, TIPO_DOCUMENTOS);
      }, 60_000);
    }
    if (!tipo) throw new Detener("error", "No apareció el cuadro «Confirmar Tipos de Documentos».");
    await tipo.check();
    // Al marcar «Facturas y Notas Crédito» aparece la naturaleza de los documentos.
    const naturaleza = await esperar(() => buscarRadio(pagina!, NATURALEZA_DOCUMENTOS), 5_000);
    if (!naturaleza) throw new Detener("error", "No apareció la opción «Facturas con valor Positivo y Notas Crédito con valor Negativo».");
    await naturaleza.check();
    await avanzar({ estado: "en_proceso", paso: "Tipos de documento marcados" });
    const continuar = await enMarcos(pagina, (m) => m.getByRole("button", { name: /^\s*Continuar\s*$/i }).or(m.locator("input[type=button][value='Continuar' i]")).filter({ visible: true }));
    if (!continuar) throw new Detener("error", "No apareció el botón «Continuar».");
    await continuar.click();

    // 5. Pantalla «FILTROS COLUMNAS ARCHIVO PROPIO» (puede abrir en la misma pestaña o en una nueva).
    const filtros = await esperar(async () => {
      for (const p of contexto.pages()) {
        if (/Homologacion\/Filtros/i.test(p.url())) return p;
        if (await p.getByText(/FILTROS COLUMNAS/i).count().catch(() => 0)) return p;
      }
      return null;
    }, ESPERA_PANTALLA_MS);
    if (!filtros) throw new Detener("error", `Libera no mostró la pantalla de filtros después de «Continuar».${dialogos.length ? ` Mensaje: ${dialogos.join(" / ")}` : ""}`);
    pagina = filtros;
    await filtros.bringToFront();
    await filtros.waitForLoadState("networkidle").catch(() => {});
    await filtros.waitForTimeout(1500);

    // 6. Control antes de enviar: Libera debe leer la misma cantidad de facturas que tiene la carga.
    const texto = await textoPagina(filtros);
    const cantidad = leerCantidad(texto);
    if (cantidad === null) throw new Detener("error", "No se pudo leer «Cantidad Facturas» en la pantalla de filtros de Libera. No se envió.");
    if (cantidad !== datos.cantidad) {
      throw new Detener("error", `Libera leyó ${cantidad} facturas y la carga tiene ${datos.cantidad}. No se envió: revisa el archivo.`);
    }
    await avanzar({ estado: "en_proceso", paso: `Libera leyó ${cantidad} facturas; enviando`, cantidad });

    // 7. Enviar. Desde aquí se aceptan los cuadros de confirmación de Libera.
    // «Enviar» final de la pantalla de filtros: input#botonEnviar (enviarFormulario('PROCESAR')).
    const enviar = await enMarcosDe(filtros, (m) => m.locator("#botonEnviar"));
    if (!enviar) throw new Detener("error", "No apareció el botón «Enviar» en la pantalla de filtros.");
    enviando = true;
    const momentoEnvio = Date.now();
    await enviar.click();
    // Libera pide confirmar en un cuadro de la página: «Confirmar Envío — Resumen de las facturas a procesar: Cantidad
    // Facturas en COP = N … ¿Está seguro que desea continuar?» Sí/No. Solo se pulsa «Sí» si N es igual a la carga.
    const resumen = await esperar(async () => {
      for (const m of filtros.frames()) {
        const t = await m.evaluate(() => document.body?.innerText ?? "").catch(() => "");
        if (/Resumen de las facturas a procesar/i.test(t) && /desea continuar/i.test(t)) return { marco: m, texto: t.replace(/\s+/g, " ") };
      }
      return null;
    }, 30_000);
    if (!resumen) throw new Detener("revisar", "Se dio «Enviar» pero Libera no mostró el resumen de confirmación. Revisa en Libera si quedó cargada.");
    const enResumen = leerCantidadResumen(resumen.texto);
    if (enResumen !== datos.cantidad) {
      const no = resumen.marco.getByRole("button", { name: /^\s*No\s*$/i }).or(resumen.marco.locator("input[type=button][value='No' i]")).filter({ visible: true }).first();
      await no.click({ timeout: 5000 }).catch(() => {});
      throw new Detener("error", `El resumen de Libera dice ${enResumen ?? "?"} facturas y la carga tiene ${datos.cantidad}. Se respondió «No»: no se envió.`);
    }
    await avanzar({ estado: "en_proceso", paso: `Libera confirma ${enResumen} facturas; respondiendo «Sí»` });
    const si = resumen.marco.getByRole("button", { name: /^\s*S[ií]\s*$/i }).or(resumen.marco.locator("input[type=button][value='Si' i], input[type=button][value='Sí' i]")).filter({ visible: true }).first();
    if (!(await si.count().catch(() => 0))) throw new Detener("revisar", "No se encontró «Sí» en la confirmación de Libera. Respóndela a mano y confirma la carga.");
    await si.click();
    respondioSi = true;
    // Libera cierra la ventana de filtros al enviar: se espera sin usarla (con ella cerrada, waitForTimeout falla).
    await filtros.waitForLoadState("networkidle").catch(() => {});
    await new Promise((ok) => setTimeout(ok, 5000));
    await avanzar({ estado: "en_proceso", paso: "Enviado; verificando en la lista de procesos de carga de Libera" });

    // 8. Verificación: «Lista de Procesos de Carga» (Facturas › Carga de Facturas) debe mostrar el archivo TERMINADO,
    //    con las mismas facturas cargadas y 0 errores. Es la única condición para dar la carga por enviada.
    const verificado = await verificarProceso(contexto, datos.archivo, datos.cantidad, momentoEnvio);
    const avisos = dialogos.length ? ` Libera dijo: ${dialogos.join(" / ").slice(0, 300)}` : "";
    if (verificado.fila?.estado === "TERMINADO" && verificado.fila.errores === 0 && verificado.fila.cargadas === datos.cantidad) {
      resultado = { estado: "enviada", paso: "Enviada a Libera", mensaje: `Libera: ${verificado.fila.cargadas} facturas cargadas, 0 errores, TERMINADO.` };
    } else if (verificado.fila) {
      const f = verificado.fila;
      resultado = { estado: "revisar", paso: "Enviada; Libera no la muestra completa", mensaje: `Libera: ${f.procesadas ?? "?"} procesadas, ${f.cargadas ?? "?"} cargadas, ${f.errores ?? "?"} errores, estado ${f.estado || "?"}. Revisa el detalle en Libera.${avisos}` };
    } else {
      resultado = { estado: "revisar", paso: "Se dio «Enviar»; confirma en Libera que quedó cargada", mensaje: `No se encontró el archivo en la lista de procesos de carga de Libera.${avisos}` };
    }
  } catch (e) {
    const detener = e instanceof Detener ? e : respondioSi
      ? new Detener("revisar", `Se respondió «Sí» en Libera, pero el robot falló al verificar: ${e instanceof Error ? e.message.split("\n")[0].slice(0, 300) : "error desconocido"}. Revisa en Libera › Carga de Facturas si el archivo quedó TERMINADO y confirma la carga.`)
      : new Detener("error", `El robot falló en un paso inesperado: ${e instanceof Error ? e.message.split("\n")[0].slice(0, 300) : "error desconocido"}. Reintenta; si se repite, avisa al administrador con este mensaje.`);
    if (!(e instanceof Detener)) console.error("Libera: error del robot", e instanceof Error ? e.message : e);
    resultado = { estado: detener.estado, mensaje: detener.message };
  } finally {
    const final: Avance = resultado ?? { estado: "error", mensaje: "El robot terminó sin resultado." };
    let cerrar = true;
    if (navegador && sesion.dentro) {
      sesion.saliendo = true;
      const salio = await cerrarSesion(navegador).catch(() => false);
      if (!salio) {
        cerrar = false;
        final.mensaje = `${final.mensaje ? final.mensaje + " " : ""}NO se pudo cerrar la sesión de Libera: da «Salir» en la ventana de Libera y después ciérrala.`;
      }
    }
    await avanzar(final);
    if (navegador && cerrar) await navegador.close().catch(() => {});
    else if (navegador) {
      // Se deja abierto hasta que la persona cierre la ventana (máximo 30 minutos); mientras, no se inicia otro envío.
      const limite = Date.now() + 30 * 60_000;
      while (navegador.isConnected() && navegador.contexts().some((c) => c.pages().some((p) => !p.isClosed())) && Date.now() < limite) {
        await new Promise((ok) => setTimeout(ok, 2000));
      }
    }
    await fs.rm(carpetaTmp, { recursive: true, force: true }).catch(() => {});
    ocupado = false;
  }
}

/** Da «Salir» en la ventana de Libera que lo tenga y comprueba que volvió al inicio de sesión. */
async function cerrarSesion(navegador: Browser): Promise<boolean> {
  const nombre = /^[^\p{L}\d]*(Salir|Cerrar sesi[oó]n)\s*$/iu;
  const abiertas = () => navegador.contexts().flatMap((c) => c.pages()).filter((p) => !p.isClosed());
  for (const p of abiertas().reverse()) {
    const boton = await enMarcosDe(p, (m) => m.getByRole("link", { name: nombre }).or(m.getByRole("button", { name: nombre }))
      .or(m.getByText(nombre)).or(m.locator("a[href*='closeSession'], img[src*='boton_salir']")));
    if (!boton) continue;
    await p.bringToFront().catch(() => {});
    await boton.click({ timeout: 5000 }).catch(() => {});
    for (let i = 0; i < 20; i++) {
      await new Promise((ok) => setTimeout(ok, 1000));
      const quedan = abiertas();
      if (!quedan.length) return true;
      for (const x of quedan) {
        if (/Login\.jsp/i.test(x.url())) return true;
        if (await x.locator("input[type=password]").count().catch(() => 0)) return true;
      }
    }
    console.error("Libera: se pulsó «Salir» pero no volvió al inicio de sesión.");
    return false;
  }
  console.error("Libera: no se encontró el botón «Salir».");
  return false;
}

function manejarDialogo(d: import("playwright-core").Dialog, dialogos: string[], enviando: () => boolean) {
  dialogos.push(d.message().replace(/\s+/g, " ").slice(0, 300));
  // Antes de «Enviar» solo se acepta el aviso de «sesión ya iniciada» (cierra la anterior y sigue); después de
  // «Enviar» se acepta todo (es la confirmación del envío).
  const aceptar = enviando() || d.type() === "alert" || /sesi[oó]n/i.test(d.message());
  void (aceptar ? d.accept() : d.dismiss()).catch(() => {});
}

/** Busca un elemento en la página y sus marcos y, si no está, en las demás ventanas de Libera (abre la app en otra ventana). */
async function enMarcos(p: Page, crear: (m: Frame) => Locator): Promise<Locator | null> {
  for (const otra of [p, ...p.context().pages().filter((x) => x !== p)]) {
    if (otra.isClosed()) continue;
    const l = await enMarcosDe(otra, crear);
    if (l) { if (otra !== p) await otra.bringToFront().catch(() => {}); return l; }
  }
  return null;
}
async function enMarcosDe(p: Page, crear: (m: Frame) => Locator): Promise<Locator | null> {
  for (const marco of p.frames()) {
    const l = crear(marco).first();
    if (await l.count().catch(() => 0)) return l;
  }
  return null;
}

/** Ventana abierta cuyo texto (en cualquier marco) cumple el patrón. */
async function paginaCon(contexto: BrowserContext, patron: RegExp): Promise<Page | null> {
  for (const p of contexto.pages()) {
    if (p.isClosed()) continue;
    for (const m of p.frames()) {
      const t = await m.evaluate(() => document.body?.innerText ?? "").catch(() => "");
      if (patron.test(t)) return p;
    }
  }
  return null;
}

/** Pantalla «HOMOLOGACIÓN COLUMNAS LIBERA VS COLUMNAS PROPIAS» (ventana fileLoad/invoiceLoad): su «Enviar» solo
 *  confirma las columnas y abre los tipos de documento (desarrollador, 2026-12-18). Nunca se usa en la pantalla de filtros. */
async function enviarHomologacion(contexto: BrowserContext): Promise<boolean> {
  const p = await paginaCon(contexto, /HOMOLOGACI[ÓO]N COLUMNAS/i);
  if (!p || (await paginaCon(contexto, /FILTROS COLUMNAS/i)) === p) return false;
  const b = await enMarcosDe(p, (m) => m.getByRole("button", { name: /^\s*Enviar\s*$/i }).or(m.locator("input[type=button][value='Enviar' i], input[type=submit][value='Enviar' i]")).filter({ visible: true }));
  if (!b) return false;
  await b.click();
  return true;
}

// Cuadro «Confirmar Tipos de Documentos» (radios sin etiqueta propia): «Facturas y Notas Crédito» y, al marcarlo,
// «Facturas con valor Positivo y Notas Crédito con valor Negativo».
const TIPO_DOCUMENTOS = "input[name='documentTypesToUpload'][value='I&C']";
const NATURALEZA_DOCUMENTOS = "input[name='documentNatureToUpload'][value='IP']";

/** Radio visible en cualquier ventana o marco de Libera. */
async function buscarRadio(p: Page, selector: string): Promise<Locator | null> {
  return enMarcos(p, (m) => m.locator(selector).filter({ visible: true })).catch(() => null);
}

async function esperar<T>(buscar: () => Promise<T | null>, ms: number): Promise<T | null> {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const r = await buscar().catch((e) => { if (e instanceof Detener) throw e; return null; });
    if (r) return r;
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  return null;
}

async function textoPagina(p: Page): Promise<string> {
  const partes = await Promise.all(p.frames().map((m) => m.evaluate(() => document.body?.innerText ?? "").catch(() => "")));
  return partes.join("\n").replace(/\s+/g, " ");
}

/** «Cantidad Facturas en: COP = 12» → 12 (suma si hay varias monedas). */
export function leerCantidad(texto: string): number | null {
  const encontrados = [...texto.matchAll(/Cantidad\s+Facturas\s+en\s*:?\s*[A-Z]{3}\s*=\s*([\d.,]+)/gi)].map((m) => Number(m[1].replace(/[.,]/g, "")));
  const validos = encontrados.filter((x) => Number.isFinite(x));
  return validos.length ? validos.reduce((a, b) => a + b, 0) : null;
}

type FilaProceso = { nombre: string; procesadas: number | null; cargadas: number | null; errores: number | null; estado: string };

/** Busca el archivo en «Lista de Procesos de Carga» (pulsa «Consultar» cada 10 s, hasta 5 minutos). Primero sale
 *  PENDIENTE con 0 procesadas y después TERMINADO. */
async function verificarProceso(contexto: BrowserContext, archivo: string, esperadas: number, desde: number): Promise<{ fila: FilaProceso | null; pagina: Page | null }> {
  // Libera guarda el nombre con «.xls» aunque se suba «.xlsx»: se compara sin extensión.
  const sinExtension = (t: string) => t.trim().toLowerCase().replace(/\.xlsx?$/, "");
  const nombre = sinExtension(archivo);
  let ultima: FilaProceso | null = null;
  let donde: Page | null = null;
  const fin = Date.now() + 5 * 60_000;
  let abierta = false;
  while (Date.now() < fin) {
    let marco: Frame | null = null;
    for (const p of contexto.pages().filter((x) => !x.isClosed())) {
      for (const m of p.frames()) {
        if (await m.getByText(/Lista de Procesos de Carga/i).count().catch(() => 0)) { marco = m; donde = p; break; }
      }
      if (marco) break;
    }
    if (!marco && !abierta) {
      // Volver a Facturas › Carga de Facturas con la acción del menú.
      for (const m of contexto.pages().filter((x) => !x.isClosed()).flatMap((p) => p.frames())) {
        abierta = await m.evaluate(() => {
          const w = window as unknown as { startFunction?: (ruta: string) => void };
          if (typeof w.startFunction !== "function") return false;
          w.startFunction("/otc/manualLoad.start&createNewProcess=true");
          return true;
        }).catch(() => false);
        if (abierta) break;
      }
    } else if (marco) {
      await marco.locator("input[type=button][value='Consultar' i]").first().click({ timeout: 5000 }).catch(() => {});
      await marco.waitForTimeout(3000);
      const filas = await marco.evaluate(() => [...document.querySelectorAll("tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim()))).catch(() => [] as string[][]);
      const num = (x: string | undefined) => (x && /^\d+$/.test(x) ? Number(x) : null);
      for (const c of filas) {
        // Columnas: Fecha y hora | Nombre archivo | Procesadas | Cargadas | Errores | Estado | Detalle.
        // Mismo nombre (sin extensión) y registrada después de «Enviar»: evita confundirla con una carga manual del mismo día.
        const i = c.findIndex((t) => sinExtension(t) === nombre);
        if (i < 1) continue;
        const cuando = fechaLibera(c[i - 1]);
        if (cuando === null || cuando < desde - 2 * 60_000) continue;
        ultima = { nombre: c[i], procesadas: num(c[i + 1]), cargadas: num(c[i + 2]), errores: num(c[i + 3]), estado: (c[i + 4] ?? "").toUpperCase() };
        break; // la primera es la más reciente
      }
      if (ultima?.estado === "TERMINADO" && (ultima.cargadas === esperadas || (ultima.errores ?? 0) > 0)) break;
    }
    await new Promise((ok) => setTimeout(ok, 10_000));
  }
  return { fila: ultima, pagina: donde };
}

const MESES_LIBERA: Record<string, number> = { jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, oct: 10, nov: 11, dec: 12, dic: 12 };
/** «18/Dec/2026 10:33:45» (hora de Colombia) → milisegundos. */
function fechaLibera(texto: string): number | null {
  const m = texto.match(/(\d{1,2})\/([A-Za-z]{3})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})/);
  const mes = m ? MESES_LIBERA[m[2].toLowerCase()] : undefined;
  if (!m || !mes) return null;
  const iso = `${m[3]}-${String(mes).padStart(2, "0")}-${m[1].padStart(2, "0")}T${m[4].padStart(2, "0")}:${m[5]}:${m[6]}-05:00`;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

/** «Cantidad Facturas en COP = 7» del resumen de confirmación (sin «:» a diferencia de la pantalla de filtros).
 *  El cuadro sale en el mismo marco que la barra inferior «Cantidad Facturas en: COP = 7»: solo se lee el tramo entre
 *  «Resumen de las facturas a procesar» y «desea continuar», o se sumaría dos veces (28 en vez de 14). */
export function leerCantidadResumen(textoCompleto: string): number | null {
  const inicio = textoCompleto.search(/Resumen de las facturas a procesar/i);
  if (inicio < 0) return null;
  const resto = textoCompleto.slice(inicio);
  const fin = resto.search(/desea continuar/i);
  const texto = fin < 0 ? resto : resto.slice(0, fin);
  const m = [...texto.matchAll(/Cantidad\s+Facturas\s+en\s*:?\s*[A-Z]{3}\s*=\s*([\d.,]+)/gi)].map((x) => Number(x[1].replace(/[.,]/g, "")));
  return m.length ? m.reduce((a, b) => a + b, 0) : null;
}
