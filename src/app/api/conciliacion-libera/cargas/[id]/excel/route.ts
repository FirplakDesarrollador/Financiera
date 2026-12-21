import { NextResponse } from "next/server";
import { tienePermiso } from "@/lib/auth/acceso";
import { getSessionUser } from "@/lib/auth/session";
import { cargarCarga } from "@/lib/conciliacion-libera/datos";
import { generarLibro } from "@/lib/conciliacion-libera/excel";

// Descarga del archivo de carga a Libera. Se arma con la foto guardada de la carga (no se vuelve a leer SAP),
// así el archivo es siempre el mismo que se entregó.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSessionUser())) return NextResponse.json({ error: "La sesión expiró." }, { status: 401 });
  if (!(await tienePermiso("conciliacion-libera.consultar"))) return NextResponse.json({ error: "Sin permiso." }, { status: 403 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Carga no válida." }, { status: 400 });
  const resultado = await cargarCarga(id);
  if (!resultado) return NextResponse.json({ error: "La carga no existe." }, { status: 404 });

  const archivo = generarLibro(resultado.filas);
  const nombre = resultado.carga.archivo;
  return new NextResponse(new Uint8Array(archivo), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="carga-libera-${id}.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      "Cache-Control": "no-store",
    },
  });
}
