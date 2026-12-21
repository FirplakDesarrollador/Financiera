import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { generarLibro } from "@/lib/conciliacion-libera/excel";
import { credencialesLiberaPresentes, robotOcupado as nucleoOcupado, subirArchivoALibera, type Avance } from "@/lib/conciliacion-libera/robot-libera-nucleo";
import type { Evidencia, FilaCarga } from "@/lib/conciliacion-libera/types";
import { sharepointCargasConfigurado, subirCargaASharePoint } from "@/lib/sharepoint/subir";

// Subida de una carga a Libera desde la app. Ficha: llm-wiki/procesos/conciliacion-libera.md, sección 6d.
// Dos modos, porque el robot necesita un Edge visible para que una persona marque el reCAPTCHA de Libera:
// - «servidor»: la app corre en el PC de quien carga (npm run dev / start). El robot corre aquí mismo, con la sesión
//   del usuario que generó la carga.
// - «pc»: la app corre en Vercel. El envío queda «en_cola» y el programa local del PC (npm run robot:libera) lo toma por
//   la API /api/robot-libera con LIBERA_ROBOT_TOKEN. Las credenciales de Libera viven solo en ese PC.

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;
export type ModoRobot = "servidor" | "pc";

/** Cómo se sube a Libera en este servidor, o null si la subida es a mano. */
export function modoRobotLibera(): ModoRobot | null {
  const elegido = process.env.LIBERA_ROBOT_MODO?.trim().toLowerCase();
  const pcListo = (process.env.LIBERA_ROBOT_TOKEN?.trim().length ?? 0) >= 32;
  if (elegido === "pc" || (process.env.VERCEL && !elegido)) return pcListo ? "pc" : null;
  // En Vercel no hay Edge ni pantalla: el modo «servidor» no puede funcionar allí.
  if (process.env.VERCEL) return null;
  return credencialesLiberaPresentes() ? "servidor" : null;
}

export const robotOcupado = () => nucleoOcupado();

/** Copia del archivo en SharePoint (carpeta de cargas de Tesorería), solo en el primer intento. Nunca lanza. */
export async function copiarCargaEnSharePoint(archivo: string, libro: Buffer, intento: number): Promise<{ copia: Evidencia[]; aviso?: string }> {
  if (!sharepointCargasConfigurado() || intento !== 1) return { copia: [] };
  try {
    const sp = await subirCargaASharePoint(archivo, libro);
    return { copia: [{ ruta: sp.url, nombre: sp.nombre }] };
  } catch (e) {
    const aviso = `No se guardó la copia en SharePoint: ${e instanceof Error ? e.message : "error desconocido"}`;
    console.error("Libera:", aviso);
    return { copia: [], aviso };
  }
}

type Datos = { envioId: number; cargaId: number; intento: number; archivo: string; filas: FilaCarga[] };

/** Modo «servidor»: ejecuta aquí un envío ya iniciado con `libera_iniciar_envio`. No lanza errores. */
export async function ejecutarEnvioLibera(supabase: SupabaseClient, datos: Datos): Promise<void> {
  const avanzar = (a: Avance) => actualizar(supabase, datos.envioId, a);
  const libro = generarLibro(datos.filas);
  const { copia, aviso } = await copiarCargaEnSharePoint(datos.archivo, libro, datos.intento);
  if (copia.length) await avanzar({ estado: "en_proceso", paso: "Copia guardada en SharePoint", archivos: copia });
  await subirArchivoALibera({ archivo: datos.archivo, libro, cantidad: datos.filas.length }, avanzar, aviso);
}

async function actualizar(supabase: SupabaseClient, envio: number, a: Avance) {
  const { error } = await supabase.rpc("libera_actualizar_envio", {
    p_envio: envio, p_estado: a.estado, p_paso: a.paso ?? null, p_mensaje: a.mensaje ?? null,
    p_cantidad: a.cantidad ?? null, p_archivos: a.archivos?.length ? a.archivos : null,
  });
  if (error) console.error("Libera: no se pudo registrar el avance del envío", envio, error.message);
}
