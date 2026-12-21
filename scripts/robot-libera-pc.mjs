// Robot de Libera en el PC. Para cuando la app corre en Vercel, donde no hay Edge visible para el reCAPTCHA.
// Uso (en el PC de quien carga, con el repositorio y `npm install`):  npm run robot:libera
//
// Cada 5 segundos le pregunta a la app si hay un envío en cola (/api/robot-libera/tomar). Si hay, abre Edge aquí,
// escribe usuario y clave de Libera, espera a que la persona marque «No soy un robot» y dé «Ingresar», y sigue solo
// (mismo robot que la app: src/lib/conciliacion-libera/robot-libera-nucleo.ts). Cada paso se reporta a la app
// (/api/robot-libera/avance), que lo muestra en la página de la carga.
//
// Variables (en .env.local de este PC; nunca se imprimen):
//   FINANCIERA_URL       dirección de la app, p. ej. https://financiera-mu.vercel.app
//   LIBERA_ROBOT_TOKEN   la misma llave configurada en Vercel (mínimo 32 caracteres)
//   LIBERA_URL, LIBERA_USUARIO, LIBERA_CLAVE   credenciales de Libera (solo viven en este PC)
// Ficha: llm-wiki/procesos/conciliacion-libera.md, sección 6d.
// En un PC sin el proyecto se usa el kit (npm run robot:kit): este mismo programa, con la configuración en
// configuracion.env y el núcleo ya convertido a JavaScript junto a él.
import fs from "node:fs";

const [mayor] = process.versions.node.split(".").map(Number);
if (mayor < 22) {
  console.error(`Este programa necesita Node.js 22 o más nuevo (hay ${process.versions.node}). Instala la versión LTS de https://nodejs.org`);
  process.exit(1);
}

const ARCHIVOS_CONFIG = [".env.local", ".env.robot", "configuracion.env"];
for (const archivo of ARCHIVOS_CONFIG) if (fs.existsSync(archivo)) process.loadEnvFile(archivo);

const NUCLEO = "../src/lib/conciliacion-libera/robot-libera-nucleo.ts"; // el kit lo reemplaza por ./robot-libera-nucleo.mjs
const { subirArchivoALibera, credencialesLiberaPresentes } = await import(NUCLEO);

const ESPERA_MS = 5_000;
const ESPERA_FALLA_MS = 20_000;
const hora = () => new Date().toLocaleTimeString("es-CO", { hour12: false });
const decir = (texto) => console.log(`[${hora()}] ${texto}`);
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

const base = (process.env.FINANCIERA_URL ?? "").trim().replace(/\/+$/, "");
const llave = (process.env.LIBERA_ROBOT_TOKEN ?? "").trim();
const faltan = [];
let url;
try {
  url = new URL(base);
  if (url.protocol !== "https:" && url.hostname !== "localhost") faltan.push("FINANCIERA_URL debe usar https");
} catch {
  faltan.push("FINANCIERA_URL");
}
if (llave.length < 32) faltan.push("LIBERA_ROBOT_TOKEN (mínimo 32 caracteres)");
if (!credencialesLiberaPresentes()) faltan.push("LIBERA_URL, LIBERA_USUARIO y LIBERA_CLAVE");
if (faltan.length) {
  console.error(`Falta configurar (${ARCHIVOS_CONFIG.filter((a) => fs.existsSync(a)).join(", ") || "no hay archivo de configuración"}): ${faltan.join("; ")}.`);
  process.exit(1);
}

const encabezados = { authorization: `Bearer ${llave}`, "content-type": "application/json" };

async function pedir(ruta, cuerpo) {
  return fetch(`${base}/api/robot-libera/${ruta}`, {
    method: "POST", headers: encabezados, body: JSON.stringify(cuerpo ?? {}), signal: AbortSignal.timeout(60_000),
  });
}

/** Reporta un paso. El resultado final se reintenta varias veces: si no llega, la carga no se confirma sola. */
async function reportar(envio, a) {
  const final = ["enviada", "revisar", "error"].includes(a.estado);
  const intentos = final ? 6 : 2;
  for (let i = 1; i <= intentos; i++) {
    try {
      const r = await pedir("avance", { envio, estado: a.estado, paso: a.paso ?? null, mensaje: a.mensaje ?? null, cantidad: a.cantidad ?? null });
      if (r.ok) break;
      const detalle = await r.json().catch(() => ({}));
      decir(`La app no aceptó el avance (${r.status}${detalle.error ? `: ${detalle.error}` : ""}).`);
      if (r.status === 401 || r.status === 409) break;
    } catch (e) {
      decir(`No se pudo reportar el avance a la app (${e instanceof Error ? e.message : "error"}).`);
    }
    if (i < intentos) await dormir(5_000 * i);
  }
  if (a.paso || a.estado !== "en_proceso") decir(`Envío #${envio}: ${a.paso ?? a.estado}${a.mensaje ? ` — ${a.mensaje}` : ""}`);
}

let trabajando = false;
let pidioSalir = false;
process.on("SIGINT", () => {
  if (trabajando && !pidioSalir) {
    pidioSalir = true;
    decir("Hay un envío a Libera en curso: se cierra al terminar (y después de dar «Salir» en Libera). Ctrl+C otra vez fuerza el cierre.");
    return;
  }
  process.exit(trabajando ? 130 : 0);
});

decir(`Robot de Libera listo. Revisando envíos en ${url.host} cada ${ESPERA_MS / 1000} segundos. Deja esta ventana abierta.`);
let avisoFalla = false;
while (!pidioSalir || trabajando) {
  let respuesta;
  try {
    respuesta = await pedir("tomar");
  } catch (e) {
    if (!avisoFalla) decir(`No se pudo contactar la app (${e instanceof Error ? e.message : "error"}); se reintenta.`);
    avisoFalla = true;
    await dormir(ESPERA_FALLA_MS);
    continue;
  }
  if (respuesta.status === 204) {
    if (avisoFalla) decir("Conexión con la app recuperada.");
    avisoFalla = false;
    if (pidioSalir) break;
    await dormir(ESPERA_MS);
    continue;
  }
  if (!respuesta.ok) {
    const detalle = await respuesta.json().catch(() => ({}));
    decir(`La app respondió ${respuesta.status}${detalle.error ? `: ${detalle.error}` : ""}.`);
    if (respuesta.status === 401 || respuesta.status === 503) {
      console.error("Revisa que LIBERA_ROBOT_TOKEN sea igual aquí y en Vercel.");
      process.exit(1);
    }
    await dormir(ESPERA_FALLA_MS);
    continue;
  }

  const t = await respuesta.json();
  decir(`Envío #${t.envio} de la carga #${t.carga} (${t.archivo}, ${t.cantidad} facturas). Abriendo Libera: marca «No soy un robot» y da «Ingresar».`);
  trabajando = true;
  try {
    await subirArchivoALibera(
      { archivo: t.archivo, libro: Buffer.from(t.libro, "base64"), cantidad: t.cantidad },
      (a) => reportar(t.envio, a),
      t.aviso ?? undefined,
    );
  } finally {
    trabajando = false;
  }
  decir("Listo. Esperando el siguiente envío.");
}
decir("Robot de Libera cerrado.");
