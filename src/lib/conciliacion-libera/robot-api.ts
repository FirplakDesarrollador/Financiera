import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

// Autenticación de la API del robot de Libera del PC (/api/robot-libera/*): llave compartida LIBERA_ROBOT_TOKEN
// (mínimo 32 caracteres) en el encabezado «Authorization: Bearer …». Solo permite tomar envíos en cola y reportar su
// avance; nunca expone la clave de servicio de Supabase ni credenciales. Ficha: conciliacion-libera.md, sección 6d.

const huella = (texto: string) => createHash("sha256").update(texto).digest();

/** Devuelve una respuesta de error si la llave falta o no coincide; null si la petición es del robot. */
export function exigirLlaveRobot(request: Request): NextResponse | null {
  const esperada = process.env.LIBERA_ROBOT_TOKEN?.trim() ?? "";
  if (esperada.length < 32) return NextResponse.json({ error: "El robot del PC no está habilitado en este servidor." }, { status: 503 });
  const recibida = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  // Se comparan huellas de igual largo en tiempo constante.
  if (!recibida || !timingSafeEqual(huella(recibida), huella(esperada))) {
    return NextResponse.json({ error: "Llave del robot no válida." }, { status: 401 });
  }
  return null;
}
