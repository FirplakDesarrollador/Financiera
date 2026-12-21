import "server-only";
import { slGet, slGetTodo } from "@/lib/sap/service-layer";
import { normalizarCufe } from "@/lib/conciliacion-libera/cufe";
import type { FacturaSap, Proveedor } from "@/lib/conciliacion-libera/types";

// Lectura de SAP para la conciliación (skill sap-service-layer-lectura): solo GET, $select mínimo y $filter.
// Entidades: PurchaseInvoices (OPCH) y BusinessPartners (OCRD). Nombres de campos confirmados contra el
// estándar de Service Layer; validar con `npm run sap:probar` y /$metadata en el primer uso.

type FilaOpch = {
  DocEntry: number;
  DocNum: number;
  CardCode: string;
  CardName: string;
  NumAtCard: string | null;
  FederalTaxID: string | null;
  DocDate: string;
  TaxDate: string;
  DocDueDate: string | null;
  DocTotal: number;
  DocumentStatus: string;
  [campo: string]: unknown;
};

const CAMPOS = ["DocEntry", "DocNum", "CardCode", "CardName", "NumAtCard", "FederalTaxID", "DocDate", "TaxDate", "DocDueDate", "DocTotal", "DocumentStatus"];

/** Campo de usuario con el CUFE en OPCH (p. ej. U_CUFE), solo si tiene forma de campo de usuario. */
export function campoCufe(): string | null {
  const campo = process.env.SAP_CAMPO_CUFE?.trim();
  return campo && /^U_[A-Za-z0-9_]{1,50}$/.test(campo) ? campo : null;
}

/** NIT sin dígito de verificación ni puntos: «900.915.945-1» → «900915945». Así va en el archivo de carga. */
export function nitBase(valor: string | null | undefined): string | null {
  const base = (valor ?? "").split("-")[0].replace(/\D/g, "");
  return base || null;
}

const texto = (v: string) => `'${v.replace(/'/g, "''")}'`;
const fecha = (v: string | null | undefined) => (v ? v.slice(0, 10) : null);

/** Condición OData de un proveedor: por código SAP si lo tiene; si no, por NIT. */
function condicion(p: Pick<Proveedor, "codigoSap" | "nit">): string | null {
  if (p.codigoSap) return `CardCode eq ${texto(p.codigoSap)}`;
  if (p.nit) return `startswith(FederalTaxID,${texto(p.nit)})`;
  return null;
}

/**
 * Facturas de proveedor no canceladas de los proveedores dados, contabilizadas desde `desde` (AAAA-MM-DD).
 * Se consulta en grupos para no exceder el largo de la URL.
 */
export async function leerFacturasSap(proveedores: Pick<Proveedor, "codigoSap" | "nit">[], desde: string): Promise<FacturaSap[]> {
  const condiciones = proveedores.map(condicion).filter((c): c is string => Boolean(c));
  if (!condiciones.length) return [];
  const cufe = campoCufe();
  const select = [...CAMPOS, ...(cufe ? [cufe] : [])].join(",");
  const grupos: string[][] = [];
  for (let i = 0; i < condiciones.length; i += 12) grupos.push(condiciones.slice(i, i + 12));

  // Uno tras otro: Service Layer atiende en serie las peticiones de una misma sesión y, si llegan juntas, corta
  // conexiones («SAP no respondió»). En serie es igual de rápido y no falla.
  const filas: FilaOpch[] = [];
  for (const g of grupos) {
    const filtro = `Cancelled eq 'tNO' and DocDate ge ${texto(desde)} and (${g.join(" or ")})`;
    filas.push(...(await slGetTodo<FilaOpch>(`PurchaseInvoices?$select=${select}&$filter=${encodeURIComponent(filtro)}&$orderby=DocEntry`, { tamPagina: 300, maxPaginas: 40 })));
  }

  const vistos = new Set<number>();
  const facturas: FacturaSap[] = [];
  for (const f of filas) {
    if (vistos.has(f.DocEntry)) continue;
    vistos.add(f.DocEntry);
    const valorCufe = cufe ? f[cufe] : null;
    facturas.push({
      docEntry: f.DocEntry,
      docNum: f.DocNum,
      codigoProveedor: f.CardCode,
      nombreProveedor: f.CardName,
      factura: (f.NumAtCard ?? "").trim(),
      nit: nitBase(f.FederalTaxID),
      fechaContabilizacion: fecha(f.DocDate)!,
      fechaDocumento: fecha(f.TaxDate) ?? fecha(f.DocDate)!,
      fechaVencimiento: fecha(f.DocDueDate),
      valorNeto: Number(f.DocTotal) || 0,
      abiertaEnSap: f.DocumentStatus === "bost_Open",
      cufeSap: typeof valorCufe === "string" && valorCufe.trim() ? normalizarCufe(valorCufe) : null,
    });
  }
  return facturas;
}

/** Una factura de proveedor por DocEntry (para revalidar en el servidor antes de guardar). */
export async function leerFacturaSap(docEntry: number): Promise<FacturaSap | null> {
  const cufe = campoCufe();
  const select = [...CAMPOS, "Cancelled", ...(cufe ? [cufe] : [])].join(",");
  try {
    const f = await slGet<FilaOpch & { Cancelled: string }>(`PurchaseInvoices(${docEntry})?$select=${select}`);
    if (f.Cancelled !== "tNO") return null;
    const valorCufe = cufe ? f[cufe] : null;
    return {
      docEntry: f.DocEntry, docNum: f.DocNum, codigoProveedor: f.CardCode, nombreProveedor: f.CardName,
      factura: (f.NumAtCard ?? "").trim(), nit: nitBase(f.FederalTaxID), fechaContabilizacion: fecha(f.DocDate)!,
      fechaDocumento: fecha(f.TaxDate) ?? fecha(f.DocDate)!, fechaVencimiento: fecha(f.DocDueDate), valorNeto: Number(f.DocTotal) || 0,
      abiertaEnSap: f.DocumentStatus === "bost_Open",
      cufeSap: typeof valorCufe === "string" && valorCufe.trim() ? normalizarCufe(valorCufe) : null,
    };
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** Proveedores de SAP con ese NIT (para completar el código SAP de un proveedor). */
export async function buscarProveedoresPorNit(nit: string): Promise<{ codigo: string; nombre: string; nit: string | null }[]> {
  const filtro = `CardType eq 'cSupplier' and startswith(FederalTaxID,${texto(nit)})`;
  const filas = await slGetTodo<{ CardCode: string; CardName: string; FederalTaxID: string | null }>(
    `BusinessPartners?$select=CardCode,CardName,FederalTaxID&$filter=${encodeURIComponent(filtro)}`,
    { tamPagina: 50, maxPaginas: 2 },
  );
  return filas.filter((f) => nitBase(f.FederalTaxID) === nit).map((f) => ({ codigo: f.CardCode, nombre: f.CardName, nit: nitBase(f.FederalTaxID) }));
}
