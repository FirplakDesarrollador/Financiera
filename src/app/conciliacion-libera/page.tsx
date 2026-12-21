import Link from "next/link";
import { Building2, CircleAlert, FileClock, FileKey2, FileSpreadsheet, ReceiptText } from "lucide-react";
import { MetricCard } from "@/components/MetricCard";
import EstadoVacio from "@/components/datos/EstadoVacio";
import FiltrosBorrador, { type CampoFiltro } from "@/components/datos/FiltrosBorrador";
import TablaPendientes from "@/components/conciliacion-libera/TablaPendientes";
import { tienePermiso } from "@/lib/auth/acceso";
import { esFechaIso, hoyColombia, parametro, parametroDe, sumarDias, textoComparable, type ParametrosUrl } from "@/lib/consulta";
import { conciliar } from "@/lib/conciliacion-libera/datos";
import { ESTADO_TEXTO, ESTADOS_CONCILIACION, RUTA, TITULO_MODULO, type EstadoConciliacion } from "@/lib/conciliacion-libera/types";
import { formatCurrency, formatDateLong, formatNumber } from "@/lib/format";

export const metadata = { title: `Facturas pendientes · ${TITULO_MODULO} | Financiera Firplak` };

// Días hacia atrás que se revisan por defecto (contabilización en SAP). Una factura vieja que siga sin cargar
// también debe aparecer: el rango se puede ampliar con el filtro «Desde». Valor por confirmar con Financiera.
const DIAS_POR_DEFECTO = 60;
const DIAS_MAXIMOS = 400;

// «Pendientes» = todo lo que todavía requiere algo de Financiera (no incluye cargadas ni descartadas).
const VISTAS = ["pendientes", "todas", ...ESTADOS_CONCILIACION] as const;
type Vista = (typeof VISTAS)[number];
const PENDIENTES: EstadoConciliacion[] = ["lista", "sin-numero", "sin-cufe", "cufe-invalido", "cufe-duplicado", "en-carga"];

export default async function PendientesPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const hoy = hoyColombia();
  const desdePedido = parametro(params, "desde");
  const desde = esFechaIso(desdePedido) && desdePedido >= sumarDias(hoy, -DIAS_MAXIMOS) && desdePedido <= hoy ? desdePedido : sumarDias(hoy, -DIAS_POR_DEFECTO);
  const vista = parametroDe<Vista>(params, "estado", VISTAS, "pendientes");
  const q = parametro(params, "q").slice(0, 80);
  const proveedorId = parametro(params, "proveedor");

  const [{ filas, resumen, proveedores }, puedePreparar, puedeConfigurar] = await Promise.all([
    conciliar(desde),
    tienePermiso("conciliacion-libera.preparar"),
    tienePermiso("conciliacion-libera.configurar"),
  ]);

  const texto = textoComparable(q);
  const visibles = filas
    .filter((f) => vista === "todas" || (vista === "pendientes" ? PENDIENTES.includes(f.estado) : f.estado === vista))
    .filter((f) => !proveedorId || String(f.proveedor.id) === proveedorId)
    .filter((f) => !texto || textoComparable(`${f.factura} ${f.docNum} ${f.proveedor.nombreSap} ${f.proveedor.nombreLibera ?? ""} ${f.nit ?? ""}`).includes(texto));

  const valores = { q, estado: vista === "pendientes" ? "" : vista, proveedor: proveedorId, desde: desde === sumarDias(hoy, -DIAS_POR_DEFECTO) ? "" : desde };
  const campos: CampoFiltro[] = [
    { tipo: "busqueda", nombre: "q", etiqueta: "Buscar factura", placeholder: "Número de factura, proveedor o NIT" },
    { tipo: "select", nombre: "estado", etiqueta: "Estado", todas: "Pendientes", opciones: [{ valor: "todas", etiqueta: "Todas" }, ...ESTADOS_CONCILIACION.map((e) => ({ valor: e, etiqueta: ESTADO_TEXTO[e] }))] },
    { tipo: "select", nombre: "proveedor", etiqueta: "Proveedor", todas: "Todos", opciones: proveedores.filter((p) => p.activo).map((p) => ({ valor: String(p.id), etiqueta: p.nombreSap })) },
    { tipo: "fecha", nombre: "desde", etiqueta: "Contabilizadas desde" },
  ];
  const faltanCufe = resumen.porEstado["sin-cufe"] + resumen.porEstado["cufe-invalido"] + resumen.porEstado["cufe-duplicado"];

  return (
    <>
      <header className="billing-heading-row">
        <div>
          <span className="billing-eyebrow">FINANCIERA <span>·</span> LIBERA</span>
          <h1>Facturas pendientes por cargar</h1>
          <p>Facturas de proveedor en SAP de los proveedores vinculados a Libera, contabilizadas desde el {formatDateLong(desde)}, que todavía no se han confirmado en Libera.</p>
        </div>
        <div className="billing-heading-actions">
          <Link className="billing-secondary-button" href={`${RUTA}/cargas`}><FileSpreadsheet size={16} aria-hidden="true" /> Ver cargas</Link>
        </div>
      </header>

      {resumen.proveedoresActivos === 0 && (
        <div className="form-aviso info" role="status">
          <CircleAlert size={18} aria-hidden="true" />
          <span>Todavía no hay proveedores en la lista. {puedeConfigurar ? <Link href={`${RUTA}/proveedores`}>Agrégalos aquí</Link> : "Pídele a quien administra el módulo que los agregue."}</span>
        </div>
      )}
      {resumen.proveedoresSinIdentificar > 0 && (
        <div className="form-aviso error" role="status">
          <CircleAlert size={18} aria-hidden="true" />
          <span>{formatNumber(resumen.proveedoresSinIdentificar)} {resumen.proveedoresSinIdentificar === 1 ? "proveedor activo no tiene" : "proveedores activos no tienen"} NIT ni código SAP: sus facturas no se están revisando. <Link href={`${RUTA}/proveedores`}>Completar</Link></span>
        </div>
      )}

      <section className="billing-metrics-grid modulo-metricas-4" aria-label="Resumen de la conciliación">
        <MetricCard icon={Building2} label="Proveedores revisados" value={formatNumber(resumen.proveedoresActivos - resumen.proveedoresSinIdentificar)} detail={`De ${formatNumber(resumen.proveedoresActivos)} activos en la lista`} />
        <MetricCard icon={ReceiptText} label="Facturas en SAP" value={formatNumber(resumen.facturas)} detail={`Desde el ${formatDateLong(desde)}, sin canceladas`} />
        <MetricCard icon={FileSpreadsheet} label="Listas para cargar" value={formatNumber(resumen.porEstado.lista)} detail={formatCurrency(resumen.valorListas)} />
        <MetricCard icon={FileKey2} label="Requieren CUFE" value={formatNumber(faltanCufe)} detail="Sin CUFE, no válido o repetido" />
        <MetricCard icon={FileClock} label="En archivo sin confirmar" value={formatNumber(resumen.porEstado["en-carga"])} detail="Confirma la carga cuando Libera la acepte" />
      </section>

      <FiltrosBorrador key={JSON.stringify(valores)} campos={campos} valores={valores} />

      <section className="billing-panel modulo-tabla-panel" aria-labelledby="titulo-facturas">
        <div className="billing-table-heading">
          <div>
            <h2 id="titulo-facturas">{formatNumber(visibles.length)} {visibles.length === 1 ? "factura" : "facturas"}</h2>
            <p>Solo las facturas con CUFE válido de 96 caracteres se pueden incluir en el archivo de carga.</p>
          </div>
        </div>
        {visibles.length === 0 ? (
          <EstadoVacio
            titulo={filas.length === 0 ? "No hay facturas en SAP para revisar" : "No hay facturas con estos filtros"}
            texto={filas.length === 0 ? "No se encontraron facturas de los proveedores de la lista en el rango de fechas." : "Cambia o quita los filtros."}
            accion={<Link className="billing-secondary-button" href={RUTA}>Limpiar filtros</Link>}
          />
        ) : (
          <TablaPendientes key={`${vista}-${proveedorId}-${q}-${desde}`} filas={visibles} desde={desde} puedePreparar={puedePreparar} />
        )}
      </section>
    </>
  );
}
