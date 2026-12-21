-- Historial de cargas a Libera hechas antes de la app (módulo conciliacion-libera). Requiere 20261217_financiera_conciliacion_libera.sql.
-- Origen: los «Archivo de Carga *.xlsx» de SharePoint (FPK Tesorería y Cartera › TESORERIA › CONFIRMING › Archivos carga facturas),
-- descargados con scripts/descargar-sharepoint.mjs. Una fila por fila de cada archivo, tal cual (con repetidos entre archivos).
--
-- Para qué: SAP no guarda el CUFE, así que una factura de SAP se da por cargada en Libera si su NIT + número de factura
-- (NumAtCard) aparece aquí o en una carga confirmada en la app. La comparación usa `clave` (NIT sin DV + factura en
-- mayúsculas sin espacios ni signos). Probado contra SAP (sep–dic 2026, 35 proveedores): 413 de 470 cruzan.
-- Ficha del proceso: llm-wiki/procesos/conciliacion-libera.md

create table if not exists financiera.libera_historial (
  id bigint generated always as identity primary key,
  archivo text not null,                      -- nombre del Excel en SharePoint
  archivo_item_id text not null,              -- id del archivo en SharePoint (Graph driveItem)
  archivo_modificado timestamptz not null,    -- fecha de modificación en SharePoint (los nombres no traen el año)
  fila integer not null check (fila >= 2),    -- fila en el Excel (la 1 es el encabezado)
  factura text not null check (length(trim(factura)) between 1 and 100),
  nit text,
  proveedor text,
  valor_neto numeric(18, 2),
  fecha_documento date,
  fecha_vencimiento date,
  cufe text,                                  -- normalizado (sin espacios, minúsculas); puede ser inválido, tal como vino
  cufe_valido boolean generated always as (cufe is not null and cufe ~ '^[0-9a-f]{96}$') stored,
  clave text generated always as (coalesce(nit, '') || '|' || upper(regexp_replace(factura, '[^A-Za-z0-9]', '', 'g'))) stored,
  importado_el timestamptz not null default now(),
  unique (archivo_item_id, fila)
);
create index if not exists libera_historial_clave_idx on financiera.libera_historial (clave);
create index if not exists libera_historial_cufe_idx on financiera.libera_historial (cufe) where cufe is not null;

-- Lectura con conciliacion-libera.consultar. Sin escritura desde la app: la importación se hace por SQL (rol del editor).
alter table financiera.libera_historial enable row level security;
drop policy if exists "consulta historial" on financiera.libera_historial;
create policy "consulta historial" on financiera.libera_historial for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));
revoke all on financiera.libera_historial from anon, authenticated;
grant select on financiera.libera_historial to authenticated;
-- Importación: scripts/conciliacion-libera-historial.mjs (llave de servicio, solo desde el equipo del desarrollador).
grant select, insert on financiera.libera_historial to service_role;

-- Rollback:
--   drop table if exists financiera.libera_historial;

-- ── Corrección de NIT por error de arrastre en Excel (aplicada 2026-12-18) ──
-- Algunos archivos traen el NIT sumando 1 fila a fila (p. ej. 901612752, …753, …754). Se corrige con el NIT del proveedor
-- de la lista cuyo nombre (SAP o Libera) coincide exacto, y el original queda en nit_archivo. Resultado: 45 filas.
alter table financiera.libera_historial add column if not exists nit_archivo text;
comment on column financiera.libera_historial.nit_archivo is 'NIT tal como venía en el Excel cuando se corrigió (error de arrastre en Excel: NIT +1 fila a fila). Null si no se corrigió.';
with prov as (
  select distinct nit, upper(trim(n)) nombre from financiera.libera_proveedores, unnest(array[nombre_sap, nombre_libera]) n where n is not null
), correccion as (
  select h.id, min(p.nit) nit_bueno from financiera.libera_historial h
  join prov p on p.nombre = upper(trim(h.proveedor))
  where h.nit is not null and h.nit_archivo is null
    and not exists (select 1 from financiera.libera_proveedores x where x.nit = h.nit)
  group by h.id having count(distinct p.nit) = 1
)
update financiera.libera_historial h set nit_archivo = h.nit, nit = c.nit_bueno
from correccion c where c.id = h.id;
