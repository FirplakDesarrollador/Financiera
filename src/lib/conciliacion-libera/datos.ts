import "server-only";
import { createClient } from "@/lib/supabase/server";
import { validarCufe } from "@/lib/conciliacion-libera/cufe";
import { leerFacturasSap } from "@/lib/conciliacion-libera/sap";
import { leerCufesContabilidad } from "@/lib/conciliacion-libera/contabilidad";
import {
  ESTADOS_CONCILIACION,
  type Carga,
  type Envio,
  type Evidencia,
  type EstadoConciliacion,
  type Evento,
  type FacturaSap,
  type FilaCarga,
  type FilaConciliacion,
  type Proveedor,
  type RegistroFactura,
  type ResumenConciliacion,
} from "@/lib/conciliacion-libera/types";

// Lecturas de Supabase (schema financiera, con la sesión del usuario: el RLS exige el permiso) y cruce con SAP.

function error(accion: string, e: { message: string } | null) {
  if (e) throw new Error(`No se pudo ${accion}: ${e.message}`);
}

type FilaProveedor = {
  id: number; codigo_sap: string | null; nit: string | null; nombre_sap: string; nombre_libera: string | null;
  modelo: number | null; dias: number | null; usa_libera: boolean | null; activo: boolean; origen_cufe: Proveedor["origenCufe"];
  marca: Proveedor["marca"]; observaciones: string | null; actualizado_por: string; actualizado_el: string;
};

export async function cargarProveedores(): Promise<Proveedor[]> {
  const supabase = await createClient();
  const { data, error: e } = await supabase.from("libera_proveedores").select("*").order("nombre_sap");
  error("leer los proveedores", e);
  return ((data ?? []) as FilaProveedor[]).map((p) => ({
    id: p.id, codigoSap: p.codigo_sap, nit: p.nit, nombreSap: p.nombre_sap, nombreLibera: p.nombre_libera,
    modelo: p.modelo === 1 || p.modelo === 2 ? p.modelo : null, dias: p.dias, usaLibera: p.usa_libera, activo: p.activo,
    origenCufe: p.origen_cufe, marca: p.marca, observaciones: p.observaciones, actualizadoPor: p.actualizado_por, actualizadoEl: p.actualizado_el,
  }));
}

async function cargarRegistros(docEntries: number[]): Promise<Map<number, RegistroFactura>> {
  const mapa = new Map<number, RegistroFactura>();
  if (!docEntries.length) return mapa;
  const supabase = await createClient();
  for (let i = 0; i < docEntries.length; i += 500) {
    const { data, error: e } = await supabase
      .from("libera_facturas")
      .select("doc_entry, cufe, cufe_origen, estado, carga_id, motivo, actualizado_por, actualizado_el")
      .in("doc_entry", docEntries.slice(i, i + 500));
    error("leer las facturas registradas", e);
    for (const r of data ?? []) {
      mapa.set(r.doc_entry, {
        docEntry: r.doc_entry, cufe: r.cufe, cufeOrigen: r.cufe_origen, estado: r.estado, cargaId: r.carga_id,
        motivo: r.motivo, actualizadoPor: r.actualizado_por, actualizadoEl: r.actualizado_el,
      });
    }
  }
  return mapa;
}

/** NIT + número de factura normalizado: igual a la columna generada financiera.libera_historial.clave. */
export function claveFactura(nit: string | null, factura: string): string {
  return `${nit ?? ""}|${factura.toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
}

/** Facturas que ya aparecen en los archivos de carga anteriores a la app (financiera.libera_historial), por clave. */
async function cargarHistorial(claves: string[]): Promise<Map<string, { archivo: string; fecha: string }>> {
  const mapa = new Map<string, { archivo: string; fecha: string }>();
  const unicas = [...new Set(claves)];
  if (!unicas.length) return mapa;
  const supabase = await createClient();
  for (let i = 0; i < unicas.length; i += 300) {
    const { data, error: e } = await supabase
      .from("libera_historial")
      .select("clave, archivo, archivo_modificado")
      .in("clave", unicas.slice(i, i + 300))
      .order("archivo_modificado", { ascending: true });
    error("leer el historial de cargas", e);
    // Si aparece en varios archivos, se muestra el primero en que se cargó.
    for (const r of data ?? []) if (!mapa.has(r.clave)) mapa.set(r.clave, { archivo: r.archivo, fecha: String(r.archivo_modificado).slice(0, 10) });
  }
  return mapa;
}

/** Empareja una factura de SAP con el proveedor parametrizado: por código SAP o, si no lo tiene, por NIT. */
function emparejador(proveedores: Proveedor[]) {
  const porCodigo = new Map(proveedores.filter((p) => p.codigoSap).map((p) => [p.codigoSap!, p]));
  const porNit = new Map(proveedores.filter((p) => !p.codigoSap && p.nit).map((p) => [p.nit!, p]));
  return (f: FacturaSap) => porCodigo.get(f.codigoProveedor) ?? (f.nit ? porNit.get(f.nit) : undefined);
}

/**
 * Cruza SAP con lo registrado en la app. Una factura está «lista» cuando tiene un CUFE válido (de SAP o registrado
 * en la app), no está repetido y no está en una carga ni descartada.
 */
export async function conciliar(desde: string): Promise<{ filas: FilaConciliacion[]; resumen: ResumenConciliacion; proveedores: Proveedor[] }> {
  const proveedores = await cargarProveedores();
  const activos = proveedores.filter((p) => p.activo);
  const consultables = activos.filter((p) => p.codigoSap || p.nit);
  const facturasSap = await leerFacturasSap(consultables, desde);
  const proveedorDe = emparejador(consultables);
  const registros = await cargarRegistros(facturasSap.map((f) => f.docEntry));
  const claveDe = (f: (typeof facturasSap)[number]) => claveFactura(proveedorDe(f)?.nit ?? f.nit, f.factura);
  const historial = await cargarHistorial(facturasSap.filter((f) => f.factura).map(claveDe));
  // CUFE desde Contabilidad (Facture) solo para las que lo necesitan: sin CUFE en la app ni en SAP y sin cargar.
  const necesitanCufe = facturasSap.filter((f) => {
    const r = registros.get(f.docEntry);
    return f.factura && !r?.cufe && !f.cufeSap && !r?.estado?.match(/^(confirmada|en_carga|descartada)$/) && !historial.has(claveDe(f));
  });
  const facture = await leerCufesContabilidad(necesitanCufe.map((f) => ({ nit: proveedorDe(f)?.nit ?? f.nit, factura: f.factura })));

  const filas: FilaConciliacion[] = [];
  for (const f of facturasSap) {
    const p = proveedorDe(f);
    if (!p) continue; // otro proveedor con el mismo prefijo de NIT
    const r = registros.get(f.docEntry);
    const cufeFacture = facture.validos.get(claveDe(f)) ?? facture.invalidos.get(claveDe(f)) ?? null;
    const cufe = r?.cufe ?? f.cufeSap ?? cufeFacture;
    const cufeOrigen = r?.cufe ? r.cufeOrigen : f.cufeSap ? "sap" : cufeFacture ? "facture" : null;
    const enHistorial = f.factura ? (historial.get(claveDe(f)) ?? null) : null;
    let estado: EstadoConciliacion;
    if (r?.estado === "confirmada") estado = "confirmada";
    else if (r?.estado === "en_carga") estado = "en-carga";
    else if (r?.estado === "descartada") estado = "descartada";
    else if (enHistorial) estado = "en-libera";
    else if (!f.factura) estado = "sin-numero"; // Libera exige la columna FACTURA (NumAtCard en SAP)
    else if (!cufe) estado = "sin-cufe";
    else if (!validarCufe(cufe).valido) estado = "cufe-invalido";
    else estado = "lista";
    filas.push({
      ...f,
      proveedor: { id: p.id, nombreSap: p.nombreSap, nombreLibera: p.nombreLibera, origenCufe: p.origenCufe, modelo: p.modelo },
      cufe, cufeOrigen, estado, cargaId: r?.cargaId ?? null, motivo: r?.motivo ?? null, historial: enHistorial,
    });
  }

  // Un CUFE que aparece en dos facturas no se carga hasta aclararlo.
  const conteo = new Map<string, number>();
  for (const f of filas) if (f.cufe) conteo.set(f.cufe, (conteo.get(f.cufe) ?? 0) + 1);
  for (const f of filas) if (f.estado === "lista" && (conteo.get(f.cufe!) ?? 0) > 1) f.estado = "cufe-duplicado";

  filas.sort((a, b) => a.fechaDocumento.localeCompare(b.fechaDocumento) || a.proveedor.nombreSap.localeCompare(b.proveedor.nombreSap, "es") || a.docEntry - b.docEntry);

  const porEstado = Object.fromEntries(ESTADOS_CONCILIACION.map((e) => [e, 0])) as Record<EstadoConciliacion, number>;
  for (const f of filas) porEstado[f.estado]++;
  return {
    filas,
    proveedores,
    resumen: {
      proveedoresActivos: activos.length,
      proveedoresSinIdentificar: activos.length - consultables.length,
      facturas: filas.length,
      porEstado,
      valorListas: filas.filter((f) => f.estado === "lista").reduce((s, f) => s + f.valorNeto, 0),
    },
  };
}

type FilaCargaDb = {
  id: number; fecha: string; archivo: string; estado: Carga["estado"]; facturas: number; valor_total: number | string;
  generada_por: string; generada_el: string; cerrada_por: string | null; cerrada_el: string | null; observacion: string | null;
};
const aCarga = (c: FilaCargaDb): Carga => ({
  id: c.id, fecha: c.fecha, archivo: c.archivo, estado: c.estado, facturas: c.facturas, valorTotal: Number(c.valor_total),
  generadaPor: c.generada_por, generadaEl: c.generada_el, cerradaPor: c.cerrada_por, cerradaEl: c.cerrada_el, observacion: c.observacion,
});

export async function cargarCargas(limite = 200): Promise<Carga[]> {
  const supabase = await createClient();
  const { data, error: e } = await supabase.from("libera_cargas").select("*").order("id", { ascending: false }).limit(limite);
  error("leer las cargas", e);
  return ((data ?? []) as FilaCargaDb[]).map(aCarga);
}

export async function cargarCarga(id: number): Promise<{ carga: Carga; filas: FilaCarga[] } | null> {
  const supabase = await createClient();
  const [c, f] = await Promise.all([
    supabase.from("libera_cargas").select("*").eq("id", id).maybeSingle(),
    supabase.from("libera_carga_facturas").select("*").eq("carga_id", id).order("orden"),
  ]);
  error("leer la carga", c.error);
  error("leer las facturas de la carga", f.error);
  if (!c.data) return null;
  return {
    carga: aCarga(c.data as FilaCargaDb),
    filas: (f.data ?? []).map((r) => ({
      docEntry: r.doc_entry, orden: r.orden, docNum: r.doc_num, codigoProveedor: r.codigo_proveedor, factura: r.factura, nit: r.nit,
      proveedor: r.proveedor, valorNeto: Number(r.valor_neto), fechaDocumento: r.fecha_documento, fechaVencimiento: r.fecha_vencimiento, cufe: r.cufe,
    })),
  };
}

export async function cargarEventos(limite = 300): Promise<Evento[]> {
  const supabase = await createClient();
  const { data, error: e } = await supabase.from("libera_eventos").select("*").order("fecha", { ascending: false }).limit(limite);
  error("leer el historial", e);
  return (data ?? []) as Evento[];
}

type FilaEnvioDb = {
  id: number; carga_id: number; intento: number; estado: Envio["estado"]; paso: string | null; mensaje: string | null;
  cantidad_libera: number | null; archivos: Evidencia[] | null; iniciado_por: string; iniciado_el: string; terminado_el: string | null; modo: Envio["modo"] | null;
};
const aEnvio = (e: FilaEnvioDb): Envio => ({
  id: e.id, cargaId: e.carga_id, intento: e.intento, estado: e.estado, paso: e.paso, mensaje: e.mensaje, cantidadLibera: e.cantidad_libera,
  archivos: Array.isArray(e.archivos) ? e.archivos : [], iniciadoPor: e.iniciado_por, iniciadoEl: e.iniciado_el, terminadoEl: e.terminado_el,
  modo: e.modo ?? "servidor",
});

/** Intentos de envío a Libera, del más reciente al más antiguo. Con `conEnlaces`, agrega el enlace de SharePoint de la copia del archivo. */
export async function cargarEnvios(filtro: { carga?: number; limite?: number } = {}, conEnlaces = false): Promise<Envio[]> {
  const supabase = await createClient();
  let consulta = supabase.from("libera_envios").select("*").order("id", { ascending: false }).limit(filtro.limite ?? 200);
  if (filtro.carga) consulta = consulta.eq("carga_id", filtro.carga);
  const { data, error: e } = await consulta;
  error("leer los envíos a Libera", e);
  const envios = ((data ?? []) as FilaEnvioDb[]).map(aEnvio);
  if (!conEnlaces) return envios;
  // La copia del Excel está en SharePoint: la ruta ya es su URL (solo se aceptan enlaces del SharePoint de Firplak).
  const deSharePoint = (r: string) => r.startsWith("https://firplaksa.sharepoint.com/");
  return envios.map((x) => ({ ...x, archivos: x.archivos.map((a) => ({ ...a, url: deSharePoint(a.ruta) ? a.ruta : null })) }));
}
