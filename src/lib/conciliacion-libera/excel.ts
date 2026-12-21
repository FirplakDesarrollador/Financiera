import "server-only";
import * as XLSX from "xlsx";
import type { FilaCarga } from "@/lib/conciliacion-libera/types";

// Archivo de carga a Libera, con la misma estructura que «Archivo de Carga 10 Diciembre.xlsx» (excels-origen/conciliacion-libera):
//   hoja «Hoja1», encabezados exactos (incluido el espacio final de «NIT PROVEEDOR »),
//   NIT como número con formato texto (@), valor con decimales mostrado sin ellos (formato 0), fechas como texto dd/mm/aaaa y CUFE en minúsculas.
// Si Libera rechaza algún formato, se corrige aquí y en la ficha (llm-wiki/procesos/conciliacion-libera.md).

export const ENCABEZADOS = ["FACTURA", "NIT PROVEEDOR ", "PROVEEDOR", "VALOR NETO FACTURA", "FECHA DOCUMENTO", "FECHA VENCIMIENTO", "CUFE"] as const;

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

/** «2026-12-10» → «Archivo de Carga 10 Diciembre.xlsx» (nombre que usa Financiera hoy). */
export function nombreArchivo(fechaIso: string): string {
  const [, mes, dia] = fechaIso.split("-").map(Number);
  return `Archivo de Carga ${dia} ${MESES[mes - 1]}.xlsx`;
}

/** «2026-12-04» → «04/12/2026». */
export function fechaArchivo(fechaIso: string | null): string {
  if (!fechaIso) return "";
  const [a, m, d] = fechaIso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function generarLibro(filas: FilaCarga[]): Buffer {
  const ws: XLSX.WorkSheet = {};
  ENCABEZADOS.forEach((t, c) => { ws[XLSX.utils.encode_cell({ r: 0, c })] = { t: "s", v: t }; });
  filas.forEach((f, i) => {
    const r = i + 1;
    const celda = (c: number, valor: XLSX.CellObject) => { ws[XLSX.utils.encode_cell({ r, c })] = valor; };
    celda(0, { t: "s", v: f.factura });
    celda(1, f.nit && /^\d+$/.test(f.nit) ? { t: "n", v: Number(f.nit), z: "@" } : { t: "s", v: f.nit ?? "" });
    celda(2, { t: "s", v: f.proveedor });
    // Valor exacto (2 decimales); el formato «0» solo lo muestra sin decimales, igual que el archivo original.
    celda(3, { t: "n", v: Math.round(f.valorNeto * 100) / 100, z: "0" });
    celda(4, { t: "s", v: fechaArchivo(f.fechaDocumento) });
    celda(5, { t: "s", v: fechaArchivo(f.fechaVencimiento) });
    celda(6, { t: "s", v: f.cufe });
  });
  ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(filas.length, 1), c: ENCABEZADOS.length - 1 } });
  ws["!cols"] = [{ wch: 14 }, { wch: 16 }, { wch: 44 }, { wch: 20 }, { wch: 17 }, { wch: 19 }, { wch: 100 }];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, ws, "Hoja1");
  return XLSX.write(libro, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
