import "server-only";
import { createClient as crearCliente } from "@supabase/supabase-js";
import { normalizarCufe, validarCufe } from "@/lib/conciliacion-libera/cufe";

// CUFE de las facturas de proveedor desde el Supabase de Contabilidad (proyecto «Visitantes y proveedores»), tabla
// Registro_Facturas, que Contabilidad sincroniza desde Facture. Solo lectura, solo servidor, con la llave pública
// (no la de servicio). Si faltan las variables, la función no hace nada y el CUFE se sigue registrando a mano.

const nitBase = (v: unknown) => String(v ?? "").split("-")[0].replace(/\D/g, "");
const facturaNormal = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function contabilidadConfigurada(): boolean {
  return Boolean(process.env.CONTABILIDAD_SUPABASE_URL?.trim() && process.env.CONTABILIDAD_SUPABASE_ANON_KEY?.trim());
}

/**
 * CUFE válidos (96 hexadecimales) por clave NIT|FACTURA. Si una factura tiene en Contabilidad dos CUFE válidos
 * distintos, no se usa ninguno (se deja para revisión manual). Los CUFE que no tienen 96 caracteres se devuelven
 * aparte para mostrar el motivo.
 */
export async function leerCufesContabilidad(
  facturas: { nit: string | null; factura: string }[],
): Promise<{ validos: Map<string, string>; invalidos: Map<string, string> }> {
  const validos = new Map<string, string>();
  const invalidos = new Map<string, string>();
  if (!contabilidadConfigurada() || !facturas.length) return { validos, invalidos };

  const db = crearCliente(process.env.CONTABILIDAD_SUPABASE_URL!.trim(), process.env.CONTABILIDAD_SUPABASE_ANON_KEY!.trim(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const buscadas = new Set(facturas.filter((f) => f.nit && f.factura).map((f) => `${f.nit}|${facturaNormal(f.factura)}`));
  const nits = [...new Set(facturas.map((f) => f.nit).filter((n): n is string => Boolean(n)))];
  const encontrados = new Map<string, Set<string>>();

  for (const nit of nits) {
    const { data, error } = await db.from("Registro_Facturas").select("Nit, Nro_Factura, CUFE").ilike("Nit", `${nit}%`).limit(10000);
    if (error) throw new Error(`No se pudo leer el CUFE en Contabilidad: ${error.message}`);
    for (const r of data ?? []) {
      if (nitBase(r.Nit) !== nit) continue; // otro NIT que empieza igual
      const clave = `${nit}|${facturaNormal(r.Nro_Factura)}`;
      if (!buscadas.has(clave)) continue;
      const cufe = normalizarCufe(String(r.CUFE ?? ""));
      if (!cufe) continue;
      if (!encontrados.has(clave)) encontrados.set(clave, new Set());
      encontrados.get(clave)!.add(cufe);
    }
  }

  for (const [clave, cufes] of encontrados) {
    const buenos = [...cufes].filter((c) => validarCufe(c).valido);
    if (buenos.length === 1) validos.set(clave, buenos[0]);
    else if (buenos.length === 0) invalidos.set(clave, [...cufes][0]);
  }
  return { validos, invalidos };
}
