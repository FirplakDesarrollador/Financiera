import type { ReactNode } from "react";
import { Building2, FileSpreadsheet, History, ListChecks } from "lucide-react";
import ModuloShell, { type ItemModulo } from "@/components/ModuloShell";
import { RUTA, TITULO_MODULO } from "@/lib/conciliacion-libera/types";

const items: ItemModulo[] = [
  { href: RUTA, label: "Facturas pendientes", icon: <ListChecks size={17} aria-hidden="true" /> },
  { href: `${RUTA}/cargas`, label: "Cargas a Libera", icon: <FileSpreadsheet size={17} aria-hidden="true" /> },
  { href: `${RUTA}/proveedores`, label: "Proveedores", icon: <Building2 size={17} aria-hidden="true" /> },
  { href: `${RUTA}/historial`, label: "Historial", icon: <History size={17} aria-hidden="true" /> },
];

export default function ConciliacionLiberaLayout({ children }: { children: ReactNode }) {
  return <ModuloShell permiso="conciliacion-libera.consultar" grupo="Libera" items={items} titulo={TITULO_MODULO}>{children}</ModuloShell>;
}
