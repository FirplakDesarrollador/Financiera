"use client";

import { useActionState, useState } from "react";
import { CircleAlert, LoaderCircle, Pencil, Plus, Save } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { guardarProveedor, type EstadoAccion } from "@/app/conciliacion-libera/acciones";
import { ORIGEN_CUFE_TEXTO, ORIGENES_CUFE, type Proveedor } from "@/lib/conciliacion-libera/types";

const INICIAL: EstadoAccion = { estado: "inicial", mensaje: "" };

// Crear o editar un proveedor de la lista que se revisa contra Libera. Cada cambio queda en el historial (trigger).
export default function EditarProveedor({ proveedor }: { proveedor?: Proveedor }) {
  const [abierto, setAbierto] = useState(false);
  const [resultado, enviar, enviando] = useActionState(async (previo: EstadoAccion, datos: FormData) => {
    const r = await guardarProveedor(previo, datos);
    if (r.estado === "ok") setAbierto(false);
    return r;
  }, INICIAL);
  const id = proveedor?.id ?? "nuevo";

  return (
    <>
      {proveedor ? (
        <button type="button" className="billing-secondary-button small" onClick={() => setAbierto(true)} aria-label={`Editar ${proveedor.nombreSap}`}>
          <Pencil size={15} aria-hidden="true" /> Editar
        </button>
      ) : (
        <button type="button" className="billing-primary-button" onClick={() => setAbierto(true)}><Plus size={16} aria-hidden="true" /> Agregar proveedor</button>
      )}
      {resultado.estado === "ok" && <span className="libera-guardado" role="status">{resultado.mensaje}</span>}

      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!enviando) setAbierto(false); }}
        titulo={proveedor ? `Editar ${proveedor.nombreSap}` : "Agregar proveedor"}
        descripcion={<p>Se buscan sus facturas en SAP por código SAP; si no lo tiene, por NIT. El cambio queda en el historial.</p>}
      >
        <form action={enviar} className="dialogo-formulario">
          {proveedor && <input type="hidden" name="id" value={proveedor.id} />}
          <Campo id={`nombre-${id}`} etiqueta="Nombre en SAP" obligatorio>
            {(p) => <input {...p} name="nombreSap" defaultValue={proveedor?.nombreSap ?? ""} required minLength={2} maxLength={200} />}
          </Campo>
          <div className="libera-form-2">
            <Campo id={`nit-${id}`} etiqueta="NIT" ayuda="Sin dígito de verificación.">
              {(p) => <input {...p} name="nit" inputMode="numeric" defaultValue={proveedor?.nit ?? ""} maxLength={20} />}
            </Campo>
            <Campo id={`codigo-${id}`} etiqueta="Código SAP" ayuda="Si lo dejas vacío, usa «Buscar en SAP».">
              {(p) => <input {...p} name="codigoSap" defaultValue={proveedor?.codigoSap ?? ""} maxLength={30} autoComplete="off" />}
            </Campo>
          </div>
          <Campo id={`libera-${id}`} etiqueta="Nombre en Libera" ayuda="Como aparece en Libera, para buscarlo allá.">
            {(p) => <input {...p} name="nombreLibera" defaultValue={proveedor?.nombreLibera ?? ""} maxLength={200} />}
          </Campo>
          <div className="libera-form-2">
            <Campo id={`modelo-${id}`} etiqueta="Modelo">
              {(p) => <select {...p} name="modelo" defaultValue={proveedor?.modelo ?? ""}><option value="">Sin definir</option><option value="1">1</option><option value="2">2</option></select>}
            </Campo>
            <Campo id={`dias-${id}`} etiqueta="Días" ayuda="Solo modelo 1.">
              {(p) => <input {...p} name="dias" type="number" min={0} max={365} defaultValue={proveedor?.dias ?? ""} />}
            </Campo>
          </div>
          <Campo id={`origen-${id}`} etiqueta="¿De dónde sale el CUFE?">
            {(p) => <select {...p} name="origenCufe" defaultValue={proveedor?.origenCufe ?? "manual"}>{ORIGENES_CUFE.map((o) => <option key={o} value={o}>{ORIGEN_CUFE_TEXTO[o]}</option>)}</select>}
          </Campo>
          <Campo id={`obs-${id}`} etiqueta="Observaciones">
            {(p) => <textarea {...p} name="observaciones" rows={2} maxLength={500} defaultValue={proveedor?.observaciones ?? ""} />}
          </Campo>
          <label className="form-casilla">
            <input type="checkbox" name="activo" defaultChecked={proveedor?.activo ?? true} />
            <span><strong>Activo</strong><small>Si lo desactivas, sus facturas dejan de revisarse.</small></span>
          </label>
          {resultado.estado === "error" && <p className="form-error" role="alert"><CircleAlert size={15} aria-hidden="true" /> {resultado.mensaje}</p>}
          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={enviando}>
              {enviando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {enviando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
