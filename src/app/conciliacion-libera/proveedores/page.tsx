import Link from "next/link";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import EditarProveedor from "@/components/conciliacion-libera/EditarProveedor";
import { CompletarCodigoSap } from "@/components/conciliacion-libera/Acciones";
import { tienePermiso } from "@/lib/auth/acceso";
import { parametro, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { cargarProveedores } from "@/lib/conciliacion-libera/datos";
import { ORIGEN_CUFE_TEXTO, RUTA, TITULO_MODULO } from "@/lib/conciliacion-libera/types";
import { formatDateTime, formatNumber } from "@/lib/format";

export const metadata = { title: `Proveedores · ${TITULO_MODULO} | Financiera Firplak` };

export default async function ProveedoresPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const q = parametro(params, "q").slice(0, 80);
  const filtro = parametro(params, "filtro");
  const [proveedores, puedeConfigurar] = await Promise.all([cargarProveedores(), tienePermiso("conciliacion-libera.configurar")]);

  const texto = textoComparable(q);
  const lista = proveedores
    .filter((p) => !texto || textoComparable(`${p.nombreSap} ${p.nombreLibera ?? ""} ${p.nit ?? ""} ${p.codigoSap ?? ""}`).includes(texto))
    .filter((p) => filtro !== "sin-codigo" || !p.codigoSap)
    .filter((p) => filtro !== "inactivos" || !p.activo);
  const sinCodigo = proveedores.filter((p) => p.activo && !p.codigoSap).length;
  const valores = { q, filtro };
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar proveedor", placeholder: "Nombre en SAP o en Libera, NIT o código" },
    { tipo: "select", nombre: "filtro", etiqueta: "Mostrar", todas: "Todos", opciones: [{ valor: "sin-codigo", etiqueta: "Sin código SAP" }, { valor: "inactivos", etiqueta: "Inactivos" }] },
  ];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">FINANCIERA <span>·</span> LIBERA</span>
          <h1>Proveedores vinculados a Libera</h1>
          <p>Proveedores cuyas facturas se revisan cada día. Reemplaza el archivo «Proveedores vinculados a Libera». {sinCodigo > 0 ? `${formatNumber(sinCodigo)} activos sin código SAP: se buscan por NIT.` : ""}</p>
        </div>
        {puedeConfigurar && <div className="billing-heading-actions"><EditarProveedor /></div>}
      </header>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-proveedores">
        <div className="billing-table-heading"><div><h2 id="titulo-proveedores">{formatNumber(lista.length)} de {formatNumber(proveedores.length)} proveedores</h2><p>Modelo y días como en la hoja VINCULADOS del archivo original.</p></div></div>
        {lista.length === 0 ? (
          <EstadoVacio titulo={proveedores.length ? "No hay proveedores con esta búsqueda" : "Todavía no hay proveedores"} texto={proveedores.length ? "Cambia o quita la búsqueda." : "Cárgalos con el script de la ficha o agrégalos uno por uno."} accion={<Link className="billing-secondary-button" href={`${RUTA}/proveedores`}>Ver todos</Link>} />
        ) : (
          <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="Proveedores, desplazable horizontalmente">
            <table className="billing-data-table modulo-tabla libera-tabla">
              <thead><tr><th scope="col">Proveedor</th><th scope="col">NIT / código SAP</th><th scope="col">Modelo</th><th scope="col">CUFE</th><th scope="col">Estado</th>{puedeConfigurar && <th scope="col"><span className="sr-only">Acciones</span></th>}</tr></thead>
              <tbody>
                {lista.map((p) => (
                  <tr key={p.id}>
                    <td className="libera-celda-texto">
                      <strong>{p.nombreSap}{p.marca && <span className={`libera-marca ${p.marca}`} title={`Marcado en ${p.marca} en el archivo original`}><span className="sr-only">Marca {p.marca}</span></span>}</strong>
                      {p.nombreLibera && p.nombreLibera !== p.nombreSap && <small>En Libera: {p.nombreLibera}</small>}
                      {p.observaciones && <small>{p.observaciones}</small>}
                    </td>
                    <td className="libera-celda-texto">
                      <span>{p.nit ?? <span className="modulo-sin-marca">Sin NIT</span>}</span>
                      <small>{p.codigoSap ?? "Sin código SAP"}</small>
                      {puedeConfigurar && !p.codigoSap && p.nit && <CompletarCodigoSap id={p.id} />}
                    </td>
                    <td className="libera-celda-texto"><span>{p.modelo ?? "—"}</span>{p.dias !== null && <small>{p.dias} días</small>}</td>
                    <td>{ORIGEN_CUFE_TEXTO[p.origenCufe]}</td>
                    <td className="libera-celda-texto">
                      <span className={`libera-chip ${p.activo ? "lista" : "descartada"}`}>{p.activo ? "Activo" : "Inactivo"}</span>
                      {p.usaLibera !== null && <small>Hoja USAN: {p.usaLibera ? "Sí" : "No"}</small>}
                      <small>{p.actualizadoPor} · {formatDateTime(p.actualizadoEl)}</small>
                    </td>
                    {puedeConfigurar && <td><EditarProveedor proveedor={p} /></td>}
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
