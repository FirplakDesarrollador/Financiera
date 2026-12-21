// Carga inicial de proveedores de la conciliación SAP – Libera desde «Proveedores vinculados a Libera.xlsx».
// Uso: node scripts/conciliacion-libera-proveedores.mjs [ruta del Excel]
// Lee (sin modificar) las hojas VINCULADOS (modelo y días), LIBERA (NIT, nombre en Libera, color y nota) y USAN (Sí/No)
// y escribe data/conciliacion-libera/proveedores.sql para correrlo en el editor SQL del proyecto Servicios y comercial.
// El archivo de salida tiene NIT de proveedores: no se versiona (data/ está en .gitignore).
// Es idempotente: si el NIT (o el nombre, cuando no hay NIT) ya existe, actualiza en lugar de duplicar.

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const XLSX = createRequire(import.meta.url)("xlsx");
const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const origen = process.argv[2] ?? path.join(raiz, "excels-origen", "conciliacion-libera", "Proveedores vinculados a Libera.xlsx");
const salida = path.join(raiz, "data", "conciliacion-libera", "proveedores.sql");

const libro = XLSX.read(fs.readFileSync(origen), { cellStyles: true });
const hoja = (nombre) => {
  const ws = libro.Sheets[nombre];
  if (!ws) throw new Error(`El Excel no tiene la hoja ${nombre}.`);
  return ws;
};

/** Texto comparable: sin tildes ni puntuación, mayúsculas y espacios simples. */
const clave = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9&]+/g, " ").trim();
const texto = (c) => (c == null || c.v == null ? null : String(c.v).trim() || null);
const filas = (ws) => {
  const r = XLSX.utils.decode_range(ws["!ref"]);
  const out = [];
  for (let R = r.s.r + 1; R <= r.e.r; R++) {
    const celda = (C) => ws[XLSX.utils.encode_cell({ r: R, c: C })];
    if (!texto(celda(0))) continue;
    out.push(celda);
  }
  return out;
};
const color = (c) => {
  const rgb = c?.s?.fgColor?.rgb ?? c?.s?.bgColor?.rgb;
  return rgb === "FF0000" ? "roja" : rgb === "FFFF00" ? "amarilla" : null;
};

// VINCULADOS: la lista de proveedores que se revisan (38 al 2026-12-17).
const proveedores = filas(hoja("VINCULADOS")).map((c) => ({
  nombre_sap: texto(c(0)),
  modelo: Number(texto(c(1))) || null,
  dias: Number(texto(c(2))) || null,
  observaciones: [texto(c(3))].filter(Boolean),
}));
const porClave = new Map(proveedores.map((p) => [clave(p.nombre_sap), p]));
const buscar = (nombre) => {
  const k = clave(nombre);
  if (porClave.has(k)) return porClave.get(k);
  // «SIMPLE SOLUTIONS» en USAN vs «SIMPLE SOLUTIONS S A S» en VINCULADOS.
  const candidatos = [...porClave.entries()].filter(([kk]) => kk.startsWith(`${k} `) || k.startsWith(`${kk} `));
  return candidatos.length === 1 ? candidatos[0][1] : null;
};

const sinPareja = [];
for (const c of filas(hoja("LIBERA"))) {
  const p = buscar(texto(c(0)));
  if (!p) { sinPareja.push(`LIBERA: ${texto(c(0))}`); continue; }
  const nit = texto(c(1))?.replace(/\D/g, "") || null;
  p.nit = nit;
  p.nombre_libera = texto(c(2));
  p.marca = color(c(0));
  if (texto(c(3))) p.observaciones.push(texto(c(3)));
}
for (const c of filas(hoja("USAN"))) {
  const p = buscar(texto(c(0)));
  if (!p) { sinPareja.push(`USAN: ${texto(c(0))}`); continue; }
  const v = clave(texto(c(1)));
  p.usa_libera = v === "SI" ? true : v === "NO" ? false : null;
}

const sql = (v) => (v == null ? "null" : typeof v === "number" || typeof v === "boolean" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
// La tabla exige NIT o código SAP: sin NIT no se carga (completar el NIT y volver a correr).
const cargables = proveedores.filter((p) => p.nit);
const lineas = [
  "-- Generado por scripts/conciliacion-libera-proveedores.mjs desde «Proveedores vinculados a Libera.xlsx».",
  `-- ${new Date().toISOString()} · ${cargables.length} proveedores. Correr en el editor SQL (proyecto Servicios y comercial).`,
  "begin;",
];
for (const p of cargables) {
  const obs = p.observaciones.length ? p.observaciones.join(" · ").slice(0, 500) : null;
  const valores = [p.nit, p.nombre_sap, p.nombre_libera, p.modelo, p.dias, p.usa_libera ?? null, p.marca, obs].map(sql).join(", ");
  const filtro = `nit = ${sql(p.nit)}`;
  lineas.push(
    `update financiera.libera_proveedores set nombre_sap = ${sql(p.nombre_sap)}, nombre_libera = ${sql(p.nombre_libera)}, modelo = ${sql(p.modelo)}, dias = ${sql(p.dias)}, usa_libera = ${sql(p.usa_libera ?? null)}, marca = ${sql(p.marca)}, observaciones = ${sql(obs)} where ${filtro};`,
    `insert into financiera.libera_proveedores (nit, nombre_sap, nombre_libera, modelo, dias, usa_libera, marca, observaciones) select ${valores} where not exists (select 1 from financiera.libera_proveedores where ${filtro});`,
  );
}
lineas.push("commit;", "");

fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, lineas.join("\n"));
const sinNit = proveedores.filter((p) => !p.nit).map((p) => p.nombre_sap);
console.log(`${cargables.length} de ${proveedores.length} proveedores → ${path.relative(raiz, salida)}`);
console.log(`Sin NIT en la hoja LIBERA, no se cargan (${sinNit.length}): ${sinNit.join(", ") || "ninguno"}`);
console.log(`Sin pareja en VINCULADOS (${sinPareja.length}): ${sinPareja.join(" | ") || "ninguno"}`);
