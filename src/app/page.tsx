import Image from "next/image";
import Link from "next/link";
import { FileSpreadsheet, Landmark, LayoutGrid, Lock, LogOut, Route, ShieldCheck } from "lucide-react";
import BrandPeak from "@/components/BrandPeak";
import { logout } from "@/app/actions";
import { obtenerAcceso } from "@/lib/auth/acceso";
import { puedeVerModulo } from "@/lib/auth/permisos";
import { getSessionUser } from "@/lib/auth/session";
import { estadoLabel, modulos } from "@/lib/modulos";

const pasos = [
  { titulo: "Entender el proceso", detalle: "Se observa cómo lo hace hoy el área, paso a paso, con sus archivos y sistemas." },
  { titulo: "Validar las reglas", detalle: "Financiera confirma qué datos se usan, de dónde salen y cómo se validan." },
  { titulo: "Conectar las fuentes", detalle: "La plataforma lee SAP y demás fuentes en modo consulta, sin modificarlas." },
  { titulo: "Construir el módulo", detalle: "Lo que antes se revisaba a mano aparece listo para revisar y aprobar." },
  { titulo: "Comparar resultados", detalle: "El resultado de la plataforma se compara con el que hace hoy el área." },
  { titulo: "Retirar lo manual", detalle: "El equipo trabaja en la plataforma; el archivo manual queda de respaldo." },
];

function initialsFrom(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : (words[0] ?? "").slice(0, 2)).toUpperCase() || "FP";
}

export default async function PortalPage() {
  const [user, acceso] = await Promise.all([getSessionUser(), obtenerAcceso()]);
  const visibles = modulos.filter((m) => puedeVerModulo(acceso, m.slug));
  const name = user?.name ?? "Usuario Firplak";

  return (
    <div className="portal-shell">
      <header className="portal-header">
        <div className="portal-brand">
          <div className="portal-brand-lockup"><Image className="brand-logo" src="/brand/firplak-wordmark-positivo.png" alt="Firplak" width={536} height={82} priority /></div>
          <span className="portal-brand-subtitle">Financiera</span>
        </div>
        <div className="portal-welcome"><span>Hola,</span><strong>{name}</strong><small>{user?.email}</small></div>
        <span className="portal-avatar" aria-hidden="true">{initialsFrom(name)}</span>
        {acceso.esAdmin && <Link className="portal-logout" href="/admin/permisos"><ShieldCheck size={15} /> Permisos</Link>}
        <form action={logout}><button className="portal-logout" type="submit"><LogOut size={15} /> Cerrar sesión</button></form>
      </header>

      <main className="portal-content">
        <section className="portal-intro">
          <BrandPeak className="brand-peak portal-peak" />
          <div>
            <span className="portal-eyebrow"><Landmark size={14} /> FINANCIERA FIRPLAK</span>
            <h1>Menos revisión manual, más control.</h1>
            <p>Los procesos repetitivos del área, automatizados con la información de SAP y con trazabilidad de cada paso.</p>
          </div>
        </section>

        <section>
          <div className="portal-section-heading">
            <span className="portal-section-kicker"><LayoutGrid size={14} /> MÓDULOS</span>
            <h2>Información disponible</h2>
          </div>
          {visibles.length === 0 ? (
            <div className="portal-empty">
              <BrandPeak className="brand-peak" />
              {modulos.length === 0 ? <FileSpreadsheet size={28} aria-hidden="true" /> : <Lock size={28} aria-hidden="true" />}
              <h3>{modulos.length === 0 ? "Aún no hay módulos publicados" : "Todavía no tienes módulos asignados"}</h3>
              <p>{modulos.length === 0 ? "El primer módulo aparecerá aquí cuando se publique el primer proceso de Financiera." : "Pídele al administrador de la plataforma que te asigne el perfil de tu cargo. Tu ingreso ya quedó registrado."}</p>
            </div>
          ) : (
            <div className="access-grid">
              {visibles.map(({ slug, titulo, descripcion, estado, href, icon: Icon }) => (
                <Link key={slug} className="access-card" href={href}>
                  <span className="access-icon"><Icon /></span>
                  <span className="access-card-copy">
                    <span className="access-type">MÓDULO</span>
                    <h2>{titulo}</h2>
                    <p>{descripcion}</p>
                    <span className={`access-status ${estado}`}>{estadoLabel[estado]}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section>
          <div className="portal-section-heading">
            <span className="portal-section-kicker"><Route size={14} /> CÓMO AUTOMATIZAMOS</span>
            <h2>De cada proceso manual a un módulo, en seis pasos</h2>
          </div>
          <ol className="roadmap">
            {pasos.map((paso) => <li key={paso.titulo}><strong>{paso.titulo}</strong><span>{paso.detalle}</span></li>)}
          </ol>
        </section>

        <footer className="portal-footer">
          <span><ShieldCheck size={14} /> Plataforma interna · Datos de SAP en modo consulta</span>
          <span>Firplak Colombia</span>
        </footer>
      </main>
    </div>
  );
}
