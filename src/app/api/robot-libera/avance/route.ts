import { NextResponse } from "next/server";
import { exigirLlaveRobot } from "@/lib/conciliacion-libera/robot-api";
import { createServiceClient } from "@/lib/supabase/servicio";

// El programa del PC reporta el avance o el resultado de un envío que tomó. La base solo acepta envíos en modo «pc»
// que sigan en curso; «enviada» confirma la carga (financiera.libera_robot_actualizar).
export const dynamic = "force-dynamic";

const ESTADOS = new Set(["en_proceso", "esperando_ingreso", "enviada", "revisar", "error"]);
const texto = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export async function POST(request: Request) {
  const rechazo = exigirLlaveRobot(request);
  if (rechazo) return rechazo;

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo no válido." }, { status: 400 });
  }
  const envio = Number(cuerpo.envio);
  const estado = String(cuerpo.estado ?? "");
  const cantidad = cuerpo.cantidad == null ? null : Number(cuerpo.cantidad);
  if (!Number.isInteger(envio) || envio <= 0 || !ESTADOS.has(estado) || (cantidad !== null && !Number.isInteger(cantidad))) {
    return NextResponse.json({ error: "Datos del avance no válidos." }, { status: 400 });
  }

  const db = createServiceClient();
  const { error } = await db.rpc("libera_robot_actualizar", {
    p_envio: envio, p_estado: estado, p_paso: texto(cuerpo.paso, 200), p_mensaje: texto(cuerpo.mensaje, 2000), p_cantidad: cantidad, p_archivos: null,
  });
  if (error) {
    console.error("Robot PC: no se registró el avance", envio, error.code, error.message);
    return NextResponse.json({ error: "No se pudo registrar el avance." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
