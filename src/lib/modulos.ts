import { FileCheck2, type LucideIcon } from "lucide-react";

// Catálogo de módulos de Financiera: así aparecen en el portal y en el menú lateral.
// "en-desarrollo": el módulo existe pero todavía no está validado con el área.
export type EstadoModulo = "en-desarrollo" | "en-validacion" | "en-produccion";

export type Modulo = {
  slug: string;
  titulo: string;
  descripcion: string;
  estado: EstadoModulo;
  href: string;
  icon: LucideIcon;
};

export const modulos: Modulo[] = [
  {
    slug: "conciliacion-libera",
    titulo: "Conciliación SAP – Libera",
    descripcion: "Facturas de proveedores que faltan por cargar en Libera: CUFE validado, archivo de carga del día e historial de cargas.",
    estado: "en-desarrollo",
    href: "/conciliacion-libera",
    icon: FileCheck2,
  },
];

export const estadoLabel: Record<EstadoModulo, string> = {
  "en-desarrollo": "En desarrollo",
  "en-validacion": "En validación",
  "en-produccion": "En producción",
};
