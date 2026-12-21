import type { ReactNode } from "react";
import { House, ShieldCheck } from "lucide-react";
import AppShell, { type NavGroup } from "@/components/AppShell";
import { SinAcceso } from "@/components/ModuloShell";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";

const navegacion: NavGroup[] = [
  { label: "Financiera", items: [{ href: "/", label: "Inicio", icon: <House size={17} aria-hidden="true" /> }] },
  { label: "Administración", items: [{ href: "/admin/permisos", label: "Permisos", icon: <ShieldCheck size={17} aria-hidden="true" /> }] },
];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [usuario, acceso] = await Promise.all([getSessionUser(), obtenerAcceso()]);
  return (
    <AppShell navigation={acceso.esAdmin ? navegacion : navegacion.slice(0, 1)} title="Administración" user={{ name: usuario?.name ?? "Usuario Firplak", email: usuario?.email ?? "" }}>
      <div className="modulo-pagina">{acceso.esAdmin ? children : <SinAcceso texto="La administración de permisos es solo para administradores de la plataforma." />}</div>
    </AppShell>
  );
}
