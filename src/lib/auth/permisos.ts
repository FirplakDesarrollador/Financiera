// Catálogo de permisos de Financiera: «<módulo>.<acción>». Se otorgan a perfiles (financiera.perfil_permisos)
// y los perfiles a personas. Los administradores tienen todos. Ver supabase/migrations/20261217_financiera_base.sql
// y llm-wiki/decisiones/ADR-002-permisos.md. Al agregar un módulo o una acción, se agrega aquí.

export type DefinicionPermiso = { permiso: string; modulo: string; accion: string; descripcion: string };

export const CATALOGO_PERMISOS: DefinicionPermiso[] = [
  { permiso: "conciliacion-libera.consultar", modulo: "Conciliación SAP – Libera", accion: "Consultar", descripcion: "Ver facturas pendientes, proveedores, cargas e historial." },
  { permiso: "conciliacion-libera.preparar", modulo: "Conciliación SAP – Libera", accion: "Preparar cargas", descripcion: "Registrar CUFE, descartar facturas, generar el archivo de carga y confirmar o anular cargas." },
  { permiso: "conciliacion-libera.configurar", modulo: "Conciliación SAP – Libera", accion: "Configurar", descripcion: "Agregar y editar los proveedores que se revisan y su nombre en Libera." },
];

export const PERMISOS_VALIDOS = new Set(CATALOGO_PERMISOS.map((p) => p.permiso));

export type Acceso = { esAdmin: boolean; perfiles: string[]; permisos: Set<string> };

export const SIN_ACCESO: Acceso = { esAdmin: false, perfiles: [], permisos: new Set() };

export function puede(acceso: Acceso, permiso: string) {
  return acceso.esAdmin || acceso.permisos.has(permiso);
}

/** ¿Puede entrar al módulo? (permiso «<slug>.consultar»). */
export function puedeVerModulo(acceso: Acceso, slug: string) {
  return puede(acceso, `${slug}.consultar`);
}
