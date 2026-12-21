// Ensayo del robot de Libera (By Finaktiva). NUNCA da «Enviar»: sirve para conocer las pantallas reales y ajustar el robot.
// Uso:
//   node scripts/libera-ensayo.mjs                         → entra y llega a Facturas › Carga de Facturas
//   node scripts/libera-ensayo.mjs --archivo "<ruta.xlsx>"  → además elige el archivo y marca las opciones del cuadro
//                                                             «Confirmar Tipos de Documentos» (sin dar Continuar)
//   node scripts/libera-ensayo.mjs --continuar ...          → da «Continuar» en ese cuadro y se detiene ANTES de «Enviar»
//   El navegador se abre visible: Libera tiene reCAPTCHA y lo marca una persona (no se salta).
// Lee LIBERA_URL, LIBERA_USUARIO y LIBERA_CLAVE de .env.local. Usa el Edge instalado (playwright-core, sin descargas).
// Guarda capturas en .cache/libera/ensayo-<fecha>/ (fuera de git) y muestra qué botones y campos ve en cada paso.
// Nunca imprime la contraseña ni lo que se escribe en los campos.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const raiz = process.cwd();
process.loadEnvFile(path.join(raiz, ".env.local"));
const { LIBERA_URL: url, LIBERA_USUARIO: usuario, LIBERA_CLAVE: clave } = process.env;
const faltan = ["LIBERA_URL", "LIBERA_USUARIO", "LIBERA_CLAVE"].filter((k) => !process.env[k]?.trim());
if (faltan.length) { console.error(`Faltan en .env.local: ${faltan.join(", ")}`); process.exit(1); }

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const archivo = arg("--archivo");
const continuar = process.argv.includes("--continuar");
// Libera tiene reCAPTCHA en el inicio de sesión: no se salta. El navegador se abre visible, el robot escribe usuario y
// clave, y una persona marca «No soy un robot» y da Ingresar. Desde ahí sigue el robot.
const ver = true;
const ESPERA_CAPTCHA_MS = 300000;
if (archivo && !fs.existsSync(archivo)) { console.error(`No existe el archivo: ${archivo}`); process.exit(1); }

const carpeta = path.join(raiz, ".cache", "libera", `ensayo-${new Date().toISOString().replace(/[:.]/g, "-")}`);
fs.mkdirSync(carpeta, { recursive: true });
let paso = 0;

const navegador = await chromium.launch({ channel: "msedge", headless: !ver, args: ["--start-maximized"] });
let pagina = await (await navegador.newContext({ acceptDownloads: false, locale: "es-CO", viewport: null })).newPage();
pagina.setDefaultTimeout(20000);
// Cuadros del navegador (alert/confirm): Playwright los cancela solo si nadie los atiende. Se muestran y solo se acepta
// el de «sesión ya iniciada» (para cerrar la anterior y seguir); el resto se cancela. El ensayo nunca da Enviar.
const atenderDialogo = (d) => {
  const texto = d.message().replace(/\s+/g, " ").slice(0, 300);
  const sesion = /sesi[oó]n/i.test(texto) || saliendo;
  console.log(`    Cuadro de Libera (${d.type()}): «${texto}» → ${sesion || d.type() === "alert" ? "aceptar" : "cancelar"}`);
  (sesion || d.type() === "alert" ? d.accept() : d.dismiss()).catch(() => {});
};
pagina.context().on("page", (p) => p.on("dialog", atenderDialogo));
pagina.on("dialog", atenderDialogo);

/** Captura + inventario de lo visible (botones, enlaces, campos, radios) en la página y sus marcos, sin valores. */
async function foto(nombre) {
  const abiertas = pagina.context().pages().filter((p) => !p.isClosed());
  if (abiertas.length > 1) {
    const actual = pagina;
    for (const [i, p] of abiertas.entries()) { pagina = p; await fotoUna(`${nombre}-ventana${i + 1}`); }
    pagina = abiertas.includes(actual) ? actual : abiertas.at(-1);
    return;
  }
  await fotoUna(nombre);
}

async function guardarHtml(nombre) {
  for (const [i, marco] of pagina.frames().entries()) {
    const html = await marco.content().catch(() => "");
    if (html) fs.writeFileSync(path.join(carpeta, `${String(paso).padStart(2, "0")}-${nombre}-marco${i}-${(marco.name() || "principal").replace(/[^\w-]/g, "")}.html`), html);
  }
}

async function fotoUna(nombre) {
  paso++;
  await guardarHtml(nombre).catch(() => {});
  if (pagina.isClosed()) pagina = pagina.context().pages().filter((p) => !p.isClosed()).at(-1) ?? pagina;
  const f = path.join(carpeta, `${String(paso).padStart(2, "0")}-${nombre}.png`);
  await pagina.screenshot({ path: f, fullPage: true });
  console.log(`\n[${paso}] ${nombre} → ${path.relative(raiz, f)}`);
  console.log(`    URL: ${new URL(pagina.url()).origin}${new URL(pagina.url()).pathname}  (ventanas abiertas: ${pagina.context().pages().length})`);
  for (const marco of pagina.frames()) {
    const items = await marco.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const t = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || e.title || "").trim().replace(/\s+/g, " ").slice(0, 60);
      const out = [];
      for (const e of document.querySelectorAll("button, a, input, select, textarea, [role=button], [role=menuitem]")) {
        if (!vis(e) && e.type !== "file") continue;
        const tipo = e.tagName.toLowerCase() + (e.type ? `[${e.type}]` : "");
        const texto = ["password", "text", "email"].includes(e.type) ? `(campo${e.name ? " " + e.name : ""}${e.id ? " #" + e.id : ""})` : t(e);
        if (texto) out.push(`${tipo}: ${texto}`);
      }
      for (const e of document.querySelectorAll("img, input[type=image], [onclick]")) {
        if (!vis(e)) continue;
        const x = (e.getAttribute("alt") || e.getAttribute("title") || e.innerText || (e.getAttribute("src") || "").split("/").pop() || "").trim().replace(/\s+/g, " ").slice(0, 50);
        if (x) out.push(`${e.tagName.toLowerCase()}${e.getAttribute("onclick") ? "[onclick]" : ""}: ${x}`);
      }
      for (const e of document.querySelectorAll("div, span, td, li, label")) {
        if (e.children.length || !vis(e)) continue;
        const x = (e.innerText || "").trim().replace(/\s+/g, " ");
        if (x && x.length <= 40 && !/\d{3,}/.test(x)) out.push(`texto: ${x}`);
      }
      return [...new Set(out)].slice(0, 70);
    }).catch(() => []);
    if (items.length) console.log(`    ${marco === pagina.mainFrame() ? "página" : "marco " + (marco.name() || new URL(marco.url()).pathname)}: ${items.join(" | ")}`);
  }
}

/** Busca un elemento en la página o en cualquiera de sus marcos (Libera puede usar iframes). */
async function enMarcos(crear) {
  const paginas = [pagina, ...pagina.context().pages().filter((p) => p !== pagina)].filter((p) => !p.isClosed());
  for (const p of paginas) {
    for (const marco of p.frames()) {
      const l = crear(marco).first();
      if (await l.count().catch(() => 0)) {
        if (p !== pagina) { console.log(`    (encontrado en otra ventana: ${new URL(p.url()).pathname})`); pagina = p; await p.bringToFront(); }
        return l;
      }
    }
  }
  return null;
}

// REGLA: una vez dentro de Libera, NUNCA se cierra el navegador sin haber dado «Salir» y comprobado que la sesión se
// cerró. Si la sesión queda abierta, Libera bloquea la cuenta un tiempo. Si no se logra, la ventana queda abierta para
// que una persona dé «Salir» a mano, y el script espera a que la cierre.
let dentro = false;
let saliendo = false;

/** Da «Salir» en la ventana de Libera que lo tenga y comprueba que volvió al inicio de sesión. */
async function cerrarSesion() {
  const nombre = /^[^\p{L}\d]*(Salir|Cerrar sesi[oó]n)\s*$/iu;
  for (const p of pagina.context().pages().filter((x) => !x.isClosed()).reverse()) {
    for (const marco of p.frames()) {
      const boton = marco.getByRole("link", { name: nombre }).or(marco.getByRole("button", { name: nombre }))
        .or(marco.getByText(nombre)).or(marco.locator("a[href*='closeSession'], img[src*='boton_salir']")).first();
      if (!(await boton.count().catch(() => 0))) continue;
      saliendo = true;
      await p.bringToFront().catch(() => {});
      await boton.click({ timeout: 5000 }).catch((e) => console.log(`    No se pudo pulsar «Salir»: ${e.message.split("\n")[0]}`));
      // Confirmación: alguna ventana muestra el inicio de sesión, o se cerraron todas.
      for (let i = 0; i < 20; i++) {
        await new Promise((ok) => setTimeout(ok, 1000));
        const abiertas = pagina.context().pages().filter((x) => !x.isClosed());
        if (!abiertas.length) return true;
        for (const x of abiertas) {
          if (/Login\.jsp/i.test(x.url())) return true;
          if (await x.locator("input[type=password]").count().catch(() => 0)) return true;
        }
      }
      console.log("    Se pulsó «Salir» pero Libera no volvió al inicio de sesión.");
      return false;
    }
  }
  console.log("    No encontré el botón «Salir».");
  return false;
}

/** Ventana abierta cuyo texto (en cualquier marco) cumple el patrón. */
async function paginaCon(patron) {
  for (const p of pagina.context().pages()) {
    if (p.isClosed()) continue;
    for (const m of p.frames()) {
      const t = await m.evaluate(() => document.body?.innerText ?? "").catch(() => "");
      if (patron.test(t)) return p;
    }
  }
  return null;
}
let homologado = false;
/** Pantalla «HOMOLOGACIÓN COLUMNAS LIBERA VS COLUMNAS PROPIAS» (ventana fileLoad/invoiceLoad): su «Enviar» solo
 *  confirma las columnas y abre los tipos de documento (desarrollador, 2026-12-18). Nunca se usa en la pantalla de filtros. */
async function enviarHomologacion() {
  if (homologado) return false;
  const p = await paginaCon(/HOMOLOGACI[ÓO]N COLUMNAS/i);
  if (!p || (await paginaCon(/FILTROS COLUMNAS/i)) === p) return false;
  for (const m of p.frames()) {
    const b = m.getByRole("button", { name: /^\s*Enviar\s*$/i }).or(m.locator("input[type=button][value='Enviar' i], input[type=submit][value='Enviar' i]")).filter({ visible: true }).first();
    if (await b.count().catch(() => 0)) {
      const antes = pagina; pagina = p; await foto("homologacion"); pagina = antes;
      console.log("    Homologación de columnas → Enviar.");
      await b.click();
      homologado = true;
      return true;
    }
  }
  return false;
}

/** Radio visible en cualquier ventana o marco. */
async function buscarRadio(selector) {
  return enMarcos((m) => m.locator(selector).filter({ visible: true })).catch(() => null);
}

try {
  await pagina.goto(url, { waitUntil: "domcontentloaded" });
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await foto("inicio-sesion");

  const campoClave = await enMarcos((m) => m.locator("input[type=password]"));
  if (!campoClave) throw new Error("No encontré el campo de contraseña en la página de inicio.");
  const campoUsuario = await enMarcos((m) => m.locator("input[type=text], input[type=email], input:not([type])").filter({ visible: true }));
  if (!campoUsuario) throw new Error("No encontré el campo de usuario.");
  await campoUsuario.fill(usuario);
  await campoClave.fill(clave);
  await pagina.bringToFront();
  console.log("\n>>> Marca «No soy un robot» y da «Ingresar» en la ventana de Libera (tienes 5 minutos).");
  // Espera a que la persona entre: alguna pestaña abierta deja de tener campo de contraseña y ya no es Login.jsp.
  // Se revisa cada segundo y en todas las pestañas, porque Libera navega (y puede abrir otra ventana) al dar Ingresar.
  const inicio = Date.now();
  let entro = null;
  let ultimoAviso = "";
  while (!entro && Date.now() - inicio < ESPERA_CAPTCHA_MS) {
    await new Promise((ok) => setTimeout(ok, 1000));
    for (const p of pagina.context().pages()) {
      if (p.isClosed()) continue;
      const estado = await p.evaluate(() => ({
        clave: Boolean(document.querySelector("input[type=password]")),
        aviso: (document.querySelector(".error, .alert, .mensaje, #mensaje, [role=alert]")?.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 200),
      })).catch(() => null);
      if (!estado) continue; // navegando
      if (estado.aviso && estado.aviso !== ultimoAviso) { ultimoAviso = estado.aviso; console.log(`    Libera dice: «${estado.aviso}»`); const antes = pagina; pagina = p; await foto("aviso-libera").catch(() => {}); pagina = antes; }
      if (!estado.clave && !/Login\.jsp/i.test(p.url())) { entro = p; break; }
    }
    if (pagina.context().pages().every((p) => p.isClosed())) throw new Error("Se cerró la ventana de Libera antes de entrar.");
  }
  if (!entro) throw new Error("No se completó el inicio de sesión en 5 minutos (reCAPTCHA sin marcar, clave incorrecta o sesión anterior todavía abierta).");
  pagina = entro;
  dentro = true;
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await pagina.waitForTimeout(2000);
  await foto("despues-de-entrar");

  // Menú de Libera (marco leftFrame): imágenes armadas con dhtml-menu-builder. «Facturas» es la imagen
  // pagador_facturas.png y su opción «Carga de Facturas» ejecuta startFunction('/otc/manualLoad.start&createNewProcess=true').
  // Se espera hasta 60 s a que aparezca (después de entrar la pantalla queda gris unos segundos).
  let menuFacturas = null;
  for (let i = 0; i < 60 && !menuFacturas; i++) {
    menuFacturas = await enMarcos((m) => m.locator("div[style*='pagador_facturas.png'] a, img[src*='pagador_facturas.png']").filter({ visible: true })).catch(() => null);
    if (!menuFacturas) await pagina.waitForTimeout(1000);
  }
  await foto("menu");
  if (!menuFacturas) throw new Error("No encontré el menú «Facturas» (imagen pagador_facturas) en Libera.");
  await menuFacturas.click();
  await pagina.waitForTimeout(1000);
  // El submenú aparece en leftFrame al pulsar «Facturas»: se espera hasta 10 s antes de usar la acción directa.
  let carga = null;
  for (let i = 0; i < 10 && !carga; i++) {
    carga = await enMarcos((m) => m.getByRole("link", { name: /^\s*Carga de Facturas\s*$/i }).filter({ visible: true })).catch(() => null);
    if (!carga) await pagina.waitForTimeout(1000);
  }
  if (carga) {
    console.log("    Clic en «Carga de Facturas» del menú.");
    await carga.click();
  } else {
    // Misma acción que la opción del menú, si el submenú no se deja pulsar.
    let hecho = false;
    for (const p of pagina.context().pages()) for (const m of p.frames()) {
      if (hecho) break;
      hecho = await m.evaluate(() => { if (typeof window.startFunction !== "function") return false; window.startFunction("/otc/manualLoad.start&createNewProcess=true"); return true; }).catch(() => false);
    }
    if (!hecho) throw new Error("No encontré «Carga de Facturas» ni la función del menú.");
    console.log("    «Carga de Facturas» abierta con la acción del menú (startFunction).");
  }
  await pagina.waitForLoadState("networkidle").catch(() => {});
  await pagina.waitForTimeout(3000);
  await foto("carga-de-facturas");

  let entradaArchivo = null;
  for (let i = 0; i < 30 && !entradaArchivo; i++) {
    entradaArchivo = await enMarcos((m) => m.locator("input[type=file]")).catch(() => null);
    if (!entradaArchivo) await pagina.waitForTimeout(1000);
  }
  console.log(`\n    Campo «Elegir archivos»: ${entradaArchivo ? "encontrado" : "NO encontrado"}`);

  if (archivo && entradaArchivo) {
    await entradaArchivo.setInputFiles(archivo);
    await pagina.waitForTimeout(2500);
    await foto("archivo-elegido");
    // El cuadro «Confirmar Tipos de Documentos» sale al pulsar «Cargar» (junto a «Elegir archivos»).
    let opcion = await buscarRadio("input[name='documentTypesToUpload'][value='I&C']");
    if (!opcion) {
      const cargar = await enMarcos((m) => m.locator("input[type=button][value='Cargar' i], input[type=submit][value='Cargar' i]").or(m.getByRole("button", { name: /^\s*Cargar\s*$/i })).filter({ visible: true }));
      if (!cargar) throw new Error("No encontré el botón «Cargar».");
      console.log("    Clic en «Cargar».");
      await cargar.click();
      for (let i = 0; i < 60 && !opcion; i++) {
        await pagina.waitForTimeout(1000);
        // Aviso informativo de Libera («…debe contener una hoja sola»): se acepta solo ese.
        const aviso = await enMarcos((m) => m.getByText(/debe contener una hoja sola/i).filter({ visible: true })).catch(() => null);
        if (aviso) {
          const aceptar = await enMarcos((m) => m.getByRole("button", { name: /^\s*Aceptar\s*$/i }).or(m.locator("input[type=button][value='Aceptar' i]")).filter({ visible: true }));
          if (aceptar) { console.log("    Aviso «una hoja sola» → Aceptar."); await aceptar.click(); continue; }
        }
        // «Confirmar Envío: ¿El archivo a cargar contiene una Estructura usada previamente?» → Sí (desarrollador, 2026-12-18).
        const estructura = await enMarcos((m) => m.getByText(/Estructura usada previamente/i).filter({ visible: true })).catch(() => null);
        if (estructura) {
          const si = await enMarcos((m) => m.getByRole("button", { name: /^\s*S[ií]\s*$/i }).or(m.locator("input[type=button][value='Si' i], input[type=button][value='Sí' i]")).filter({ visible: true }));
          if (si) { console.log("    «Estructura usada previamente» → Sí."); await foto("estructura-previa"); await si.click(); continue; }
        }
        if (await enviarHomologacion()) continue;
        opcion = await buscarRadio("input[name='documentTypesToUpload'][value='I&C']");
      }
      await foto("despues-de-cargar");
    }
    if (opcion) {
      // Cuadro «Confirmar Tipos de Documentos»: radios sin etiqueta. «Facturas y Notas Crédito» = I&C; al marcarlo aparece
      // la naturaleza: «Facturas con valor Positivo y Notas Crédito con valor Negativo» = IP.
      await opcion.check();
      let naturaleza = null;
      for (let i = 0; i < 10 && !naturaleza; i++) { await pagina.waitForTimeout(500); naturaleza = await buscarRadio("input[name='documentNatureToUpload'][value='IP']"); }
      if (naturaleza) await naturaleza.check(); else console.log("    No encontré «Facturas con valor Positivo y Notas Crédito con valor Negativo».");
      await foto("tipos-de-documento");
      if (continuar) {
        const boton = await enMarcos((m) => m.getByRole("button", { name: /^\s*Continuar\s*$/i }).or(m.locator("input[type=button][value='Continuar' i]")).filter({ visible: true }));
        if (!boton) console.log("    No encontré «Continuar».");
        else {
          await boton.click();
          let filtros = null;
          for (let i = 0; i < 60 && !filtros; i++) { await pagina.waitForTimeout(1000); filtros = await paginaCon(/FILTROS COLUMNAS|Cantidad Facturas en/i); }
          if (filtros) {
            pagina = filtros;
            await filtros.bringToFront().catch(() => {});
            await filtros.waitForTimeout(2000);
            const texto = (await Promise.all(filtros.frames().map((m) => m.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join(" ");
            const cantidad = [...texto.matchAll(/Cantidad\s+Facturas\s+en\s*:?\s*[A-Z]{3}\s*=\s*([\d.,]+)/gi)].map((x) => x[0]);
            console.log(`    Pantalla de filtros: ${cantidad.join(" | ") || "no se leyó «Cantidad Facturas»"}`);
          } else console.log("    No apareció la pantalla de filtros en 60 s.");
          await foto("despues-de-continuar");
        }
        console.log("\n    ENSAYO: me detengo aquí. No se dio el «Enviar» final.");
      }
    } else {
      console.log("\n    No apareció el cuadro «Confirmar Tipos de Documentos» (ver la captura).");
    }
  }
} catch (e) {
  console.error(`\nFalló: ${e instanceof Error ? e.message : e}`);
  if (e instanceof Error && e.stack && !/inicio de sesión|ventana|menú|Carga de Facturas/.test(e.message)) console.error(e.stack.split("\n").slice(0, 3).join("\n"));
  await foto("error").catch((x) => console.error(`    (No se pudo tomar la captura del error: ${x instanceof Error ? x.message.split("\n")[0] : x})`));
  process.exitCode = 1;
} finally {
  if (!dentro) {
    await navegador.close();
  } else if (await cerrarSesion().catch(() => false)) {
    console.log("\n    Sesión de Libera cerrada con «Salir».");
    await foto("sesion-cerrada").catch(() => {});
    await navegador.close();
  } else {
    await foto("sin-salir").catch(() => {});
    console.log("\n>>> NO PUDE CERRAR LA SESIÓN. NO cierres la ventana con la X: da «Salir» en Libera (arriba a la derecha).");
    console.log("    Dejo el navegador abierto; cuando hayas dado «Salir», cierra la ventana y el ensayo termina.");
    const limite = Date.now() + 30 * 60_000;
    while (navegador.isConnected() && pagina.context().pages().some((p) => !p.isClosed()) && Date.now() < limite) {
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  }
  console.log(`\nCapturas en ${path.relative(raiz, carpeta)}`);
}
