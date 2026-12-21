// Busca en SAP (Service Layer, solo lectura) el código (CardCode) de cada proveedor de Libera por su NIT.
// Uso: node --conditions=react-server scripts/conciliacion-libera-codigos-sap.mjs
// Lee los NIT de data/conciliacion-libera/proveedores.sql (lo genera conciliacion-libera-proveedores.mjs) y escribe
// data/conciliacion-libera/codigos-sap.json y codigos-sap.sql (solo NIT con una única coincidencia). No escribe en SAP ni en Supabase.
import fs from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });

const carpeta = path.join(process.cwd(), "data", "conciliacion-libera");
const origen = fs.readFileSync(path.join(carpeta, "proveedores.sql"), "utf8");
const nits = [...new Set([...origen.matchAll(/where nit = '(\d+)'/g)].map((m) => m[1]))];

const sap = await import("../src/lib/sap/service-layer.ts");
// Misma lógica que buscarProveedoresPorNit y nitBase de src/lib/conciliacion-libera/sap.ts (ese módulo usa alias @/,
// que Node no resuelve fuera de Next).
const nitBase = (v) => (v ?? "").split("-")[0].replace(/\D/g, "") || null;
async function buscarProveedoresPorNit(nit) {
  const filtro = `CardType eq 'cSupplier' and startswith(FederalTaxID,'${nit}')`;
  const filas = await sap.slGetTodo(`BusinessPartners?$select=CardCode,CardName,FederalTaxID&$filter=${encodeURIComponent(filtro)}`, { tamPagina: 50, maxPaginas: 2 });
  return filas.filter((f) => nitBase(f.FederalTaxID) === nit).map((f) => ({ codigo: f.CardCode, nombre: f.CardName, nit: nitBase(f.FederalTaxID) }));
}

const resultado = [];
try {
  console.log(`Compañía: ${sap.companiaSap()} · ${nits.length} NIT`);
  for (const nit of nits) {
    const encontrados = await buscarProveedoresPorNit(nit);
    resultado.push({ nit, encontrados });
  }
} catch (e) {
  console.error(`Falló: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await sap.slCerrarSesion();
}

const sql = (v) => `'${String(v).replace(/'/g, "''")}'`;
const unicos = resultado.filter((r) => r.encontrados.length === 1);
fs.writeFileSync(path.join(carpeta, "codigos-sap.json"), JSON.stringify(resultado, null, 2));
fs.writeFileSync(
  path.join(carpeta, "codigos-sap.sql"),
  [
    "-- Generado por scripts/conciliacion-libera-codigos-sap.mjs. Solo NIT con una única coincidencia en SAP.",
    ...unicos.map((r) => `update financiera.libera_proveedores set codigo_sap = ${sql(r.encontrados[0].codigo)} where nit = ${sql(r.nit)} and codigo_sap is null;`),
    "",
  ].join("\n"),
);
console.log(`Una coincidencia: ${unicos.length}`);
console.log(`Sin coincidencia: ${resultado.filter((r) => r.encontrados.length === 0).map((r) => r.nit).join(", ") || "ninguno"}`);
console.log(`Varias coincidencias: ${resultado.filter((r) => r.encontrados.length > 1).map((r) => `${r.nit} (${r.encontrados.length})`).join(", ") || "ninguno"}`);
