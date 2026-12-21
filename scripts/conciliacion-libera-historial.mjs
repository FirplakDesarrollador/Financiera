// Importa a financiera.libera_historial las filas de los «Archivo de Carga *.xlsx» ya subidos a Libera antes de la app.
// Uso:
//   1. node scripts/descargar-sharepoint.mjs conciliacion-libera "sitio:FPKTesoreriayCartera902/TESORERIA/CONFIRMING/Archivos carga facturas"
//   2. node scripts/conciliacion-libera-historial.mjs            (muestra el resumen sin escribir)
//      node scripts/conciliacion-libera-historial.mjs --importar (escribe en Supabase con SUPABASE_SERVICE_ROLE_KEY)
// Idempotente: la tabla tiene unique (archivo_item_id, fila) y aquí se ignoran los repetidos. Nunca borra ni actualiza.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const raiz = process.cwd();
process.loadEnvFile(path.join(raiz, ".env.local"));
const require = createRequire(path.join(raiz, "package.json"));
const XLSX = require("xlsx");

const carpeta = path.join(raiz, "excels-origen", "conciliacion-libera", "Archivos carga facturas");
const inventario = JSON.parse(fs.readFileSync(path.join(carpeta, "origen-carpeta.json"), "utf8")).archivos;
const importar = process.argv.includes("--importar");

const texto = (v) => { const t = String(v ?? "").trim(); return t || null; };
function fecha(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const t = texto(v);
  const m = t?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  // Fechas escritas a mano que no existen (p. ej. 31/11/2025) quedan vacías y se cuentan.
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) { fechasInvalidas.push(`${t}`); return null; }
  return iso;
}
const fechasInvalidas = [];
function numero(v) {
  if (typeof v === "number") return Math.round(v * 100) / 100;
  const t = texto(v)?.replace(/[$\s.]/g, "").replace(",", ".");
  const n = t ? Number(t) : NaN;
  return Number.isFinite(n) ? n : null;
}

const filas = [];
for (const a of inventario) {
  const libro = XLSX.readFile(path.join(carpeta, ...a.ruta.split("/")), { cellDates: true });
  const datos = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: "", raw: true });
  datos.slice(1).forEach((r, i) => {
    const factura = texto(r[0]);
    if (!factura) return;
    const cufe = String(r[6] ?? "").replace(/\s/g, "").toLowerCase() || null;
    filas.push({
      archivo: path.basename(a.ruta),
      archivo_item_id: a.itemId,
      archivo_modificado: a.modificado,
      fila: i + 2,
      factura: factura.slice(0, 100),
      nit: String(r[1] ?? "").split("-")[0].replace(/\D/g, "") || null,
      proveedor: texto(r[2])?.slice(0, 200) ?? null,
      valor_neto: numero(r[3]),
      fecha_documento: fecha(r[4]),
      fecha_vencimiento: fecha(r[5]),
      cufe,
    });
  });
}
console.log(`${inventario.length} archivos · ${filas.length} filas con factura`);
if (fechasInvalidas.length) console.log(`Fechas que no existen (quedan vacías): ${fechasInvalidas.length} → ${[...new Set(fechasInvalidas)].join(", ")}`);
if (!importar) { console.log("Sin --importar: no se escribió nada."); process.exit(0); }

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  db: { schema: "financiera" }, auth: { persistSession: false },
});
let enviadas = 0;
for (let i = 0; i < filas.length; i += 500) {
  const lote = filas.slice(i, i + 500);
  const { error } = await db.from("libera_historial").upsert(lote, { onConflict: "archivo_item_id,fila", ignoreDuplicates: true });
  if (error) { console.error(`Falló el lote desde la fila ${i}: ${error.message}`); process.exit(1); }
  enviadas += lote.length;
}
const { count } = await db.from("libera_historial").select("id", { count: "exact", head: true });
console.log(`Enviadas ${enviadas} filas. Total en libera_historial: ${count}`);
