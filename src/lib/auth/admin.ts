import "server-only";
import { createClient } from "@/lib/supabase/server";

// Lectura de permisos para /admin/permisos. El RLS solo entrega estas tablas a administradores.

export type Persona = {
  email: string;
  nombre: string | null;
  ultimoIngreso: string | null;
  esAdmin: boolean;
  perfiles: number[];
};

export type Perfil = { id: number; nombre: string; descripcion: string | null; permisos: string[]; personas: string[] };

export type EntradaHistorial = {
  id: number;
  accion: string;
  email: string | null;
  perfilNombre: string | null;
  permiso: string | null;
  detalle: string | null;
  afectados: string[] | null;
  motivo: string | null;
  actor: string;
  fecha: string;
};

export async function cargarPermisos() {
  const supabase = await createClient();
  const [usuarios, admins, perfiles, permisos, asignaciones, historial] = await Promise.all([
    supabase.from("usuarios").select("email, nombre, ultimo_ingreso"),
    supabase.from("administradores").select("email"),
    supabase.from("perfiles").select("id, nombre, descripcion").order("nombre"),
    supabase.from("perfil_permisos").select("perfil_id, permiso"),
    supabase.from("usuario_perfiles").select("email, perfil_id"),
    supabase.from("permisos_historial").select("id, accion, email, perfil_nombre, permiso, detalle, afectados, motivo, actor, fecha").order("fecha", { ascending: false }).limit(300),
  ]);
  for (const r of [usuarios, admins, perfiles, permisos, asignaciones, historial]) if (r.error) throw new Error(`No se pudieron leer los permisos: ${r.error.message}`);

  const personas = new Map<string, Persona>();
  const asegurar = (email: string) => {
    let p = personas.get(email);
    if (!p) { p = { email, nombre: null, ultimoIngreso: null, esAdmin: false, perfiles: [] }; personas.set(email, p); }
    return p;
  };
  for (const u of usuarios.data ?? []) Object.assign(asegurar(u.email), { nombre: u.nombre, ultimoIngreso: u.ultimo_ingreso });
  for (const a of admins.data ?? []) asegurar(a.email).esAdmin = true;
  for (const a of asignaciones.data ?? []) asegurar(a.email).perfiles.push(a.perfil_id);

  const listaPerfiles: Perfil[] = (perfiles.data ?? []).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    descripcion: p.descripcion,
    permisos: (permisos.data ?? []).filter((x) => x.perfil_id === p.id).map((x) => x.permiso).sort(),
    personas: (asignaciones.data ?? []).filter((x) => x.perfil_id === p.id).map((x) => x.email).sort(),
  }));

  const listaPersonas = [...personas.values()].sort((a, b) => (a.nombre ?? a.email).localeCompare(b.nombre ?? b.email, "es"));
  const historialLista: EntradaHistorial[] = (historial.data ?? []).map((h) => ({
    id: h.id, accion: h.accion, email: h.email, perfilNombre: h.perfil_nombre, permiso: h.permiso, detalle: h.detalle,
    afectados: h.afectados, motivo: h.motivo, actor: h.actor, fecha: h.fecha,
  }));
  return { personas: listaPersonas, perfiles: listaPerfiles, historial: historialLista };
}

export const ACCION_TEXTO: Record<string, string> = {
  dar_admin: "Dio el rol de administrador",
  quitar_admin: "Quitó el rol de administrador",
  asignar_perfil: "Asignó el perfil",
  quitar_perfil: "Quitó el perfil",
  crear_perfil: "Creó el perfil",
  editar_perfil: "Editó el perfil",
  eliminar_perfil: "Eliminó el perfil",
  agregar_permiso: "Agregó un permiso al perfil",
  quitar_permiso: "Quitó un permiso del perfil",
};
