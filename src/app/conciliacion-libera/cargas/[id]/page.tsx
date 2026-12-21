import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, CircleAlert, Download, Info, LoaderCircle } from "lucide-react";
import { CerrarCarga } from "@/components/conciliacion-libera/Acciones";
import { SeguirEnvio, SubirALibera } from "@/components/conciliacion-libera/EnvioLibera";
import Envios from "@/components/conciliacion-libera/Envios";
import { modoRobotLibera } from "@/lib/conciliacion-libera/robot-libera";
import { tienePermiso } from "@/lib/auth/acceso";
import { cargarCarga, cargarEnvios } from "@/lib/conciliacion-libera/datos";
import { fechaArchivo } from "@/lib/conciliacion-libera/excel";
import { ENVIO_ACTIVO, ESTADO_CARGA_TEXTO, ESTADO_ENVIO_TEXTO, RUTA, TITULO_MODULO } from "@/lib/conciliacion-libera/types";
import { formatCurrency, formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: `Carga a Libera · ${TITULO_MODULO} | Financiera Firplak` };

export default async function CargaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nueva?: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [resultado, puedePreparar, { nueva }, envios] = await Promise.all([
    cargarCarga(id), tienePermiso("conciliacion-libera.preparar"), searchParams, cargarEnvios({ carga: id }, true),
  ]);
  if (!resultado) notFound();
  const { carga, filas } = resultado;
  const modo = modoRobotLibera();
  const robot = modo !== null;
  const ultimo = envios[0] ?? null;
  const enCurso = Boolean(ultimo && ENVIO_ACTIVO.includes(ultimo.estado));
  const equipo = ultimo?.modo === "pc" ? "el PC del robot" : "este equipo";
  const descarga = `/api/conciliacion-libera/cargas/${carga.id}/excel`;

  return (
    <>
      <Link className="billing-breadcrumb-link libera-volver" href={`${RUTA}/cargas`}><ArrowLeft size={15} aria-hidden="true" /> Cargas</Link>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">CARGA #{carga.id} <span>·</span> {ESTADO_CARGA_TEXTO[carga.estado].toUpperCase()}</span>
          <h1>{carga.archivo}</h1>
          <p>{formatNumber(carga.facturas)} {carga.facturas === 1 ? "factura" : "facturas"} por {formatCurrency(carga.valorTotal)}. Generada por {carga.generadaPor} el {formatDateTime(carga.generadaEl)}.</p>
        </div>
        <div className="billing-heading-actions">
          <a className="billing-secondary-button" href={descarga} download><Download size={16} aria-hidden="true" /> Descargar Excel</a>
          {puedePreparar && carga.estado === "generada" && robot && !enCurso && <SubirALibera id={carga.id} reintento={Boolean(ultimo)} />}
          {puedePreparar && carga.estado === "generada" && !enCurso && <><CerrarCarga id={carga.id} accion="anulada" /><CerrarCarga id={carga.id} accion="confirmada" /></>}
        </div>
      </header>

      <SeguirEnvio activo={enCurso} />
      {enCurso && ultimo && (
        <div className="form-aviso info" role="status" aria-live="polite">
          <LoaderCircle size={18} className="billing-spin" aria-hidden="true" />
          <span><strong>{ESTADO_ENVIO_TEXTO[ultimo.estado]}.</strong> {ultimo.paso}{ultimo.estado === "esperando_ingreso" ? ` El robot ya escribió el usuario y la clave en la ventana de Edge que se abrió en ${equipo}.` : ""}{ultimo.estado === "en_cola" ? " El robot de Libera tiene que estar abierto en tu PC; si no lo toma en 15 minutos, el envío se cancela y puedes reintentar." : ""}</span>
          {ultimo.estado === "en_cola" && <a className="billing-secondary-button" href="/api/conciliacion-libera/robot-kit" download>Descargar el robot para el PC</a>}
        </div>
      )}
      {!enCurso && ultimo && carga.estado === "generada" && (ultimo.estado === "error" || ultimo.estado === "revisar") && (
        <div className="form-aviso error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <span><strong>{ESTADO_ENVIO_TEXTO[ultimo.estado]}.</strong> {ultimo.mensaje ?? ultimo.paso}{ultimo.estado === "revisar" ? " Si Libera la recibió, pulsa «Confirmar carga en Libera»; si no, reintenta." : " Revisa el mensaje y reintenta, o súbelo a mano."}</span>
        </div>
      )}
      {nueva === "1" && carga.estado === "generada" && !ultimo && (
        <div className="form-aviso exito" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>{robot ? "Archivo generado. Pulsa «Subir a Libera» para que el robot lo cargue." : "Archivo generado. Descárgalo, súbelo a Libera y, cuando Libera lo acepte, pulsa «Confirmar carga en Libera»."}</span>
        </div>
      )}
      {carga.estado !== "generada" && (
        <div className="form-aviso info" role="status">
          <Info size={18} aria-hidden="true" />
          <span>{ESTADO_CARGA_TEXTO[carga.estado]} por {carga.cerradaPor} el {carga.cerradaEl ? formatDateTime(carga.cerradaEl) : "—"}{carga.observacion ? `: ${carga.observacion}` : "."}</span>
        </div>
      )}

      {envios.length > 0 && (
        <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-envios">
          <div className="billing-table-heading"><div><h2 id="titulo-envios">Subidas a Libera</h2><p>Cada intento del robot y la copia del archivo en SharePoint (Tesorería › Confirming › Archivos carga facturas).</p></div></div>
          <Envios envios={envios} />
        </section>
      )}

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-filas">
        <div className="billing-table-heading"><div><h2 id="titulo-filas">Contenido del archivo</h2><p>Mismas columnas y formato del archivo de carga de Libera.</p></div></div>
        <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Contenido del archivo de carga, desplazable horizontalmente">
          <table className="billing-data-table modulo-tabla libera-tabla">
            <thead><tr><th scope="col">FACTURA</th><th scope="col">NIT PROVEEDOR</th><th scope="col">PROVEEDOR</th><th scope="col" className="libera-num">VALOR NETO FACTURA</th><th scope="col">FECHA DOCUMENTO</th><th scope="col">FECHA VENCIMIENTO</th><th scope="col">CUFE</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.docEntry}>
                  <td>{f.factura}</td>
                  <td>{f.nit ?? "—"}</td>
                  <td>{f.proveedor}</td>
                  <td className="libera-num">{formatCurrency(f.valorNeto)}</td>
                  <td>{fechaArchivo(f.fechaDocumento)}</td>
                  <td>{fechaArchivo(f.fechaVencimiento)}</td>
                  <td><code className="libera-cufe-completo">{f.cufe}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
