"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { SIN_PERMISO_MENSAJE, tienePermiso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";
import { esFechaIso, hoyColombia } from "@/lib/consulta";
import { validarCufe } from "@/lib/conciliacion-libera/cufe";
import { cargarCarga, cargarProveedores, conciliar } from "@/lib/conciliacion-libera/datos";
import { nombreArchivo } from "@/lib/conciliacion-libera/excel";
import { ejecutarEnvioLibera, modoRobotLibera, robotOcupado } from "@/lib/conciliacion-libera/robot-libera";
import { buscarProveedoresPorNit, leerFacturaSap } from "@/lib/conciliacion-libera/sap";
import { ORIGENES_CUFE, RUTA, type FacturaSap, type OrigenCufe } from "@/lib/conciliacion-libera/types";
import { createClient } from "@/lib/supabase/server";

// Acciones del módulo. La base vuelve a validar todo (permisos, CUFE de 96 hexadecimales, estados) en funciones
// transaccionales (supabase/migrations/20261217_financiera_conciliacion_libera.sql); la auditoría la escriben triggers.

export type EstadoAccion = { estado: "inicial" | "error" | "ok"; mensaje: string };

const SESION_VENCIDA: EstadoAccion = { estado: "error", mensaje: "Tu sesión expiró. Vuelve a ingresar para guardar el cambio." };
const ERROR_GUARDAR = "No pudimos guardar el cambio. Intenta de nuevo; si el problema sigue, avisa al administrador de la plataforma.";
const ERROR_SAP = "No pudimos consultar la factura en SAP. Intenta de nuevo en unos segundos.";

function entero(valor: FormDataEntryValue | null) {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : null;
}
const textoLimpio = (valor: FormDataEntryValue | null, max: number) => String(valor ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Mensaje de un `raise exception` de las funciones de la base (ya está en español); el resto, genérico. */
function mensajeBase(e: { code?: string; message: string }) {
  if (e.code === "P0001" || e.code === "42501") return e.message;
  if (e.code === "23505") return "Ese dato ya está registrado en otro proveedor o factura.";
  return ERROR_GUARDAR;
}

async function exigir(permiso: string): Promise<EstadoAccion | null> {
  if (!(await getSessionUser())) return SESION_VENCIDA;
  if (!(await tienePermiso(permiso))) return { estado: "error", mensaje: SIN_PERMISO_MENSAJE };
  return null;
}

/** Lee la factura en SAP y comprueba que sea de un proveedor activo de la lista. */
async function facturaDeProveedorActivo(docEntry: number): Promise<FacturaSap | EstadoAccion> {
  let factura: FacturaSap | null;
  try {
    factura = await leerFacturaSap(docEntry);
  } catch (e) {
    console.error("No se pudo leer la factura en SAP", docEntry, e instanceof Error ? e.message : e);
    return { estado: "error", mensaje: ERROR_SAP };
  }
  if (!factura) return { estado: "error", mensaje: "La factura no existe en SAP o está cancelada. Recarga la página." };
  const proveedores = (await cargarProveedores()).filter((p) => p.activo);
  const esDeLaLista = proveedores.some((p) => (p.codigoSap ? p.codigoSap === factura.codigoProveedor : p.nit && p.nit === factura.nit));
  if (!esDeLaLista) return { estado: "error", mensaje: "La factura no es de un proveedor activo de la lista de Libera." };
  return factura;
}

const datosFactura = (f: FacturaSap) => ({
  doc_num: f.docNum, codigo_proveedor: f.codigoProveedor, factura: f.factura, nit: f.nit, valor_neto: f.valorNeto,
  fecha_documento: f.fechaDocumento, fecha_vencimiento: f.fechaVencimiento,
});

/** Registra (o corrige) el CUFE de una factura. Valida 96 caracteres hexadecimales. */
export async function guardarCufe(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.preparar");
  if (sinAcceso) return sinAcceso;
  const docEntry = entero(formData.get("docEntry"));
  if (!docEntry) return { estado: "error", mensaje: "No se identificó la factura." };
  const validacion = validarCufe(String(formData.get("cufe") ?? ""));
  if (!validacion.valido) return { estado: "error", mensaje: validacion.error! };
  const origen = String(formData.get("origen") ?? "manual") as OrigenCufe;
  if (!ORIGENES_CUFE.includes(origen)) return { estado: "error", mensaje: "Elige de dónde sacaste el CUFE." };

  const factura = await facturaDeProveedorActivo(docEntry);
  if ("estado" in factura) return factura;

  const supabase = await createClient();
  const { error } = await supabase.rpc("libera_guardar_cufe", { p_doc_entry: docEntry, p_datos: datosFactura(factura), p_cufe: validacion.cufe, p_origen: origen });
  if (error) {
    console.error("No se pudo guardar el CUFE", docEntry, error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: `CUFE de la factura ${factura.factura || factura.docNum} guardado.` };
}

/** Marca una factura como «no se carga en Libera», con motivo. */
export async function descartarFactura(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.preparar");
  if (sinAcceso) return sinAcceso;
  const docEntry = entero(formData.get("docEntry"));
  const motivo = textoLimpio(formData.get("motivo"), 500);
  if (!docEntry) return { estado: "error", mensaje: "No se identificó la factura." };
  if (motivo.length < 5) return { estado: "error", mensaje: "Escribe por qué no se carga esta factura (mínimo 5 caracteres)." };
  const factura = await facturaDeProveedorActivo(docEntry);
  if ("estado" in factura) return factura;

  const supabase = await createClient();
  const { error } = await supabase.rpc("libera_descartar", { p_doc_entry: docEntry, p_datos: datosFactura(factura), p_motivo: motivo });
  if (error) {
    console.error("No se pudo descartar la factura", docEntry, error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: "La factura quedó como «no se carga»." };
}

export async function reactivarFactura(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.preparar");
  if (sinAcceso) return sinAcceso;
  const docEntry = entero(formData.get("docEntry"));
  if (!docEntry) return { estado: "error", mensaje: "No se identificó la factura." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("libera_reactivar", { p_doc_entry: docEntry });
  if (error) {
    console.error("No se pudo reactivar la factura", docEntry, error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: "La factura volvió a la lista de pendientes." };
}

/**
 * Genera el archivo de carga con las facturas elegidas. Vuelve a cruzar SAP con la base en el servidor:
 * solo entran facturas «listas» (CUFE válido, no repetido, sin carga). Del navegador solo llegan los DocEntry.
 */
export async function generarCarga(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.preparar");
  if (sinAcceso) return sinAcceso;
  const elegidas = [...new Set(formData.getAll("doc").map(entero).filter((n): n is number => n !== null))];
  const desde = String(formData.get("desde") ?? "");
  if (!elegidas.length) return { estado: "error", mensaje: "Selecciona al menos una factura." };
  if (!esFechaIso(desde)) return { estado: "error", mensaje: "La fecha de consulta no es válida. Recarga la página." };

  let filas;
  try {
    ({ filas } = await conciliar(desde));
  } catch (e) {
    console.error("No se pudo conciliar antes de generar la carga", e instanceof Error ? e.message : e);
    return { estado: "error", mensaje: "No pudimos volver a consultar SAP para generar la carga. Intenta de nuevo." };
  }
  const porDoc = new Map(filas.map((f) => [f.docEntry, f]));
  const noListas = elegidas.filter((d) => porDoc.get(d)?.estado !== "lista");
  if (noListas.length) {
    return { estado: "error", mensaje: `${noListas.length === 1 ? "Una factura elegida ya no está lista" : `${noListas.length} facturas elegidas ya no están listas`} (cambió su CUFE o ya entró en otra carga). Recarga la página y vuelve a seleccionar.` };
  }
  const payload = elegidas.map((d) => porDoc.get(d)!).map((f) => ({
    doc_entry: f.docEntry, doc_num: f.docNum, codigo_proveedor: f.codigoProveedor, factura: f.factura, nit: f.nit,
    // En el archivo real la columna PROVEEDOR lleva el nombre de SAP (no el de Libera).
    proveedor: f.nombreProveedor || f.proveedor.nombreSap, valor_neto: f.valorNeto,
    fecha_documento: f.fechaDocumento, fecha_vencimiento: f.fechaVencimiento, cufe: f.cufe, cufe_origen: f.cufeOrigen ?? "manual",
  }));

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("libera_generar_carga", { p_facturas: payload, p_archivo: nombreArchivo(hoyColombia()) });
  if (error) {
    console.error("No se pudo generar la carga", error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  // Si el robot de Libera está habilitado (aquí mismo o en el PC), la carga se sube sola después de responder.
  if (modoRobotLibera()) await lanzarEnvio(Number(data));
  redirect(`${RUTA}/cargas/${data}?nueva=1`);
}

/**
 * Registra un intento de envío. Modo «servidor»: el robot trabaja aquí después de responder (after). Modo «pc»: el
 * envío queda en cola y lo toma el programa del PC. Devuelve un error o null.
 */
async function lanzarEnvio(cargaId: number): Promise<string | null> {
  const modo = modoRobotLibera();
  if (!modo) return "El envío automático a Libera no está habilitado en este servidor. Sube el archivo a mano.";
  if (modo === "servidor" && robotOcupado()) return "Ya hay un envío a Libera en curso en este equipo. Espera a que termine.";
  const supabase = await createClient();
  const { data: envioId, error } = await supabase.rpc("libera_iniciar_envio", { p_carga: cargaId, p_modo: modo });
  if (error) {
    console.error("No se pudo iniciar el envío a Libera", error.code, error.message);
    return mensajeBase(error);
  }
  if (modo === "pc") return null;
  const [{ data: envio }, carga] = await Promise.all([
    supabase.from("libera_envios").select("intento").eq("id", envioId).single(),
    cargarCarga(cargaId),
  ]);
  if (!envio || !carga) return ERROR_GUARDAR;
  after(() => ejecutarEnvioLibera(supabase, { envioId: Number(envioId), cargaId, intento: envio.intento, archivo: carga.carga.archivo, filas: carga.filas }));
  return null;
}

/** Sube (o vuelve a subir) a Libera una carga generada, con el robot. */
export async function enviarALibera(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.preparar");
  if (sinAcceso) return sinAcceso;
  const id = entero(formData.get("id"));
  if (!id) return { estado: "error", mensaje: "No se identificó la carga." };
  const modo = modoRobotLibera();
  const falla = await lanzarEnvio(id);
  if (falla) return { estado: "error", mensaje: falla };
  revalidatePath(`${RUTA}/cargas/${id}`);
  return {
    estado: "ok",
    mensaje: modo === "pc"
      ? "Enviado al robot de Libera del PC: en unos segundos se abre Libera en ese equipo. Marca «No soy un robot» y da «Ingresar»."
      : "Abriendo Libera en este equipo. Marca «No soy un robot» y da «Ingresar».",
  };
}

/** Confirma que la carga se subió a Libera, o la anula (las facturas vuelven a pendientes). */
export async function cerrarCarga(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.preparar");
  if (sinAcceso) return sinAcceso;
  const id = entero(formData.get("id"));
  const estado = String(formData.get("estado") ?? "");
  const observacion = textoLimpio(formData.get("observacion"), 500);
  if (!id) return { estado: "error", mensaje: "No se identificó la carga." };
  if (estado !== "confirmada" && estado !== "anulada") return { estado: "error", mensaje: "Acción no válida." };
  if (estado === "anulada" && observacion.length < 5) return { estado: "error", mensaje: "Escribe por qué se anula la carga (mínimo 5 caracteres)." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("libera_cerrar_carga", { p_carga: id, p_estado: estado, p_observacion: observacion });
  if (error) {
    console.error("No se pudo cerrar la carga", id, error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: estado === "confirmada" ? "Carga confirmada: sus facturas ya no aparecerán como pendientes." : "Carga anulada: sus facturas volvieron a pendientes." };
}

/** Crea o edita un proveedor de la lista. */
export async function guardarProveedor(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.configurar");
  if (sinAcceso) return sinAcceso;
  const id = entero(formData.get("id"));
  const codigoSap = textoLimpio(formData.get("codigoSap"), 30) || null;
  const nit = String(formData.get("nit") ?? "").split("-")[0].replace(/\D/g, "") || null;
  const nombreSap = textoLimpio(formData.get("nombreSap"), 200);
  const nombreLibera = textoLimpio(formData.get("nombreLibera"), 200) || null;
  const modeloTexto = String(formData.get("modelo") ?? "");
  const modelo = modeloTexto === "1" ? 1 : modeloTexto === "2" ? 2 : null;
  const diasTexto = String(formData.get("dias") ?? "").trim();
  const dias = diasTexto ? Number(diasTexto) : null;
  const origen = String(formData.get("origenCufe") ?? "manual") as OrigenCufe;
  const observaciones = textoLimpio(formData.get("observaciones"), 500) || null;
  const activo = formData.get("activo") === "on";

  if (nombreSap.length < 2) return { estado: "error", mensaje: "Escribe el nombre del proveedor como aparece en SAP." };
  if (!codigoSap && !nit) return { estado: "error", mensaje: "Escribe el NIT o el código SAP: sin uno de los dos no se pueden buscar sus facturas." };
  if (nit && (nit.length < 5 || nit.length > 15)) return { estado: "error", mensaje: "El NIT debe tener entre 5 y 15 dígitos, sin dígito de verificación." };
  if (dias !== null && (!Number.isInteger(dias) || dias < 0 || dias > 365)) return { estado: "error", mensaje: "Los días deben ser un número entero entre 0 y 365." };
  if (!ORIGENES_CUFE.includes(origen)) return { estado: "error", mensaje: "Elige de dónde se obtiene el CUFE." };

  const fila = { codigo_sap: codigoSap, nit, nombre_sap: nombreSap, nombre_libera: nombreLibera, modelo, dias, origen_cufe: origen, observaciones, activo };
  const supabase = await createClient();
  const { error } = id ? await supabase.from("libera_proveedores").update(fila).eq("id", id) : await supabase.from("libera_proveedores").insert(fila);
  if (error) {
    console.error("No se pudo guardar el proveedor", id, error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: `Proveedor ${nombreSap} guardado.` };
}

/** Busca en SAP el código del proveedor por su NIT y lo guarda si hay exactamente uno. */
export async function completarCodigoSap(_previo: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sinAcceso = await exigir("conciliacion-libera.configurar");
  if (sinAcceso) return sinAcceso;
  const id = entero(formData.get("id"));
  const proveedor = (await cargarProveedores()).find((p) => p.id === id);
  if (!proveedor) return { estado: "error", mensaje: "No se encontró el proveedor. Recarga la página." };
  if (!proveedor.nit) return { estado: "error", mensaje: "El proveedor no tiene NIT: escríbelo o pon el código SAP a mano." };

  let candidatos;
  try {
    candidatos = await buscarProveedoresPorNit(proveedor.nit);
  } catch (e) {
    console.error("No se pudo buscar el proveedor en SAP", proveedor.id, e instanceof Error ? e.message : e);
    return { estado: "error", mensaje: "No pudimos consultar SAP. Intenta de nuevo en unos segundos." };
  }
  if (candidatos.length === 0) return { estado: "error", mensaje: "En SAP no hay un proveedor con ese NIT." };
  if (candidatos.length > 1) return { estado: "error", mensaje: `En SAP hay ${candidatos.length} proveedores con ese NIT (${candidatos.map((c) => c.codigo).join(", ")}). Escribe el código correcto a mano.` };

  const supabase = await createClient();
  const { error } = await supabase.from("libera_proveedores").update({ codigo_sap: candidatos[0].codigo }).eq("id", proveedor.id);
  if (error) {
    console.error("No se pudo guardar el código SAP", proveedor.id, error.code, error.message);
    return { estado: "error", mensaje: mensajeBase(error) };
  }
  revalidatePath(RUTA, "layout");
  return { estado: "ok", mensaje: `Código SAP ${candidatos[0].codigo} (${candidatos[0].nombre}).` };
}
