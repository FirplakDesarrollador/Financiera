"use server";

import { revalidatePath } from "next/cache";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { esCorreoPermitido } from "@/lib/auth/dominio";
import { PERMISOS_VALIDOS } from "@/lib/auth/permisos";
import { createClient } from "@/lib/supabase/server";

// Cambios de permisos. Todo pasa por financiera.cambiar_permisos() en una transacción: valida que sea
// administrador, exige el motivo y los triggers escriben el historial.

export type EstadoPermisos = { estado: "inicial" | "error" | "ok"; mensaje: string };

type Cambio = Record<string, string | number | string[]>;

const RUTA = "/admin/permisos";

function motivoDe(formData: FormData) {
  return String(formData.get("motivo") ?? "").replace(/\s+/g, " ").trim();
}

async function aplicar(motivo: string, cambios: Cambio[], ok: string): Promise<EstadoPermisos> {
  if (!(await obtenerAcceso()).esAdmin) return { estado: "error", mensaje: "Solo un administrador puede cambiar permisos." };
  if (motivo.length < 5) return { estado: "error", mensaje: "Escribe el motivo del cambio (mínimo 5 caracteres)." };
  if (motivo.length > 500) return { estado: "error", mensaje: "El motivo admite máximo 500 caracteres." };
  if (cambios.length === 0) return { estado: "ok", mensaje: "No había cambios para guardar." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cambiar_permisos", { p_motivo: motivo, p_cambios: cambios });
  if (error) {
    console.error("No se pudieron cambiar los permisos", error.code, error.message);
    // Los mensajes de la base están escritos para el usuario (P0001 = raise exception).
    return { estado: "error", mensaje: error.code === "P0001" || error.code === "42501" ? error.message : "No pudimos guardar el cambio. Intenta de nuevo." };
  }
  revalidatePath(RUTA);
  return { estado: "ok", mensaje: ok };
}

/** Perfiles y rol de administrador de una persona (existente o nueva). */
export async function guardarPersona(_previo: EstadoPermisos, formData: FormData): Promise<EstadoPermisos> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!esCorreoPermitido(email) || !/^[^\s@]+@[^\s@]+$/.test(email)) return { estado: "error", mensaje: "Escribe un correo @firplak.com válido." };
  const nuevos = new Set(formData.getAll("perfiles").map(Number).filter((n) => Number.isInteger(n) && n > 0));
  const admin = formData.get("admin") === "on";

  const supabase = await createClient();
  const [asignados, esAdmin] = await Promise.all([
    supabase.from("usuario_perfiles").select("perfil_id").eq("email", email),
    supabase.from("administradores").select("email").eq("email", email),
  ]);
  if (asignados.error || esAdmin.error) return { estado: "error", mensaje: "No pudimos leer los permisos actuales. Recarga la página." };
  const actuales = new Set((asignados.data ?? []).map((a) => a.perfil_id));
  const cambios: Cambio[] = [];
  for (const id of nuevos) if (!actuales.has(id)) cambios.push({ op: "asignar_perfil", email, perfil_id: id });
  for (const id of actuales) if (!nuevos.has(id)) cambios.push({ op: "quitar_perfil", email, perfil_id: id });
  const eraAdmin = (esAdmin.data ?? []).length > 0;
  if (admin && !eraAdmin) cambios.push({ op: "dar_admin", email });
  if (!admin && eraAdmin) cambios.push({ op: "quitar_admin", email });
  return aplicar(motivoDe(formData), cambios, `Permisos de ${email} guardados.`);
}

/** Crea o edita un perfil y su lista de permisos. */
export async function guardarPerfil(_previo: EstadoPermisos, formData: FormData): Promise<EstadoPermisos> {
  const id = Number(formData.get("id") || 0);
  const nombre = String(formData.get("nombre") ?? "").replace(/\s+/g, " ").trim();
  const descripcion = String(formData.get("descripcion") ?? "").replace(/\s+/g, " ").trim();
  const permisos = [...new Set(formData.getAll("permisos").map(String))].filter((p) => PERMISOS_VALIDOS.has(p));
  if (nombre.length < 2 || nombre.length > 80) return { estado: "error", mensaje: "El nombre del perfil debe tener entre 2 y 80 caracteres." };
  if (descripcion.length > 300) return { estado: "error", mensaje: "La descripción admite máximo 300 caracteres." };

  if (!id) return aplicar(motivoDe(formData), [{ op: "crear_perfil", nombre, descripcion, permisos }], `Perfil «${nombre}» creado.`);

  const supabase = await createClient();
  const [perfil, actuales] = await Promise.all([
    supabase.from("perfiles").select("nombre, descripcion").eq("id", id).maybeSingle(),
    supabase.from("perfil_permisos").select("permiso").eq("perfil_id", id),
  ]);
  if (perfil.error || actuales.error || !perfil.data) return { estado: "error", mensaje: "El perfil ya no existe. Recarga la página." };
  const cambios: Cambio[] = [];
  if (perfil.data.nombre !== nombre || (perfil.data.descripcion ?? "") !== descripcion) cambios.push({ op: "editar_perfil", perfil_id: id, nombre, descripcion });
  const antes = new Set((actuales.data ?? []).map((p) => p.permiso));
  for (const p of permisos) if (!antes.has(p)) cambios.push({ op: "agregar_permiso", perfil_id: id, permiso: p });
  for (const p of antes) if (!permisos.includes(p)) cambios.push({ op: "quitar_permiso", perfil_id: id, permiso: p });
  return aplicar(motivoDe(formData), cambios, `Perfil «${nombre}» guardado.`);
}

export async function eliminarPerfil(_previo: EstadoPermisos, formData: FormData): Promise<EstadoPermisos> {
  const id = Number(formData.get("id") || 0);
  if (!id) return { estado: "error", mensaje: "No se identificó el perfil." };
  return aplicar(motivoDe(formData), [{ op: "eliminar_perfil", perfil_id: id }], "Perfil eliminado.");
}
