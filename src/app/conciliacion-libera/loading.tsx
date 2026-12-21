// Estado de carga (manual 7.8): skeleton con la forma final. Cada visita consulta SAP.
export default function Cargando() {
  return (
    <div className="modulo-cargando" role="status" aria-label="Consultando las facturas en SAP">
      <span className="billing-skeleton modulo-sk-titulo" />
      <div className="modulo-sk-tarjetas">{Array.from({ length: 4 }, (_, i) => <span key={i} className="billing-skeleton modulo-sk-tarjeta" />)}</div>
      <span className="billing-skeleton modulo-sk-panel" />
    </div>
  );
}
