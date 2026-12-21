-- Conciliación SAP – Libera (módulo conciliacion-libera). Requiere 20261217_financiera_base.sql.
-- SAP es la fuente de las facturas (Service Layer, solo lectura). Aquí vive lo que SAP no sabe:
--   - qué proveedores se revisan y con qué nombre se cargan en Libera,
--   - el CUFE registrado en la app cuando SAP no lo trae,
--   - qué facturas ya se incluyeron en un archivo de carga y si la carga se confirmó en Libera.
-- Ficha del proceso: llm-wiki/procesos/conciliacion-libera.md
--
-- Estados de una factura en la app (financiera.libera_facturas.estado):
--   pendiente  → la app la conoce (p. ej. se registró su CUFE) y falta cargarla
--   descartada → no se carga en Libera (con motivo); se puede reactivar
--   en_carga   → incluida en un archivo de carga generado, falta confirmar que se subió a Libera
--   confirmada → la carga se confirmó en Libera: ya no vuelve a aparecer como pendiente
-- Una factura de SAP que no tiene fila aquí es «detectada en SAP» (pendiente sin trabajo en la app).


-- ── Proveedores que se revisan ──────────────────────────────────────────

-- Origen: «Proveedores vinculados a Libera.xlsx» (hojas VINCULADOS, LIBERA y USAN). El Excel no trae el código
-- de SAP: el proveedor se identifica por NIT y el código (CardCode) se resuelve contra SAP desde la app.
create table if not exists financiera.libera_proveedores (
  id bigint generated always as identity primary key,
  codigo_sap text unique check (codigo_sap is null or length(trim(codigo_sap)) between 1 and 30),
  nit text unique check (nit is null or nit ~ '^[0-9]{5,15}$'), -- sin dígito de verificación, como en el archivo de carga
  nombre_sap text not null check (length(trim(nombre_sap)) between 2 and 200),
  nombre_libera text check (nombre_libera is null or length(trim(nombre_libera)) between 2 and 200),
  modelo smallint check (modelo is null or modelo in (1, 2)), -- hoja VINCULADOS, columna «Modelo» (significado por confirmar)
  dias smallint check (dias is null or dias between 0 and 365), -- hoja VINCULADOS, columna «Días» (solo modelo 1)
  usa_libera boolean, -- hoja USAN (Sí/No; significado por confirmar)
  activo boolean not null default true,
  origen_cufe text not null default 'manual' check (origen_cufe in ('sap', 'xml', 'correo', 'manual')),
  -- Color del nombre en la hoja LIBERA (significado por confirmar con el área).
  marca text check (marca is null or marca in ('roja', 'amarilla')),
  observaciones text check (observaciones is null or length(observaciones) <= 500),
  creado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  creado_el timestamptz not null default now(),
  actualizado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  actualizado_el timestamptz not null default now(),
  check (codigo_sap is not null or nit is not null)
);

-- ── Cargas (un archivo de carga generado) ───────────────────────────────

create table if not exists financiera.libera_cargas (
  id bigint generated always as identity primary key,
  fecha date not null default (now() at time zone 'America/Bogota')::date,
  archivo text not null,
  estado text not null default 'generada' check (estado in ('generada', 'confirmada', 'anulada')),
  facturas integer not null check (facturas > 0),
  valor_total numeric(18, 2) not null,
  generada_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  generada_el timestamptz not null default now(),
  cerrada_por text,
  cerrada_el timestamptz,
  observacion text check (observacion is null or length(observacion) <= 500)
);
create index if not exists libera_cargas_fecha_idx on financiera.libera_cargas (fecha desc, id desc);

-- Foto exacta de cada fila del archivo (lo que se entregó a Libera). Inmutable.
create table if not exists financiera.libera_carga_facturas (
  carga_id bigint not null references financiera.libera_cargas (id),
  doc_entry integer not null,
  orden smallint not null,
  doc_num integer,
  codigo_proveedor text not null,
  factura text not null,
  nit text,
  proveedor text not null,
  valor_neto numeric(18, 2) not null,
  fecha_documento date not null,
  fecha_vencimiento date,
  cufe text not null check (cufe ~ '^[0-9a-f]{96}$'),
  primary key (carga_id, doc_entry)
);

-- ── Facturas que la app conoce ──────────────────────────────────────────

create table if not exists financiera.libera_facturas (
  doc_entry integer primary key, -- DocEntry de la factura de proveedor en SAP (OPCH)
  doc_num integer,
  codigo_proveedor text not null,
  factura text not null check (length(trim(factura)) between 1 and 100), -- NumAtCard
  nit text,
  valor_neto numeric(18, 2),
  fecha_documento date,
  fecha_vencimiento date,
  cufe text check (cufe is null or cufe ~ '^[0-9a-f]{96}$'),
  cufe_origen text check (cufe_origen is null or cufe_origen in ('sap', 'xml', 'correo', 'manual')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'descartada', 'en_carga', 'confirmada')),
  carga_id bigint references financiera.libera_cargas (id),
  motivo text check (motivo is null or length(motivo) <= 500),
  actualizado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  actualizado_el timestamptz not null default now(),
  check ((estado in ('en_carga', 'confirmada')) = (carga_id is not null)),
  check (estado <> 'descartada' or motivo is not null)
);
-- Un CUFE identifica una sola factura electrónica.
create unique index if not exists libera_facturas_cufe_key on financiera.libera_facturas (cufe) where cufe is not null;
create index if not exists libera_facturas_carga_idx on financiera.libera_facturas (carga_id);

-- ── Auditoría (la escriben los triggers) ────────────────────────────────

create table if not exists financiera.libera_eventos (
  id bigint generated always as identity primary key,
  entidad text not null check (entidad in ('proveedor', 'factura', 'carga')),
  clave text not null,
  accion text not null,
  detalle jsonb,
  actor text not null,
  fecha timestamptz not null default now()
);
create index if not exists libera_eventos_fecha_idx on financiera.libera_eventos (fecha desc);
create index if not exists libera_eventos_clave_idx on financiera.libera_eventos (entidad, clave);

create or replace function financiera.libera_registrar_evento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text := coalesce(nullif(financiera.correo_sesion(), ''), 'sql');
begin
  if tg_table_name = 'libera_proveedores' then
    if tg_op = 'UPDATE' then
      new.actualizado_por := v_actor;
      new.actualizado_el := now();
    end if;
    insert into financiera.libera_eventos (entidad, clave, accion, detalle, actor)
    values ('proveedor', new.id::text, lower(tg_op),
      case when tg_op = 'UPDATE' then jsonb_build_object('antes', to_jsonb(old) - 'actualizado_el' - 'actualizado_por', 'despues', to_jsonb(new) - 'actualizado_el' - 'actualizado_por')
           else to_jsonb(new) end, v_actor);
  elsif tg_table_name = 'libera_facturas' then
    if tg_op = 'UPDATE' and new.estado is not distinct from old.estado and new.cufe is not distinct from old.cufe
       and new.carga_id is not distinct from old.carga_id then
      return new;
    end if;
    new.actualizado_por := v_actor;
    new.actualizado_el := now();
    insert into financiera.libera_eventos (entidad, clave, accion, detalle, actor)
    values ('factura', new.doc_entry::text, case when tg_op = 'INSERT' then 'registrar' else 'cambiar' end,
      jsonb_build_object('estado_anterior', case when tg_op = 'UPDATE' then old.estado end, 'estado', new.estado,
        'cufe_cambio', tg_op = 'INSERT' and new.cufe is not null or tg_op = 'UPDATE' and new.cufe is distinct from old.cufe,
        'carga_id', new.carga_id, 'motivo', new.motivo), v_actor);
  elsif tg_table_name = 'libera_cargas' then
    insert into financiera.libera_eventos (entidad, clave, accion, detalle, actor)
    values ('carga', new.id::text, case when tg_op = 'INSERT' then 'generar' else new.estado end,
      jsonb_build_object('facturas', new.facturas, 'valor_total', new.valor_total, 'archivo', new.archivo, 'observacion', new.observacion), v_actor);
  end if;
  return new;
end;
$$;

drop trigger if exists libera_proveedores_evento on financiera.libera_proveedores;
create trigger libera_proveedores_evento before insert or update on financiera.libera_proveedores
  for each row execute function financiera.libera_registrar_evento();
drop trigger if exists libera_facturas_evento on financiera.libera_facturas;
create trigger libera_facturas_evento before insert or update on financiera.libera_facturas
  for each row execute function financiera.libera_registrar_evento();
drop trigger if exists libera_cargas_evento on financiera.libera_cargas;
create trigger libera_cargas_evento after insert or update of estado on financiera.libera_cargas
  for each row execute function financiera.libera_registrar_evento();

-- ── Operaciones desde la app (una transacción, con permiso) ─────────────
-- p_datos (factura leída de SAP en el servidor): { doc_num, codigo_proveedor, factura, nit, valor_neto,
--   fecha_documento, fecha_vencimiento }

create or replace function financiera.libera_exigir_preparar()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not financiera.tiene_permiso('conciliacion-libera.preparar') then
    raise exception 'No tienes permiso para preparar cargas a Libera.' using errcode = '42501';
  end if;
end;
$$;

create or replace function financiera.libera_guardar_cufe(p_doc_entry integer, p_datos jsonb, p_cufe text, p_origen text default 'manual')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cufe text := lower(regexp_replace(coalesce(p_cufe, ''), '\s', '', 'g'));
  v_estado text;
begin
  perform financiera.libera_exigir_preparar();
  if v_cufe !~ '^[0-9a-f]{96}$' then
    raise exception 'El CUFE debe tener exactamente 96 caracteres hexadecimales (tiene %).', length(v_cufe);
  end if;
  if exists (select 1 from financiera.libera_facturas where cufe = v_cufe and doc_entry <> p_doc_entry) then
    raise exception 'Ese CUFE ya está registrado en otra factura.';
  end if;
  select estado into v_estado from financiera.libera_facturas where doc_entry = p_doc_entry for update;
  if v_estado in ('en_carga', 'confirmada') then
    raise exception 'La factura ya está en una carga: anula la carga para cambiar su CUFE.';
  end if;
  insert into financiera.libera_facturas (doc_entry, doc_num, codigo_proveedor, factura, nit, valor_neto, fecha_documento, fecha_vencimiento, cufe, cufe_origen)
  values (p_doc_entry, (p_datos ->> 'doc_num')::integer, p_datos ->> 'codigo_proveedor', p_datos ->> 'factura', p_datos ->> 'nit',
    (p_datos ->> 'valor_neto')::numeric, (p_datos ->> 'fecha_documento')::date, (p_datos ->> 'fecha_vencimiento')::date, v_cufe, coalesce(p_origen, 'manual'))
  on conflict (doc_entry) do update set cufe = excluded.cufe, cufe_origen = excluded.cufe_origen;
end;
$$;

create or replace function financiera.libera_descartar(p_doc_entry integer, p_datos jsonb, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := left(regexp_replace(trim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), 500);
begin
  perform financiera.libera_exigir_preparar();
  if length(v_motivo) < 5 then
    raise exception 'Escribe por qué no se carga esta factura (mínimo 5 caracteres).';
  end if;
  if exists (select 1 from financiera.libera_facturas where doc_entry = p_doc_entry and estado in ('en_carga', 'confirmada')) then
    raise exception 'La factura ya está en una carga: anula la carga antes de descartarla.';
  end if;
  insert into financiera.libera_facturas (doc_entry, doc_num, codigo_proveedor, factura, nit, valor_neto, fecha_documento, fecha_vencimiento, estado, motivo)
  values (p_doc_entry, (p_datos ->> 'doc_num')::integer, p_datos ->> 'codigo_proveedor', p_datos ->> 'factura', p_datos ->> 'nit',
    (p_datos ->> 'valor_neto')::numeric, (p_datos ->> 'fecha_documento')::date, (p_datos ->> 'fecha_vencimiento')::date, 'descartada', v_motivo)
  on conflict (doc_entry) do update set estado = 'descartada', motivo = v_motivo;
end;
$$;

create or replace function financiera.libera_reactivar(p_doc_entry integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform financiera.libera_exigir_preparar();
  update financiera.libera_facturas set estado = 'pendiente', motivo = null
  where doc_entry = p_doc_entry and estado = 'descartada';
end;
$$;

-- p_facturas: arreglo de { doc_entry, doc_num, codigo_proveedor, factura, nit, proveedor, valor_neto,
--   fecha_documento, fecha_vencimiento, cufe, cufe_origen } en el orden del archivo. Devuelve el id de la carga.
create or replace function financiera.libera_generar_carga(p_facturas jsonb, p_archivo text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_carga bigint;
  v_f jsonb;
  v_orden smallint := 0;
  v_cufe text;
  v_doc integer;
begin
  perform financiera.libera_exigir_preparar();
  if jsonb_typeof(p_facturas) is distinct from 'array' or jsonb_array_length(p_facturas) = 0 then
    raise exception 'Selecciona al menos una factura.';
  end if;
  if jsonb_array_length(p_facturas) > 2000 then
    raise exception 'Una carga admite máximo 2.000 facturas.';
  end if;

  insert into financiera.libera_cargas (archivo, facturas, valor_total)
  values (left(coalesce(nullif(trim(p_archivo), ''), 'Carga_Libera.xlsx'), 120), jsonb_array_length(p_facturas),
    (select coalesce(sum((value ->> 'valor_neto')::numeric), 0) from jsonb_array_elements(p_facturas)))
  returning id into v_carga;

  for v_f in select value from jsonb_array_elements(p_facturas) loop
    v_orden := v_orden + 1;
    v_doc := (v_f ->> 'doc_entry')::integer;
    v_cufe := lower(regexp_replace(coalesce(v_f ->> 'cufe', ''), '\s', '', 'g'));
    if v_cufe !~ '^[0-9a-f]{96}$' then
      raise exception 'La factura % no tiene un CUFE válido de 96 caracteres.', v_f ->> 'factura';
    end if;
    if exists (select 1 from financiera.libera_facturas where doc_entry = v_doc and estado in ('en_carga', 'confirmada', 'descartada')) then
      raise exception 'La factura % ya está en otra carga o fue descartada. Recarga la página.', v_f ->> 'factura';
    end if;
    if exists (select 1 from financiera.libera_facturas where cufe = v_cufe and doc_entry <> v_doc) then
      raise exception 'El CUFE de la factura % ya está registrado en otra factura.', v_f ->> 'factura';
    end if;

    insert into financiera.libera_carga_facturas (carga_id, doc_entry, orden, doc_num, codigo_proveedor, factura, nit, proveedor, valor_neto, fecha_documento, fecha_vencimiento, cufe)
    values (v_carga, v_doc, v_orden, (v_f ->> 'doc_num')::integer, v_f ->> 'codigo_proveedor', v_f ->> 'factura', v_f ->> 'nit', v_f ->> 'proveedor',
      (v_f ->> 'valor_neto')::numeric, (v_f ->> 'fecha_documento')::date, (v_f ->> 'fecha_vencimiento')::date, v_cufe);

    insert into financiera.libera_facturas (doc_entry, doc_num, codigo_proveedor, factura, nit, valor_neto, fecha_documento, fecha_vencimiento, cufe, cufe_origen, estado, carga_id)
    values (v_doc, (v_f ->> 'doc_num')::integer, v_f ->> 'codigo_proveedor', v_f ->> 'factura', v_f ->> 'nit', (v_f ->> 'valor_neto')::numeric,
      (v_f ->> 'fecha_documento')::date, (v_f ->> 'fecha_vencimiento')::date, v_cufe, coalesce(v_f ->> 'cufe_origen', 'manual'), 'en_carga', v_carga)
    on conflict (doc_entry) do update set estado = 'en_carga', carga_id = v_carga, cufe = excluded.cufe,
      cufe_origen = coalesce(financiera.libera_facturas.cufe_origen, excluded.cufe_origen), motivo = null;
  end loop;
  return v_carga;
end;
$$;

create or replace function financiera.libera_cerrar_carga(p_carga bigint, p_estado text, p_observacion text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_obs text := nullif(left(regexp_replace(trim(coalesce(p_observacion, '')), '\s+', ' ', 'g'), 500), '');
begin
  perform financiera.libera_exigir_preparar();
  if p_estado not in ('confirmada', 'anulada') then
    raise exception 'Estado de carga no válido.';
  end if;
  if p_estado = 'anulada' and coalesce(length(v_obs), 0) < 5 then
    raise exception 'Escribe por qué se anula la carga (mínimo 5 caracteres).';
  end if;
  update financiera.libera_cargas
  set estado = p_estado, cerrada_por = financiera.correo_sesion(), cerrada_el = now(), observacion = v_obs
  where id = p_carga and estado = 'generada';
  if not found then
    raise exception 'La carga no existe o ya fue confirmada o anulada.';
  end if;
  if p_estado = 'confirmada' then
    update financiera.libera_facturas set estado = 'confirmada' where carga_id = p_carga;
  else
    update financiera.libera_facturas set estado = 'pendiente', carga_id = null where carga_id = p_carga;
  end if;
end;
$$;

-- ── RLS ─────────────────────────────────────────────────────────────────
-- Lectura: conciliacion-libera.consultar. Proveedores: escritura directa con conciliacion-libera.configurar.
-- Facturas y cargas: solo por las funciones de arriba (sin insert/update directo).

alter table financiera.libera_proveedores enable row level security;
alter table financiera.libera_cargas enable row level security;
alter table financiera.libera_carga_facturas enable row level security;
alter table financiera.libera_facturas enable row level security;
alter table financiera.libera_eventos enable row level security;

drop policy if exists "consulta proveedores" on financiera.libera_proveedores;
create policy "consulta proveedores" on financiera.libera_proveedores for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));
drop policy if exists "agrega proveedores" on financiera.libera_proveedores;
create policy "agrega proveedores" on financiera.libera_proveedores for insert to authenticated
  with check ((select financiera.tiene_permiso('conciliacion-libera.configurar')));
drop policy if exists "edita proveedores" on financiera.libera_proveedores;
create policy "edita proveedores" on financiera.libera_proveedores for update to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.configurar')))
  with check ((select financiera.tiene_permiso('conciliacion-libera.configurar')));
drop policy if exists "consulta cargas" on financiera.libera_cargas;
create policy "consulta cargas" on financiera.libera_cargas for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));
drop policy if exists "consulta filas de cargas" on financiera.libera_carga_facturas;
create policy "consulta filas de cargas" on financiera.libera_carga_facturas for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));
drop policy if exists "consulta facturas" on financiera.libera_facturas;
create policy "consulta facturas" on financiera.libera_facturas for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));
drop policy if exists "consulta eventos" on financiera.libera_eventos;
create policy "consulta eventos" on financiera.libera_eventos for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));

revoke all on financiera.libera_proveedores, financiera.libera_cargas, financiera.libera_carga_facturas,
  financiera.libera_facturas, financiera.libera_eventos from anon, authenticated;
grant select on financiera.libera_proveedores, financiera.libera_cargas, financiera.libera_carga_facturas,
  financiera.libera_facturas, financiera.libera_eventos to authenticated;
grant insert (codigo_sap, nit, nombre_sap, nombre_libera, modelo, dias, usa_libera, activo, origen_cufe, marca, observaciones),
  update (codigo_sap, nit, nombre_sap, nombre_libera, modelo, dias, usa_libera, activo, origen_cufe, marca, observaciones)
  on financiera.libera_proveedores to authenticated;

revoke all on function financiera.libera_registrar_evento(), financiera.libera_exigir_preparar(),
  financiera.libera_guardar_cufe(integer, jsonb, text, text), financiera.libera_descartar(integer, jsonb, text),
  financiera.libera_reactivar(integer), financiera.libera_generar_carga(jsonb, text),
  financiera.libera_cerrar_carga(bigint, text, text) from public, anon;
grant execute on function financiera.libera_guardar_cufe(integer, jsonb, text, text), financiera.libera_descartar(integer, jsonb, text),
  financiera.libera_reactivar(integer), financiera.libera_generar_carga(jsonb, text),
  financiera.libera_cerrar_carga(bigint, text, text) to authenticated;

-- Los 38 proveedores de la hoja VINCULADOS se cargan con: node scripts/conciliacion-libera-proveedores.mjs
-- (genera data/conciliacion-libera/proveedores.sql, no versionado, para el editor SQL).
--
-- Rollback:
--   drop table if exists financiera.libera_eventos, financiera.libera_carga_facturas, financiera.libera_facturas,
--     financiera.libera_cargas, financiera.libera_proveedores cascade;
--   drop function if exists financiera.libera_registrar_evento(), financiera.libera_exigir_preparar(),
--     financiera.libera_guardar_cufe(integer, jsonb, text, text), financiera.libera_descartar(integer, jsonb, text),
--     financiera.libera_reactivar(integer), financiera.libera_generar_carga(jsonb, text), financiera.libera_cerrar_carga(bigint, text, text);
