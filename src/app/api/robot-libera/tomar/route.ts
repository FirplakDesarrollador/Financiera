import { NextResponse } from "next/server";
import { generarLibro } from "@/lib/conciliacion-libera/excel";
import { exigirLlaveRobot } from "@/lib/conciliacion-libera/robot-api";
import { copiarCargaEnSharePoint } from "@/lib/conciliacion-libera/robot-libera";
import type { FilaCarga } from "@/lib/conciliacion-libera/types";
import { createServiceClient } from "@/lib/supabase/servicio";

// El programa del PC pregunta si hay un envío a Libera en cola. Si hay, lo toma (queda «en_proceso») y recibe el
// archivo exacto a subir (.xlsx en base64) y cuántas facturas tiene. La copia en SharePoint se hace aquí, en el
// servidor: el PC no necesita credenciales de Microsoft. 204 = no hay nada.
export const dynamic = "force-dynamic";

type Tomado = { envio: number; carga: number; intento: number; archivo: string; filas: (Omit<FilaCarga, "valorNeto"> & { valorNeto: number | string })[] };

export async function POST(request: Request) {
  const rechazo = exigirLlaveRobot(request);
  if (rechazo) return rechazo;

  const db = createServiceClient();
  const { data, error } = await db.rpc("libera_robot_tomar");
  if (error) {
    console.error("Robot PC: no se pudo tomar un envío", error.code, error.message);
    return NextResponse.json({ error: "No se pudo consultar la cola de envíos." }, { status: 500 });
  }
  if (!data) return new NextResponse(null, { status: 204 });

  const t = data as Tomado;
  const filas: FilaCarga[] = t.filas.map((f) => ({ ...f, valorNeto: Number(f.valorNeto) }));
  const libro = generarLibro(filas);
  const { copia, aviso } = await copiarCargaEnSharePoint(t.archivo, libro, t.intento);
  if (copia.length) {
    const { error: e } = await db.rpc("libera_robot_actualizar", {
      p_envio: t.envio, p_estado: "en_proceso", p_paso: "Copia guardada en SharePoint", p_mensaje: null, p_cantidad: null, p_archivos: copia,
    });
    if (e) console.error("Robot PC: no se registró la copia en SharePoint", t.envio, e.message);
  }

  return NextResponse.json({
    envio: t.envio, carga: t.carga, intento: t.intento, archivo: t.archivo, cantidad: filas.length,
    libro: Buffer.from(libro).toString("base64"), aviso: aviso ?? null,
  });
}
