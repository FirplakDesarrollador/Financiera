"use client";

import { useActionState, useState } from "react";
import { CircleAlert, LoaderCircle, Pencil, Plus, Save, Trash2 } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { eliminarPerfil, guardarPerfil, type EstadoPermisos } from "@/app/admin/permisos/acciones";
import { CATALOGO_PERMISOS } from "@/lib/auth/permisos";

const INICIAL: EstadoPermisos = { estado: "inicial", mensaje: "" };

const porModulo = CATALOGO_PERMISOS.reduce<Record<string, typeof CATALOGO_PERMISOS>>((acc, p) => {
  (acc[p.modulo] ??= []).push(p);
  return acc;
}, {});

// Crear o editar un perfil (nombre, descripción y permisos). Eliminar solo si no tiene personas.
export default function EditarPerfil({ perfil }: { perfil?: { id: number; nombre: string; descripcion: string | null; permisos: string[]; personas: number } }) {
  const [abierto, setAbierto] = useState(false);
  const [eliminar, setEliminar] = useState(false);
  const [motivo, setMotivo] = useState("");
  const cerrar = () => { setAbierto(false); setEliminar(false); setMotivo(""); };
  const [resultado, guardar, guardando] = useActionState(async (previo: EstadoPermisos, datos: FormData) => {
    const r = await guardarPerfil(previo, datos);
    if (r.estado === "ok") cerrar();
    return r;
  }, INICIAL);
  const [resultadoEliminar, borrar, borrando] = useActionState(async (previo: EstadoPermisos, datos: FormData) => {
    const r = await eliminarPerfil(previo, datos);
    if (r.estado === "ok") cerrar();
    return r;
  }, INICIAL);
  const ocupado = guardando || borrando;
  const error = [resultado, resultadoEliminar].find((r) => r.estado === "error");

  return (
    <>
      <button type="button" className={perfil ? "billing-secondary-button" : "billing-primary-button"} onClick={() => setAbierto(true)}>
        {perfil ? <Pencil size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
        {perfil ? "Editar" : "Nuevo perfil"}
        {perfil && <span className="sr-only"> perfil {perfil.nombre}</span>}
      </button>
      <Dialogo abierto={abierto} onCerrar={() => { if (!ocupado) cerrar(); }} titulo={perfil ? `Perfil ${perfil.nombre}` : "Nuevo perfil"}
        descripcion={perfil ? <p>{perfil.personas} {perfil.personas === 1 ? "persona tiene" : "personas tienen"} este perfil: los cambios las afectan a todas.</p> : undefined}>
        <form action={eliminar ? borrar : guardar} className="dialogo-formulario admin-formulario">
          {perfil && <input type="hidden" name="id" value={perfil.id} />}
          {!eliminar && (
            <>
              <Campo id="perfil-nombre" etiqueta="Nombre" obligatorio>
                {(props) => <input {...props} name="nombre" required minLength={2} maxLength={80} defaultValue={perfil?.nombre ?? ""} placeholder="Por ejemplo: Compras" />}
              </Campo>
              <Campo id="perfil-descripcion" etiqueta="Descripción">
                {(props) => <input {...props} name="descripcion" maxLength={300} defaultValue={perfil?.descripcion ?? ""} placeholder="Qué hace quien tiene este perfil" />}
              </Campo>
              {Object.entries(porModulo).map(([modulo, permisos]) => (
                <fieldset key={modulo} className="admin-opciones">
                  <legend>{modulo}</legend>
                  {permisos.map((p) => (
                    <label key={p.permiso} className="form-casilla">
                      <input type="checkbox" name="permisos" value={p.permiso} defaultChecked={perfil?.permisos.includes(p.permiso)} />
                      <span><strong>{p.accion}</strong><small>{p.descripcion}</small></span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </>
          )}
          {eliminar && <p className="form-ayuda">El perfil se elimina; el historial de sus cambios se conserva.</p>}

          <Campo id="perfil-motivo" etiqueta="Motivo del cambio" obligatorio ayuda="Queda en el historial.">
            {(props) => <textarea {...props} name="motivo" rows={2} required minLength={5} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
          </Campo>

          {error && <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{error.mensaje}</span></div>}

          <div className="dialogo-acciones">
            {perfil && !eliminar && (
              <button type="button" className="boton-peligro-secundario" onClick={() => setEliminar(true)} disabled={ocupado || perfil.personas > 0}
                title={perfil.personas > 0 ? "Quita el perfil a las personas antes de eliminarlo" : undefined}>
                <Trash2 size={16} aria-hidden="true" /> Eliminar perfil
              </button>
            )}
            <button type="button" className="billing-secondary-button" onClick={() => (eliminar ? setEliminar(false) : cerrar())} disabled={ocupado}>Cancelar</button>
            <button type="submit" className={eliminar ? "boton-peligro" : "billing-primary-button"} disabled={ocupado || motivo.trim().length < 5}>
              {ocupado ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : eliminar ? <Trash2 size={16} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {ocupado ? "Guardando…" : eliminar ? "Sí, eliminar" : "Guardar"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
