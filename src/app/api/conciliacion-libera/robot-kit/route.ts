import { NextResponse } from "next/server";
import { tienePermiso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";
import { armarKitRobot } from "@/lib/conciliacion-libera/robot-kit";

// Descarga del kit del robot de Libera para el PC (sin credenciales). Solo con permiso para preparar cargas.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await getSessionUser())) return NextResponse.json({ error: "La sesión expiró." }, { status: 401 });
  if (!(await tienePermiso("conciliacion-libera.preparar"))) return NextResponse.json({ error: "Sin permiso." }, { status: 403 });
  try {
    const { nombre, zip } = await armarKitRobot(new URL(request.url).origin);
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="robot-libera.zip"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("No se pudo armar el kit del robot", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "No se pudo armar el kit del robot." }, { status: 500 });
  }
}
