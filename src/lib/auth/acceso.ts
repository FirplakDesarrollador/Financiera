import "server-only";
import { cache } from "react";
import { getSessionUser } from "@/lib/auth/session";
import { SIN_ACCESO, puede, type Acceso } from "@/lib/auth/permisos";
import { createClient } from "@/lib/supabase/server";

/** Permisos de la sesión (una consulta por petición). La base es la fuente de verdad: financiera.permisos_sesion(). */
export const obtenerAcceso = cache(async (): Promise<Acceso> => {
  if (!(await getSessionUser())) return SIN_ACCESO;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("permisos_sesion");
  if (error) {
    console.error("No se pudieron leer los permisos", error.code, error.message);
    return SIN_ACCESO;
  }
  const d = (data ?? {}) as { es_admin?: boolean; perfiles?: string[]; permisos?: string[] };
  return { esAdmin: Boolean(d.es_admin), perfiles: d.perfiles ?? [], permisos: new Set(d.permisos ?? []) };
});

/** Para Server Actions y rutas API: true si la sesión tiene el permiso. */
export async function tienePermiso(permiso: string) {
  return puede(await obtenerAcceso(), permiso);
}

export const SIN_PERMISO_MENSAJE = "No tienes permiso para hacer este cambio. Si lo necesitas, pídeselo al administrador de la plataforma.";
