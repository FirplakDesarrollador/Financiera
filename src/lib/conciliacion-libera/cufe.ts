// Validación del CUFE (Código Único de Factura Electrónica, DIAN): 96 caracteres hexadecimales (SHA-384).
// Hoy Financiera revisa a mano que el texto pegado tenga 96 caracteres; aquí se valida también que sea hexadecimal,
// sin espacios ni saltos de línea. La base repite la misma regla (check en financiera.libera_facturas).
// Validar el formato no certifica que el CUFE sea auténtico ni que corresponda a la factura: eso se confirma con el XML.

export const LARGO_CUFE = 96;

/** Quita espacios y saltos de línea (los que deja copiar desde un PDF) y pasa a minúsculas, como en el archivo de carga. */
export function normalizarCufe(texto: string | null | undefined): string {
  return (texto ?? "").replace(/\s+/g, "").toLowerCase();
}

export type ValidacionCufe = { valido: boolean; cufe: string; largo: number; error: string | null };

export function validarCufe(texto: string | null | undefined): ValidacionCufe {
  const cufe = normalizarCufe(texto);
  const largo = cufe.length;
  if (!largo) return { valido: false, cufe, largo, error: "Pega el CUFE de la factura." };
  if (/[^0-9a-f]/.test(cufe)) return { valido: false, cufe, largo, error: "El CUFE solo puede tener números del 0 al 9 y letras de la a a la f." };
  if (largo !== LARGO_CUFE) return { valido: false, cufe, largo, error: `El CUFE debe tener ${LARGO_CUFE} caracteres y tiene ${largo}.` };
  return { valido: true, cufe, largo, error: null };
}

/** Forma corta para tablas: primeros y últimos caracteres. */
export function cufeCorto(cufe: string): string {
  return cufe.length > 16 ? `${cufe.slice(0, 8)}…${cufe.slice(-6)}` : cufe;
}
