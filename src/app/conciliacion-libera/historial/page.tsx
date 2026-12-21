import Link from "next/link";
import EstadoVacio from "@/components/datos/EstadoVacio";
import Envios from "@/components/conciliacion-libera/Envios";
import { cargarEnvios, cargarEventos } from "@/lib/conciliacion-libera/datos";
import { RUTA, TITULO_MODULO, type Evento } from "@/lib/conciliacion-libera/types";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: `Historial · ${TITULO_MODULO} | Financiera Firplak` };

const ESTADOS: Record<string, string> = { pendiente: "pendiente", descartada: "no se carga", en_carga: "en archivo de carga", confirmada: "cargada en Libera" };

/** Descripción legible de un evento de auditoría (lo escriben los triggers de la base). */
function describir(e: Evento): { titulo: string; detalle: string | null; enlace: string | null } {
  const d = (e.detalle ?? {}) as Record<string, unknown>;
  if (e.entidad === "carga") {
    const envio: Record<string, string> = { envio_enviada: "El robot subió a Libera la carga", envio_revisar: "El robot envió (revisar en Libera) la carga", envio_error: "El robot no pudo subir la carga" };
    const titulo = envio[e.accion] ?? (e.accion === "generar" ? "Generó la carga" : e.accion === "confirmada" ? "Confirmó la carga en Libera" : e.accion === "eliminar" ? "Eliminó la carga" : "Anuló la carga");
    if (envio[e.accion]) return { titulo: `${titulo} #${e.clave}`, detalle: (d.mensaje as string) || null, enlace: `${RUTA}/cargas/${e.clave}` };
    return { titulo: `${titulo} #${e.clave}`, detalle: [d.archivo, d.observacion].filter(Boolean).join(" · ") || null, enlace: `${RUTA}/cargas/${e.clave}` };
  }
  if (e.entidad === "factura") {
    const estado = ESTADOS[String(d.estado)] ?? String(d.estado);
    const anterior = d.estado_anterior ? ESTADOS[String(d.estado_anterior)] ?? String(d.estado_anterior) : null;
    const titulo = d.cufe_cambio && d.estado === d.estado_anterior ? "Registró el CUFE" : anterior ? `Pasó de ${anterior} a ${estado}` : d.cufe_cambio ? "Registró el CUFE" : `Quedó ${estado}`;
    return { titulo: `Factura SAP (DocEntry ${e.clave}): ${titulo}`, detalle: (d.motivo as string) ?? null, enlace: d.carga_id ? `${RUTA}/cargas/${d.carga_id}` : null };
  }
  const nombre = (d.despues as Record<string, unknown> | undefined)?.nombre_sap ?? d.nombre_sap ?? `#${e.clave}`;
  return { titulo: `${e.accion === "insert" ? "Agregó" : "Editó"} el proveedor ${nombre}`, detalle: null, enlace: null };
}

export default async function HistorialPage() {
  const [eventos, envios] = await Promise.all([cargarEventos(), cargarEnvios({ limite: 50 }, true)]);
  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">FINANCIERA <span>·</span> LIBERA</span>
          <h1>Historial</h1>
          <p>Archivos subidos a Libera con su evidencia, y quién registró CUFE, generó, confirmó o anuló cargas y cambió proveedores. Lo escribe la base de datos; no se puede editar.</p>
        </div>
      </header>
      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-subidas">
        <div className="billing-table-heading"><div><h2 id="titulo-subidas">Archivos subidos a Libera</h2><p>Cada subida del robot y la copia del archivo en SharePoint (Tesorería › Confirming › Archivos carga facturas).</p></div></div>
        {envios.length === 0
          ? <EstadoVacio titulo="Todavía no se ha subido ningún archivo" texto="Aparecerán aquí cuando el robot suba una carga a Libera." />
          : <Envios envios={envios} conCarga />}
      </section>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-historial">
        <div className="billing-table-heading"><div><h2 id="titulo-historial">Últimos {formatNumber(eventos.length)} cambios</h2></div></div>
        {eventos.length === 0 ? (
          <EstadoVacio titulo="Todavía no hay cambios" texto="Aquí aparecerá cada acción del módulo." />
        ) : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Historial, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla libera-tabla">
              <thead><tr><th scope="col">Fecha</th><th scope="col">Cambio</th><th scope="col">Persona</th></tr></thead>
              <tbody>
                {eventos.map((e) => {
                  const { titulo, detalle, enlace } = describir(e);
                  return (
                    <tr key={e.id}>
                      <td>{formatDateTime(e.fecha)}</td>
                      <td className="libera-celda-texto">{enlace ? <Link className="modulo-orden-link" href={enlace}>{titulo}</Link> : <span>{titulo}</span>}{detalle && <small>{detalle}</small>}</td>
                      <td>{e.actor}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
