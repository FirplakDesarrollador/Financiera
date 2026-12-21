"use client";

import { useActionState, useState } from "react";
import { Ban, CheckCircle2, CircleAlert, FileKey2, LoaderCircle, RotateCcw, Save, Search, XCircle } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import {
  cerrarCarga,
  completarCodigoSap,
  descartarFactura,
  guardarCufe,
  reactivarFactura,
  type EstadoAccion,
} from "@/app/conciliacion-libera/acciones";
import { LARGO_CUFE, normalizarCufe, validarCufe } from "@/lib/conciliacion-libera/cufe";
import { ORIGEN_CUFE_TEXTO, ORIGENES_CUFE, type OrigenCufe } from "@/lib/conciliacion-libera/types";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

/** useActionState que cierra el diálogo cuando la acción sale bien. */
function useAccion(accion: (p: EstadoAccion, d: FormData) => Promise<EstadoAccion>) {
  const [abierto, setAbierto] = useState(false);
  const [resultado, enviar, enviando] = useActionState(async (previo: EstadoAccion, datos: FormData) => {
    const r = await accion(previo, datos);
    if (r.estado === "ok") setAbierto(false);
    return r;
  }, INICIAL);
  return { abierto, setAbierto, resultado, enviar, enviando };
}

function ErrorAccion({ resultado }: { resultado: EstadoAccion }) {
  return resultado.estado === "error" ? <p className="form-error" role="alert"><CircleAlert size={15} aria-hidden="true" /> {resultado.mensaje}</p> : null;
}

function Botones({ onCancelar, enviando, texto, textoEnviando, icono, peligro }: {
  onCancelar: () => void; enviando: boolean; texto: string; textoEnviando: string; icono: React.ReactNode; peligro?: boolean;
}) {
  return (
    <div className="dialogo-acciones">
      <button type="button" className="billing-secondary-button" onClick={onCancelar} disabled={enviando}>Cancelar</button>
      <button type="submit" className={peligro ? "boton-peligro" : "billing-primary-button"} disabled={enviando}>
        {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : icono}
        {enviando ? textoEnviando : texto}
      </button>
    </div>
  );
}

/** Registrar o corregir el CUFE de una factura, con contador de caracteres (hoy se revisa a mano que sean 96). */
export function RegistrarCufe({ docEntry, factura, proveedor, cufeActual, origenSugerido }: {
  docEntry: number; factura: string; proveedor: string; cufeActual: string | null; origenSugerido: OrigenCufe;
}) {
  const { abierto, setAbierto, resultado, enviar, enviando } = useAccion(guardarCufe);
  const [texto, setTexto] = useState(cufeActual ?? "");
  const v = validarCufe(texto);
  const largo = normalizarCufe(texto).length;

  return (
    <>
      <button type="button" className="billing-secondary-button small" onClick={() => setAbierto(true)} aria-label={`${cufeActual ? "Corregir" : "Registrar"} CUFE de la factura ${factura}`}>
        <FileKey2 size={15} aria-hidden="true" /> {cufeActual ? "Corregir CUFE" : "Registrar CUFE"}
      </button>
      {resultado.estado === "ok" && <span className="libera-guardado" role="status">{resultado.mensaje}</span>}
      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo={`CUFE de la factura ${factura}`}
        descripcion={<p>{proveedor}. Copia el CUFE de la factura electrónica (XML o PDF). Se quitan espacios y saltos de línea; debe quedar con {LARGO_CUFE} caracteres.</p>}
      >
        <form action={enviar} className="dialogo-formulario">
          <input type="hidden" name="docEntry" value={docEntry} />
          <Campo id={`cufe-${docEntry}`} etiqueta="CUFE" obligatorio error={texto && !v.valido ? v.error ?? undefined : undefined}
            ayuda={<span className={`libera-contador ${v.valido ? "ok" : largo > 0 ? "mal" : ""}`} aria-live="polite">{largo}/{LARGO_CUFE} caracteres{v.valido ? " · formato válido" : ""}</span>}>
            {(p) => <textarea {...p} name="cufe" rows={3} className="libera-cufe" value={texto} onChange={(e) => setTexto(e.target.value)} spellCheck={false} autoComplete="off" />}
          </Campo>
          <Campo id={`origen-${docEntry}`} etiqueta="¿De dónde lo sacaste?">
            {(p) => <select {...p} name="origen" defaultValue={origenSugerido === "sap" || origenSugerido === "facture" ? "manual" : origenSugerido}>{ORIGENES_CUFE.filter((o) => o !== "sap" && o !== "facture").map((o) => <option key={o} value={o}>{ORIGEN_CUFE_TEXTO[o]}</option>)}</select>}
          </Campo>
          <ErrorAccion resultado={resultado} />
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando || !v.valido}>
              {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {enviando ? "Guardando…" : "Guardar CUFE"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}

/** «No se carga en Libera» (con motivo) o volver a pendientes. */
export function DescartarFactura({ docEntry, factura, descartada }: { docEntry: number; factura: string; descartada: boolean }) {
  const { abierto, setAbierto, resultado, enviar, enviando } = useAccion(descartada ? reactivarFactura : descartarFactura);
  return (
    <>
      <button type="button" className="billing-secondary-button small" onClick={() => setAbierto(true)} aria-label={`${descartada ? "Volver a pendientes" : "No cargar"} la factura ${factura}`}>
        {descartada ? <RotateCcw size={15} aria-hidden="true" /> : <Ban size={15} aria-hidden="true" />} {descartada ? "Volver a pendientes" : "No cargar"}
      </button>
      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo={descartada ? `¿Volver a pendientes la factura ${factura}?` : `¿No cargar la factura ${factura}?`}
        descripcion={<p>{descartada ? "La factura vuelve a la lista de pendientes." : "Deja de aparecer como pendiente. El motivo queda en el historial y se puede deshacer."}</p>}
      >
        <form action={enviar} className="dialogo-formulario">
          <input type="hidden" name="docEntry" value={docEntry} />
          {!descartada && (
            <Campo id={`motivo-${docEntry}`} etiqueta="Motivo" obligatorio ayuda="Por ejemplo: el proveedor la anuló con nota crédito.">
              {(p) => <textarea {...p} name="motivo" rows={3} minLength={5} maxLength={500} required />}
            </Campo>
          )}
          <ErrorAccion resultado={resultado} />
          <Botones onCancelar={() => setAbierto(false)} enviando={enviando} texto={descartada ? "Volver a pendientes" : "No cargar"} textoEnviando="Guardando…" icono={descartada ? <RotateCcw size={16} aria-hidden="true" /> : <Ban size={16} aria-hidden="true" />} />
        </form>
      </Dialogo>
    </>
  );
}

/** Confirmar que el archivo se subió a Libera, o anular la carga. */
export function CerrarCarga({ id, accion }: { id: number; accion: "confirmada" | "anulada" }) {
  const { abierto, setAbierto, resultado, enviar, enviando } = useAccion(cerrarCarga);
  const confirmar = accion === "confirmada";
  return (
    <>
      <button type="button" className={confirmar ? "billing-primary-button" : "boton-peligro-secundario"} onClick={() => setAbierto(true)}>
        {confirmar ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />} {confirmar ? "Confirmar carga en Libera" : "Anular carga"}
      </button>
      {resultado.estado === "ok" && <span className="libera-guardado" role="status">{resultado.mensaje}</span>}
      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo={confirmar ? "¿Ya subiste el archivo a Libera?" : "¿Anular esta carga?"}
        descripcion={<p>{confirmar ? "Confírmalo solo después de que Libera aceptó el archivo. Sus facturas dejarán de aparecer como pendientes." : "Úsalo si el archivo no se subió o Libera lo rechazó. Sus facturas vuelven a pendientes para incluirlas en otra carga."}</p>}
        tono={confirmar ? "normal" : "peligro"}
      >
        <form action={enviar} className="dialogo-formulario">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="estado" value={accion} />
          <Campo id={`obs-${id}-${accion}`} etiqueta={confirmar ? "Observación" : "Motivo"} obligatorio={!confirmar}>
            {(p) => <textarea {...p} name="observacion" rows={3} maxLength={500} minLength={confirmar ? undefined : 5} required={!confirmar} />}
          </Campo>
          <ErrorAccion resultado={resultado} />
          <Botones onCancelar={() => setAbierto(false)} enviando={enviando} texto={confirmar ? "Sí, se cargó en Libera" : "Anular carga"} textoEnviando="Guardando…" icono={confirmar ? <CheckCircle2 size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />} peligro={!confirmar} />
        </form>
      </Dialogo>
    </>
  );
}

/** Busca el código SAP del proveedor por NIT. */
export function CompletarCodigoSap({ id }: { id: number }) {
  const [resultado, enviar, enviando] = useActionState(completarCodigoSap, INICIAL);
  return (
    <form action={enviar} className="libera-form-linea">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="billing-secondary-button small" disabled={enviando}>
        {enviando ? <LoaderCircle size={15} className="billing-spin" aria-hidden="true" /> : <Search size={15} aria-hidden="true" />} Buscar en SAP
      </button>
      {resultado.estado !== "inicial" && <small className={resultado.estado === "ok" ? "libera-guardado" : "form-error"} role="status">{resultado.mensaje}</small>}
    </form>
  );
}
