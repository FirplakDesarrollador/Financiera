import type { ReactNode } from "react";
import Link from "next/link";
import { House, Lock, ShieldCheck } from "lucide-react";
import AppShell, { type NavGroup, type NavItem } from "@/components/AppShell";
import EstadoVacio from "@/components/datos/EstadoVacio";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puede } from "@/lib/auth/permisos";
import { getSessionUser } from "@/lib/auth/session";

export type ItemModulo = NavItem & { /** Permiso extra para ver la opción (además del de consultar el módulo). */ permiso?: string };

/**
 * Shell de un módulo con control de acceso: sin «<permiso>» muestra el aviso de acceso en lugar del contenido,
 * y oculta del menú las opciones cuyo permiso no tiene la persona. La base vuelve a validar (RLS).
 */
export default async function ModuloShell({ permiso, grupo, items, titulo, children }: {
  permiso: string;
  grupo: string;
  items: ItemModulo[];
  titulo: string;
  children: ReactNode;
}) {
  const [usuario, acceso] = await Promise.all([getSessionUser(), obtenerAcceso()]);
  const permitido = puede(acceso, permiso);
  const inicio: NavGroup = { label: "Financiera", items: [{ href: "/", label: "Inicio", icon: <House size={17} aria-hidden="true" /> }] };
  const navegacion: NavGroup[] = [inicio];
  if (permitido) navegacion.push({ label: grupo, items: items.filter((i) => !i.permiso || puede(acceso, i.permiso)).map(({ href, label, icon }) => ({ href, label, icon })) });
  if (acceso.esAdmin) navegacion.push({ label: "Administración", items: [{ href: "/admin/permisos", label: "Permisos", icon: <ShieldCheck size={17} aria-hidden="true" /> }] });

  return (
    <AppShell navigation={navegacion} title={titulo} user={{ name: usuario?.name ?? "Usuario Firplak", email: usuario?.email ?? "" }}>
      <div className="modulo-pagina">
        {permitido ? children : <SinAcceso />}
      </div>
    </AppShell>
  );
}

export function SinAcceso({ texto }: { texto?: string }) {
  return (
    <section className="billing-panel">
      <EstadoVacio
        titulo="No tienes acceso a esta sección"
        texto={texto ?? "Pídele al administrador de la plataforma que te asigne el perfil que corresponde a tu cargo."}
        accion={<Link className="billing-secondary-button" href="/"><Lock size={15} aria-hidden="true" /> Volver al inicio</Link>}
      />
    </section>
  );
}
