import Link from "next/link";
import { History, ShieldCheck, Users, UsersRound } from "lucide-react";
import EditarPerfil from "@/components/admin/EditarPerfil";
import EditarPersona from "@/components/admin/EditarPersona";
import { MetricCard } from "@/components/MetricCard";
import { ACCION_TEXTO, cargarPermisos } from "@/lib/auth/admin";
import { CATALOGO_PERMISOS } from "@/lib/auth/permisos";
import { getSessionUser } from "@/lib/auth/session";
import { parametro, type ParametrosUrl } from "@/lib/consulta";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: "Permisos | Financiera Firplak" };

const VISTAS = [
  { clave: "personas", etiqueta: "Personas", icon: Users },
  { clave: "perfiles", etiqueta: "Perfiles", icon: UsersRound },
  { clave: "historial", etiqueta: "Historial", icon: History },
] as const;

const etiquetaPermiso = new Map(CATALOGO_PERMISOS.map((p) => [p.permiso, `${p.modulo} · ${p.accion}`]));

export default async function PermisosPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const vista = VISTAS.find((v) => v.clave === parametro(params, "vista"))?.clave ?? "personas";
  const [{ personas, perfiles, historial }, yo] = await Promise.all([cargarPermisos(), getSessionUser()]);
  const nombrePerfil = new Map(perfiles.map((p) => [p.id, p.nombre]));
  const opciones = perfiles.map(({ id, nombre, descripcion }) => ({ id, nombre, descripcion }));
  const pendientes = personas.filter((p) => !p.esAdmin && p.perfiles.length === 0);

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">ADMINISTRACIÓN <span>·</span> PERMISOS</span>
          <h1>Permisos de la plataforma</h1>
          <p>Solo ingresan cuentas @firplak.com. Cada persona ve y hace lo que permiten sus perfiles; los administradores, todo. Cada cambio exige un motivo y queda en el historial.</p>
        </div>
        <div className="billing-heading-actions">
          {vista === "perfiles" ? <EditarPerfil /> : <EditarPersona perfiles={opciones} />}
        </div>
      </header>

      <section className="billing-metrics-grid" aria-label="Resumen de permisos">
        <MetricCard icon={Users} label="Personas" value={formatNumber(personas.length)} detail="Ingresaron o tienen perfil" />
        <MetricCard icon={ShieldCheck} label="Administradores" value={formatNumber(personas.filter((p) => p.esAdmin).length)} detail="Ven y administran todo" />
        <MetricCard icon={UsersRound} label="Perfiles" value={formatNumber(perfiles.length)} detail="Grupos de permisos" />
        <MetricCard icon={Users} label="Sin acceso" value={formatNumber(pendientes.length)} detail="Ingresaron pero no tienen perfil" />
      </section>

      <nav className="admin-pestanas" aria-label="Vistas de permisos">
        {VISTAS.map(({ clave, etiqueta, icon: Icon }) => (
          <Link key={clave} href={`/admin/permisos?vista=${clave}`} className={`datos-chip ${vista === clave ? "activo" : ""}`} aria-current={vista === clave ? "page" : undefined}>
            <Icon size={15} aria-hidden="true" /> {etiqueta}
          </Link>
        ))}
      </nav>

      {vista === "personas" && (
        <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-personas">
          <div className="billing-table-heading"><div><h2 id="titulo-personas">Personas</h2><p>Las que no tienen perfil solo ven el inicio con el aviso de pedir acceso.</p></div></div>
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Personas, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla">
              <thead><tr><th scope="col">Persona</th><th scope="col">Perfiles</th><th scope="col">Último ingreso</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {personas.map((p) => (
                  <tr key={p.email}>
                    <td><strong>{p.nombre ?? p.email}</strong><small>{p.email}</small></td>
                    <td>
                      <span className="admin-chips">
                        {p.esAdmin && <span className="form-chip editando">Administrador</span>}
                        {p.perfiles.map((id) => <span key={id} className="form-chip">{nombrePerfil.get(id) ?? id}</span>)}
                        {!p.esAdmin && p.perfiles.length === 0 && <span className="form-chip error">Sin acceso</span>}
                      </span>
                    </td>
                    <td>{p.ultimoIngreso ? formatDateTime(p.ultimoIngreso) : <span className="modulo-sin-marca">No ha ingresado</span>}</td>
                    <td><EditarPersona email={p.email} nombre={p.nombre} perfiles={opciones} asignados={p.perfiles} esAdmin={p.esAdmin} esUnoMismo={p.email === yo?.email} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {vista === "perfiles" && (
        <section className="admin-perfiles" aria-label="Perfiles">
          {perfiles.map((p) => (
            <article key={p.id} className="billing-panel admin-perfil">
              <header>
                <div><h2>{p.nombre}</h2>{p.descripcion && <p>{p.descripcion}</p>}</div>
                <EditarPerfil perfil={{ id: p.id, nombre: p.nombre, descripcion: p.descripcion, permisos: p.permisos, personas: p.personas.length }} />
              </header>
              <h3>Permisos</h3>
              {p.permisos.length ? <ul>{p.permisos.map((x) => <li key={x}>{etiquetaPermiso.get(x) ?? x}</li>)}</ul> : <p className="modulo-sin-marca">Sin permisos</p>}
              <h3>{formatNumber(p.personas.length)} {p.personas.length === 1 ? "persona" : "personas"}</h3>
              {p.personas.length ? <ul>{p.personas.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="modulo-sin-marca">Nadie tiene este perfil</p>}
            </article>
          ))}
        </section>
      )}

      {vista === "historial" && (
        <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-historial">
          <div className="billing-table-heading"><div><h2 id="titulo-historial">Historial de cambios</h2><p>Últimos {formatNumber(historial.length)} cambios. «sql» indica un cambio hecho directamente en la base.</p></div></div>
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Historial de permisos, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla">
              <thead><tr><th scope="col">Fecha</th><th scope="col">Cambio</th><th scope="col">Motivo</th><th scope="col">Hecho por</th></tr></thead>
              <tbody>
                {historial.map((h) => (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.fecha)}</td>
                    <td className="vab-celda-texto">
                      <strong>{ACCION_TEXTO[h.accion] ?? h.accion}{h.perfilNombre ? ` ${h.perfilNombre}` : ""}</strong>
                      {h.email && <small>{h.email}</small>}
                      {h.permiso && <small>{etiquetaPermiso.get(h.permiso) ?? h.permiso}</small>}
                      {h.detalle && <small>{h.detalle}</small>}
                      {h.afectados?.length ? <small>Afectó a {h.afectados.length} {h.afectados.length === 1 ? "persona" : "personas"}</small> : null}
                    </td>
                    <td className="vab-celda-texto">{h.motivo ?? <span className="modulo-sin-marca">—</span>}</td>
                    <td>{h.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
