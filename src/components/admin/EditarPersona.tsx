"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, CircleAlert, LoaderCircle, Save, UserCog, UserPlus } from "lucide-react";
import Campo from "@/components/formulario/Campo";
import Dialogo from "@/components/formulario/Dialogo";
import { guardarPersona, type EstadoPermisos } from "@/app/admin/permisos/acciones";

const INICIAL: EstadoPermisos = { estado: "inicial", mensaje: "" };

export type OpcionPerfil = { id: number; nombre: string; descripcion: string | null };

// Asignar perfiles y el rol de administrador a una persona. Sin `email` agrega a alguien que aún no ha ingresado.
export default function EditarPersona({ email, nombre, perfiles, asignados = [], esAdmin = false, esUnoMismo = false }: {
  email?: string;
  nombre?: string | null;
  perfiles: OpcionPerfil[];
  asignados?: number[];
  esAdmin?: boolean;
  esUnoMismo?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [resultado, guardar, guardando] = useActionState(async (previo: EstadoPermisos, datos: FormData) => {
    const r = await guardarPersona(previo, datos);
    if (r.estado === "ok") { setAbierto(false); setMotivo(""); }
    return r;
  }, INICIAL);
  const nueva = !email;

  return (
    <>
      <button type="button" className={nueva ? "billing-primary-button" : "billing-secondary-button"} onClick={() => setAbierto(true)}>
        {nueva ? <UserPlus size={16} aria-hidden="true" /> : <UserCog size={16} aria-hidden="true" />}
        {nueva ? "Agregar persona" : "Editar"}
        {!nueva && <span className="sr-only"> permisos de {nombre ?? email}</span>}
      </button>
      {resultado.estado !== "inicial" && !abierto && (
        <span className={`admin-resultado ${resultado.estado}`} role="status">
          {resultado.estado === "ok" ? <CheckCircle2 size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />} {resultado.mensaje}
        </span>
      )}
      <Dialogo
        abierto={abierto}
        onCerrar={() => { if (!guardando) setAbierto(false); }}
        titulo={nueva ? "Agregar persona" : `Permisos de ${nombre ?? email}`}
        descripcion={<p>{nueva ? "Asígnale perfiles antes de su primer ingreso. Solo correos @firplak.com." : email}</p>}
      >
        <form action={guardar} className="dialogo-formulario admin-formulario">
          {nueva ? (
            <Campo id="admin-email" etiqueta="Correo" obligatorio>
              {(props) => <input {...props} name="email" type="email" required placeholder="nombre.apellido@firplak.com" autoComplete="off" />}
            </Campo>
          ) : <input type="hidden" name="email" value={email} />}

          <fieldset className="admin-opciones">
            <legend>Perfiles</legend>
            {perfiles.map((p) => (
              <label key={p.id} className="form-casilla">
                <input type="checkbox" name="perfiles" value={p.id} defaultChecked={asignados.includes(p.id)} />
                <span><strong>{p.nombre}</strong>{p.descripcion ? <small>{p.descripcion}</small> : null}</span>
              </label>
            ))}
          </fieldset>

          <label className="form-casilla">
            <input type="checkbox" name="admin" defaultChecked={esAdmin} disabled={esUnoMismo} />
            <span><strong>Administrador</strong><small>{esUnoMismo ? "No puedes quitarte a ti mismo este rol." : "Ve todos los módulos y administra los permisos."}</small></span>
          </label>
          {esUnoMismo && esAdmin && <input type="hidden" name="admin" value="on" />}

          <Campo id="admin-motivo-persona" etiqueta="Motivo del cambio" obligatorio ayuda="Queda en el historial. Por ejemplo: «Ingresa como auxiliar de Compras, solicitado por el jefe del área»." >
            {(props) => <textarea {...props} name="motivo" rows={2} required minLength={5} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />}
          </Campo>

          {resultado.estado === "error" && <div className="form-aviso error" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{resultado.mensaje}</span></div>}

          <div className="dialogo-acciones">
            <button type="button" className="billing-secondary-button" onClick={() => setAbierto(false)} disabled={guardando}>Cancelar</button>
            <button type="submit" className="billing-primary-button" disabled={guardando || motivo.trim().length < 5}>
              {guardando ? <LoaderCircle size={16} className="billing-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </Dialogo>
    </>
  );
}
