import Link from "next/link";
import { Bot } from "lucide-react";
import EstadoVacio from "@/components/datos/EstadoVacio";
import { tienePermiso } from "@/lib/auth/acceso";
import { modoRobotLibera } from "@/lib/conciliacion-libera/robot-libera";
import { cargarCargas } from "@/lib/conciliacion-libera/datos";
import { ESTADO_CARGA_TEXTO, RUTA, TITULO_MODULO } from "@/lib/conciliacion-libera/types";
import { formatCurrency, formatDateLong, formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: `Cargas a Libera · ${TITULO_MODULO} | Financiera Firplak` };

export default async function CargasPage() {
  const [cargas, puedePreparar] = await Promise.all([cargarCargas(), tienePermiso("conciliacion-libera.preparar")]);
  // Con la app en Vercel el robot corre en el PC de quien carga: desde aquí se descarga su kit.
  const kitRobot = puedePreparar && modoRobotLibera() === "pc";
  const sinConfirmar = cargas.filter((c) => c.estado === "generada").length;

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">FINANCIERA <span>·</span> LIBERA</span>
          <h1>Cargas a Libera</h1>
          <p>Cada archivo de carga generado, con sus facturas tal como se entregaron. {sinConfirmar > 0 ? `${formatNumber(sinConfirmar)} sin confirmar.` : ""}</p>
        </div>
        {kitRobot && (
          <div className="billing-heading-actions">
            <a className="billing-secondary-button" href="/api/conciliacion-libera/robot-kit" download title="Programa que abre Libera en tu PC para el «No soy un robot» y sube las cargas. Trae un LÉAME con los pasos.">
              <Bot size={16} aria-hidden="true" /> Robot de Libera para el PC
            </a>
          </div>
        )}
      </header>

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-cargas">
        <div className="billing-table-heading"><div><h2 id="titulo-cargas">{formatNumber(cargas.length)} {cargas.length === 1 ? "carga" : "cargas"}</h2><p>Las más recientes primero (últimas 200).</p></div></div>
        {cargas.length === 0 ? (
          <EstadoVacio titulo="Todavía no hay cargas" texto="Genera la primera desde la lista de facturas pendientes." accion={<Link className="billing-secondary-button" href={RUTA}>Ver pendientes</Link>} />
        ) : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Cargas a Libera, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla libera-tabla">
              <thead><tr><th scope="col">Carga</th><th scope="col">Estado</th><th scope="col" className="libera-num">Facturas</th><th scope="col" className="libera-num">Valor</th><th scope="col">Generada</th></tr></thead>
              <tbody>
                {cargas.map((c) => (
                  <tr key={c.id}>
                    <td className="libera-celda-texto"><Link className="modulo-orden-link" href={`${RUTA}/cargas/${c.id}`}>#{c.id} · {c.archivo}</Link><small>{formatDateLong(c.fecha)}</small></td>
                    <td className="libera-celda-texto"><span className={`libera-chip carga-${c.estado}`}>{ESTADO_CARGA_TEXTO[c.estado]}</span>{c.cerradaPor && <small>{c.cerradaPor}</small>}</td>
                    <td className="libera-num">{formatNumber(c.facturas)}</td>
                    <td className="libera-num">{formatCurrency(c.valorTotal)}</td>
                    <td className="libera-celda-texto"><span>{formatDateTime(c.generadaEl)}</span><small>{c.generadaPor}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
