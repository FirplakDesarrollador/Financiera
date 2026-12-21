"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { CircleAlert, FileSpreadsheet, LoaderCircle } from "lucide-react";
import Dialogo from "@/components/formulario/Dialogo";
import { DescartarFactura, RegistrarCufe } from "@/components/conciliacion-libera/Acciones";
import { generarCarga, type EstadoAccion } from "@/app/conciliacion-libera/acciones";
import { cufeCorto } from "@/lib/conciliacion-libera/cufe";
import { ESTADO_TEXTO, ORIGEN_CUFE_TEXTO, RUTA, type FilaConciliacion } from "@/lib/conciliacion-libera/types";
import { formatCurrency, formatDateLong, formatNumber } from "@/lib/format";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

// Lista de facturas de SAP de los proveedores de Libera, con selección para generar el archivo de carga.
// Solo se pueden elegir las «listas» (CUFE válido); el servidor lo vuelve a comprobar al generar.
export default function TablaPendientes({ filas, desde, puedePreparar }: { filas: FilaConciliacion[]; desde: string; puedePreparar: boolean }) {
  const listas = useMemo(() => filas.filter((f) => f.estado === "lista"), [filas]);
  const [elegidas, setElegidas] = useState<Set<number>>(() => new Set(listas.map((f) => f.docEntry)));
  const [abierto, setAbierto] = useState(false);
  const [resultado, enviar, enviando] = useActionState(generarCarga, INICIAL);

  const seleccion = listas.filter((f) => elegidas.has(f.docEntry));
  const total = seleccion.reduce((s, f) => s + f.valorNeto, 0);
  const todas = listas.length > 0 && seleccion.length === listas.length;
  const alternar = (doc: number) => setElegidas((prev) => { const s = new Set(prev); if (s.has(doc)) s.delete(doc); else s.add(doc); return s; });

  return (
    <>
      {puedePreparar && listas.length > 0 && (
        <div className="libera-barra-seleccion" role="region" aria-label="Facturas seleccionadas para la carga">
          <span><strong>{formatNumber(seleccion.length)}</strong> de {formatNumber(listas.length)} listas seleccionadas · <strong>{formatCurrency(total)}</strong></span>
          <button type="button" className="billing-primary-button" disabled={!seleccion.length || enviando} onClick={() => setAbierto(true)}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Generar archivo de carga
          </button>
        </div>
      )}
      {resultado.estado === "error" && <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{resultado.mensaje}</span></div>}

      <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Facturas de proveedores, desplazable horizontalmente">
        <table className="billing-data-table modulo-tabla libera-tabla">
          <thead>
            <tr>
              {puedePreparar && (
                <th scope="col" className="libera-col-check">
                  <input type="checkbox" aria-label="Seleccionar todas las facturas listas" checked={todas} disabled={!listas.length}
                    onChange={() => setElegidas(todas ? new Set() : new Set(listas.map((f) => f.docEntry)))} />
                </th>
              )}
              <th scope="col">Factura / proveedor</th>
              <th scope="col">Fechas</th>
              <th scope="col" className="libera-num">Valor neto</th>
              <th scope="col">CUFE</th>
              <th scope="col">Estado</th>
              {puedePreparar && <th scope="col"><span className="sr-only">Acciones</span></th>}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.docEntry} className={elegidas.has(f.docEntry) && f.estado === "lista" ? "libera-fila-elegida" : undefined}>
                {puedePreparar && (
                  <td className="libera-col-check">
                    {f.estado === "lista" && <input type="checkbox" checked={elegidas.has(f.docEntry)} onChange={() => alternar(f.docEntry)} aria-label={`Incluir la factura ${f.factura} en la carga`} />}
                  </td>
                )}
                <td className="libera-celda-texto">
                  <strong>{f.factura || <span className="modulo-sin-marca">Sin número de factura en SAP</span>}</strong>
                  <small>{f.proveedor.nombreSap}{f.proveedor.nombreLibera && f.proveedor.nombreLibera !== f.proveedor.nombreSap ? ` · en Libera: ${f.proveedor.nombreLibera}` : ""}</small>
                  <small>SAP {f.docNum} · NIT {f.nit ?? "—"}{f.abiertaEnSap ? "" : " · pagada en SAP"}</small>
                </td>
                <td className="libera-celda-texto">
                  <span>{formatDateLong(f.fechaDocumento)}</span>
                  <small>Vence {f.fechaVencimiento ? formatDateLong(f.fechaVencimiento) : "—"}</small>
                </td>
                <td className="libera-num">{formatCurrency(f.valorNeto)}</td>
                <td className="libera-celda-texto">
                  {f.cufe ? <code className="libera-cufe-corto" title={f.cufe}>{cufeCorto(f.cufe)}</code> : <span className="modulo-sin-marca">Sin CUFE</span>}
                  {f.cufe && <small>{f.cufe.length}/96 · {f.cufeOrigen ? ORIGEN_CUFE_TEXTO[f.cufeOrigen] : ""}</small>}
                </td>
                <td className="libera-celda-texto">
                  <span className={`libera-chip ${f.estado}`}>{ESTADO_TEXTO[f.estado]}</span>
                  {f.cargaId && <small><Link className="modulo-orden-link" href={`${RUTA}/cargas/${f.cargaId}`}>Carga #{f.cargaId}</Link></small>}
                  {f.motivo && <small>{f.motivo}</small>}
                  {f.historial && <small title={`Modificado en SharePoint el ${f.historial.fecha}`}>{f.historial.archivo}</small>}
                </td>
                {puedePreparar && (
                  <td>
                    <div className="libera-acciones-fila">
                      {(f.estado === "sin-cufe" || f.estado === "cufe-invalido" || f.estado === "cufe-duplicado" || f.estado === "lista") && (
                        <RegistrarCufe docEntry={f.docEntry} factura={f.factura || String(f.docNum)} proveedor={f.proveedor.nombreSap} cufeActual={f.cufeOrigen === "sap" ? null : f.cufe} origenSugerido={f.proveedor.origenCufe} />
                      )}
                      {(f.estado !== "en-carga" && f.estado !== "confirmada" && f.estado !== "en-libera") && (
                        <DescartarFactura docEntry={f.docEntry} factura={f.factura || String(f.docNum)} descartada={f.estado === "descartada"} />
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo="¿Generar el archivo de carga?"
        descripcion={<p>Se genera el Excel con <strong>{formatNumber(seleccion.length)} {seleccion.length === 1 ? "factura" : "facturas"}</strong> por <strong>{formatCurrency(total)}</strong>, con la misma estructura del archivo que hoy se sube a Libera. Las facturas quedan «en archivo de carga» hasta que confirmes que Libera lo aceptó.</p>}
      >
        <form action={enviar} className="dialogo-formulario">
          <input type="hidden" name="desde" value={desde} />
          {seleccion.map((f) => <input key={f.docEntry} type="hidden" name="doc" value={f.docEntry} />)}
          {resultado.estado === "error" && <p className="form-error" role="alert"><CircleAlert size={15} aria-hidden="true" /> {resultado.mensaje}</p>}
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando} autoFocus>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando}>
              {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
              {enviando ? "Verificando en SAP…" : "Sí, generar archivo"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
