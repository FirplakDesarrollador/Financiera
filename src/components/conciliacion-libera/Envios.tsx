import Link from "next/link";
import { FileSpreadsheet, Image as Imagen } from "lucide-react";
import { ESTADO_ENVIO_TEXTO, RUTA, type Envio } from "@/lib/conciliacion-libera/types";
import { formatDateTime } from "@/lib/format";

/** Tabla de intentos de envío a Libera con la copia del archivo en SharePoint. */
export default function Envios({ envios, conCarga = false }: { envios: Envio[]; conCarga?: boolean }) {
  return (
    <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Envíos a Libera, desplazable horizontalmente">
      <table className="billing-data-table modulo-tabla libera-tabla">
        <thead>
          <tr>
            {conCarga && <th scope="col">Carga</th>}
            <th scope="col">Intento</th><th scope="col">Estado</th><th scope="col">Detalle</th><th scope="col">Evidencia</th><th scope="col">Inició</th>
          </tr>
        </thead>
        <tbody>
          {envios.map((e) => (
            <tr key={e.id}>
              {conCarga && <td><Link className="modulo-orden-link" href={`${RUTA}/cargas/${e.cargaId}`}>#{e.cargaId}</Link></td>}
              <td>{e.intento}</td>
              <td><span className={`libera-chip envio-${e.estado}`}>{ESTADO_ENVIO_TEXTO[e.estado]}</span></td>
              <td className="libera-celda-texto">
                <span>{e.paso ?? "—"}</span>
                {e.mensaje && <small>{e.mensaje}</small>}
                {e.cantidadLibera !== null && <small>Libera leyó {e.cantidadLibera} {e.cantidadLibera === 1 ? "factura" : "facturas"}.</small>}
              </td>
              <td className="libera-celda-texto">
                {e.archivos.length === 0 ? "—" : e.archivos.map((a) => (
                  a.url
                    ? <a key={a.ruta} className="modulo-orden-link libera-evidencia" href={a.url} target="_blank" rel="noreferrer">
                        {a.nombre.endsWith(".xlsx") ? <FileSpreadsheet size={14} aria-hidden="true" /> : <Imagen size={14} aria-hidden="true" />} {a.nombre}
                      </a>
                    : <small key={a.ruta}>{a.nombre}</small>
                ))}
              </td>
              <td>{formatDateTime(e.iniciadoEl)}<small>{e.iniciadoPor}</small></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
