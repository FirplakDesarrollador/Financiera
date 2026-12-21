-- Base de la app de Financiera: schema, funciones de sesión y permisos por perfil.
-- Proyecto Supabase: Servicios y comercial (lnphhmowklqiomownurw). Schema propio: financiera (en minúscula;
-- el schema "Financiera" con mayúscula que ya existe vacío en el proyecto NO se usa: ver ADR-001).
-- Copia del modelo de permisos de Logística (ADR-003 de Logística), renombrado a financiera.
-- Diseño: llm-wiki/decisiones/ADR-001-supabase-servicios-comercial.md y ADR-002-permisos.md

create schema if not exists financiera;
revoke all on schema financiera from public, anon;
grant usage on schema financiera to authenticated, service_role;

-- Correo de la sesión (JWT de Supabase Auth, proveedor Azure). Vacío sin sesión.
create or replace function financiera.correo_sesion()
returns text
language sql
stable
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- Solo cuentas corporativas: el proyecto tiene usuarios de otros dominios (otras apps).
create or replace function financiera.es_firplak()
returns boolean
language sql
stable
set search_path = ''
as $$
  select financiera.correo_sesion() like '%@firplak.com'
$$;

revoke all on function financiera.correo_sesion(), financiera.es_firplak() from public, anon;
grant execute on function financiera.correo_sesion(), financiera.es_firplak() to authenticated, service_role;

-- ── Personas que han ingresado (para ver a quién falta darle acceso) ─────

create table if not exists financiera.usuarios (
  email text primary key check (email = lower(email) and email like '%@firplak.com'),
  nombre text check (nombre is null or length(nombre) <= 200),
  primer_ingreso timestamptz not null default now(),
  ultimo_ingreso timestamptz not null default now()
);

-- ── Administradores (ven todo y administran permisos) ────────────────────

create table if not exists financiera.administradores (
  email text primary key check (email = lower(email) and email like '%@firplak.com'),
  otorgado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  otorgado_el timestamptz not null default now()
);

-- ── Perfiles y sus permisos ─────────────────────────────────────────────

create table if not exists financiera.perfiles (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) between 2 and 80),
  descripcion text check (descripcion is null or length(descripcion) <= 300),
  creado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  creado_el timestamptz not null default now(),
  actualizado_el timestamptz not null default now()
);
create unique index if not exists perfiles_nombre_key on financiera.perfiles (lower(trim(nombre)));

-- Permiso = «<módulo>.<acción>». El catálogo vive en src/lib/auth/permisos.ts.
create table if not exists financiera.perfil_permisos (
  perfil_id bigint not null references financiera.perfiles (id),
  permiso text not null check (permiso ~ '^[a-z0-9]+(-[a-z0-9]+)*\.[a-z]+$'),
  otorgado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  otorgado_el timestamptz not null default now(),
  primary key (perfil_id, permiso)
);

create table if not exists financiera.usuario_perfiles (
  email text not null check (email = lower(email) and email like '%@firplak.com'),
  perfil_id bigint not null references financiera.perfiles (id),
  asignado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  asignado_el timestamptz not null default now(),
  primary key (email, perfil_id)
);
create index if not exists usuario_perfiles_perfil_idx on financiera.usuario_perfiles (perfil_id);

-- ── Historial (lo escriben los triggers) ─────────────────────────────────

create table if not exists financiera.permisos_historial (
  id bigint generated always as identity primary key,
  accion text not null check (accion in (
    'dar_admin', 'quitar_admin', 'asignar_perfil', 'quitar_perfil',
    'crear_perfil', 'editar_perfil', 'eliminar_perfil', 'agregar_permiso', 'quitar_permiso'
  )),
  email text,
  perfil_id bigint,
  perfil_nombre text,
  permiso text,
  detalle text,
  -- Quiénes tenían el perfil cuando cambiaron sus permisos: responde «¿quién podía hacer X en tal fecha?».
  afectados text[],
  motivo text,
  actor text not null,
  fecha timestamptz not null default now()
);
create index if not exists permisos_historial_fecha_idx on financiera.permisos_historial (fecha desc);

-- ── Funciones de acceso ─────────────────────────────────────────────────

create or replace function financiera.es_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select financiera.es_firplak()
     and exists (select 1 from financiera.administradores where email = financiera.correo_sesion())
$$;

-- ¿La sesión tiene el permiso? Los administradores tienen todos.
create or replace function financiera.tiene_permiso(p_permiso text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select financiera.es_firplak() and (
    exists (select 1 from financiera.administradores where email = financiera.correo_sesion())
    or exists (
      select 1 from financiera.usuario_perfiles u
      join financiera.perfil_permisos p on p.perfil_id = u.perfil_id
      where u.email = financiera.correo_sesion() and p.permiso = p_permiso
    )
  )
$$;

-- Acceso efectivo de la sesión, para la app (menú, portal y botones).
create or replace function financiera.permisos_sesion()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not financiera.es_firplak() then jsonb_build_object('es_admin', false, 'perfiles', '[]'::jsonb, 'permisos', '[]'::jsonb)
  else jsonb_build_object(
    'es_admin', financiera.es_admin(),
    'perfiles', coalesce((
      select jsonb_agg(p.nombre order by p.nombre)
      from financiera.usuario_perfiles u join financiera.perfiles p on p.id = u.perfil_id
      where u.email = financiera.correo_sesion()
    ), '[]'::jsonb),
    'permisos', coalesce((
      select jsonb_agg(distinct pp.permiso)
      from financiera.usuario_perfiles u join financiera.perfil_permisos pp on pp.perfil_id = u.perfil_id
      where u.email = financiera.correo_sesion()
    ), '[]'::jsonb)
  ) end
$$;

-- Registra el ingreso (lo llama /auth/callback). Solo cuentas @firplak.com.
create or replace function financiera.registrar_ingreso(p_nombre text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not financiera.es_firplak() then
    return;
  end if;
  insert into financiera.usuarios (email, nombre)
  values (financiera.correo_sesion(), nullif(left(trim(coalesce(p_nombre, '')), 200), ''))
  on conflict (email) do update
    set ultimo_ingreso = now(), nombre = coalesce(excluded.nombre, financiera.usuarios.nombre);
end;
$$;

-- ── Historial por trigger ───────────────────────────────────────────────
-- Desde la app (sesión con correo) el cambio exige el motivo de la transacción;
-- desde el editor SQL (sin sesión) el actor queda como 'sql'.

create or replace function financiera.registrar_cambio_permiso()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor text := coalesce(nullif(financiera.correo_sesion(), ''), 'sql');
  v_motivo text := nullif(current_setting('financiera.motivo_permiso', true), '');
  v_perfil_id bigint;
  v_nombre text;
  v_detalle text;
  v_afectados text[];
begin
  if v_motivo is null and v_actor <> 'sql' then
    raise exception 'Todo cambio de permisos necesita un motivo.';
  end if;

  if tg_table_name = 'administradores' then
    insert into financiera.permisos_historial (accion, email, motivo, actor)
    values (case when tg_op = 'INSERT' then 'dar_admin' else 'quitar_admin' end, coalesce(new.email, old.email), v_motivo, v_actor);

  elsif tg_table_name = 'usuario_perfiles' then
    v_perfil_id := coalesce(new.perfil_id, old.perfil_id);
    select nombre into v_nombre from financiera.perfiles where id = v_perfil_id;
    insert into financiera.permisos_historial (accion, email, perfil_id, perfil_nombre, motivo, actor)
    values (case when tg_op = 'INSERT' then 'asignar_perfil' else 'quitar_perfil' end, coalesce(new.email, old.email), v_perfil_id, v_nombre, v_motivo, v_actor);

  elsif tg_table_name = 'perfil_permisos' then
    v_perfil_id := coalesce(new.perfil_id, old.perfil_id);
    select nombre into v_nombre from financiera.perfiles where id = v_perfil_id;
    select coalesce(array_agg(email order by email), '{}') into v_afectados from financiera.usuario_perfiles where perfil_id = v_perfil_id;
    insert into financiera.permisos_historial (accion, perfil_id, perfil_nombre, permiso, afectados, motivo, actor)
    values (case when tg_op = 'INSERT' then 'agregar_permiso' else 'quitar_permiso' end, v_perfil_id, v_nombre, coalesce(new.permiso, old.permiso), v_afectados, v_motivo, v_actor);

  elsif tg_table_name = 'perfiles' then
    if tg_op = 'UPDATE' then
      if new.nombre is not distinct from old.nombre and new.descripcion is not distinct from old.descripcion then
        return new;
      end if;
      v_detalle := case when new.nombre is distinct from old.nombre then 'Nombre anterior: ' || old.nombre else 'Cambió la descripción' end;
    end if;
    insert into financiera.permisos_historial (accion, perfil_id, perfil_nombre, detalle, motivo, actor)
    values (
      case tg_op when 'INSERT' then 'crear_perfil' when 'UPDATE' then 'editar_perfil' else 'eliminar_perfil' end,
      coalesce(new.id, old.id), coalesce(new.nombre, old.nombre), v_detalle, v_motivo, v_actor
    );
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists administradores_historial on financiera.administradores;
create trigger administradores_historial after insert or delete on financiera.administradores
  for each row execute function financiera.registrar_cambio_permiso();
drop trigger if exists usuario_perfiles_historial on financiera.usuario_perfiles;
create trigger usuario_perfiles_historial after insert or delete on financiera.usuario_perfiles
  for each row execute function financiera.registrar_cambio_permiso();
drop trigger if exists perfil_permisos_historial on financiera.perfil_permisos;
create trigger perfil_permisos_historial after insert or delete on financiera.perfil_permisos
  for each row execute function financiera.registrar_cambio_permiso();
drop trigger if exists perfiles_historial on financiera.perfiles;
create trigger perfiles_historial after insert or update or delete on financiera.perfiles
  for each row execute function financiera.registrar_cambio_permiso();

-- ── Cambios desde la app: una transacción, solo administradores, con motivo ──
-- p_cambios: arreglo de { op, email?, perfil_id?, permiso?, nombre?, descripcion?, permisos?, emails? }
create or replace function financiera.cambiar_permisos(p_motivo text, p_cambios jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cambio jsonb;
  v_email text;
  v_perfil_id bigint;
  v_motivo text := left(regexp_replace(trim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), 500);
begin
  if not financiera.es_admin() then
    raise exception 'Solo un administrador puede cambiar permisos.' using errcode = '42501';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'Escribe el motivo del cambio (mínimo 5 caracteres).';
  end if;
  if jsonb_typeof(p_cambios) is distinct from 'array' or jsonb_array_length(p_cambios) = 0 then
    raise exception 'No hay cambios para guardar.';
  end if;

  perform set_config('financiera.motivo_permiso', v_motivo, true);

  for v_cambio in select value from jsonb_array_elements(p_cambios) loop
    v_email := lower(trim(v_cambio ->> 'email'));
    v_perfil_id := (v_cambio ->> 'perfil_id')::bigint;
    case v_cambio ->> 'op'
      when 'dar_admin' then
        insert into financiera.administradores (email) values (v_email) on conflict do nothing;
      when 'quitar_admin' then
        if v_email = financiera.correo_sesion() then
          raise exception 'No puedes quitarte a ti mismo el rol de administrador.';
        end if;
        delete from financiera.administradores where email = v_email;
      when 'asignar_perfil' then
        insert into financiera.usuario_perfiles (email, perfil_id) values (v_email, v_perfil_id) on conflict do nothing;
      when 'quitar_perfil' then
        delete from financiera.usuario_perfiles where email = v_email and perfil_id = v_perfil_id;
      when 'crear_perfil' then
        insert into financiera.perfiles (nombre, descripcion)
        values (trim(v_cambio ->> 'nombre'), nullif(trim(coalesce(v_cambio ->> 'descripcion', '')), ''))
        returning id into v_perfil_id;
        insert into financiera.perfil_permisos (perfil_id, permiso)
        select v_perfil_id, value from jsonb_array_elements_text(coalesce(v_cambio -> 'permisos', '[]'::jsonb));
        insert into financiera.usuario_perfiles (email, perfil_id)
        select lower(trim(value)), v_perfil_id from jsonb_array_elements_text(coalesce(v_cambio -> 'emails', '[]'::jsonb))
        on conflict do nothing;
      when 'editar_perfil' then
        update financiera.perfiles
        set nombre = trim(v_cambio ->> 'nombre'), descripcion = nullif(trim(coalesce(v_cambio ->> 'descripcion', '')), ''), actualizado_el = now()
        where id = v_perfil_id;
      when 'agregar_permiso' then
        insert into financiera.perfil_permisos (perfil_id, permiso) values (v_perfil_id, v_cambio ->> 'permiso') on conflict do nothing;
      when 'quitar_permiso' then
        delete from financiera.perfil_permisos where perfil_id = v_perfil_id and permiso = v_cambio ->> 'permiso';
      when 'eliminar_perfil' then
        if exists (select 1 from financiera.usuario_perfiles where perfil_id = v_perfil_id) then
          raise exception 'El perfil tiene personas asignadas: quítaselo antes de eliminarlo.';
        end if;
        delete from financiera.perfil_permisos where perfil_id = v_perfil_id;
        delete from financiera.perfiles where id = v_perfil_id;
      else
        raise exception 'Cambio no reconocido: %', v_cambio ->> 'op';
    end case;
  end loop;
end;
$$;

-- ── RLS: lectura solo para administradores (y cada quien ve lo suyo); escritura solo por cambiar_permisos() ──

alter table financiera.usuarios enable row level security;
alter table financiera.administradores enable row level security;
alter table financiera.perfiles enable row level security;
alter table financiera.perfil_permisos enable row level security;
alter table financiera.usuario_perfiles enable row level security;
alter table financiera.permisos_historial enable row level security;

drop policy if exists "admin lee usuarios" on financiera.usuarios;
create policy "admin lee usuarios" on financiera.usuarios for select to authenticated using ((select financiera.es_admin()));
drop policy if exists "admin lee administradores" on financiera.administradores;
create policy "admin lee administradores" on financiera.administradores for select to authenticated using ((select financiera.es_admin()));
drop policy if exists "admin lee perfiles" on financiera.perfiles;
create policy "admin lee perfiles" on financiera.perfiles for select to authenticated using ((select financiera.es_admin()));
drop policy if exists "admin lee permisos de perfiles" on financiera.perfil_permisos;
create policy "admin lee permisos de perfiles" on financiera.perfil_permisos for select to authenticated using ((select financiera.es_admin()));
drop policy if exists "admin o el mismo lee asignaciones" on financiera.usuario_perfiles;
create policy "admin o el mismo lee asignaciones" on financiera.usuario_perfiles for select to authenticated
  using (email = (select financiera.correo_sesion()) or (select financiera.es_admin()));
drop policy if exists "admin lee historial de permisos" on financiera.permisos_historial;
create policy "admin lee historial de permisos" on financiera.permisos_historial for select to authenticated using ((select financiera.es_admin()));

revoke all on financiera.usuarios, financiera.administradores, financiera.perfiles, financiera.perfil_permisos,
  financiera.usuario_perfiles, financiera.permisos_historial from anon, authenticated;
grant select on financiera.usuarios, financiera.administradores, financiera.perfiles, financiera.perfil_permisos,
  financiera.usuario_perfiles, financiera.permisos_historial to authenticated;

revoke all on function financiera.es_admin(), financiera.tiene_permiso(text), financiera.permisos_sesion(),
  financiera.registrar_ingreso(text), financiera.cambiar_permisos(text, jsonb), financiera.registrar_cambio_permiso() from public, anon;
grant execute on function financiera.es_admin(), financiera.tiene_permiso(text), financiera.permisos_sesion(),
  financiera.registrar_ingreso(text), financiera.cambiar_permisos(text, jsonb) to authenticated;

-- ── Datos iniciales ─────────────────────────────────────────────────────
-- Perfiles sugeridos, sin personas: el administrador los asigna (o los cambia) desde /admin/permisos.

insert into financiera.perfiles (nombre, descripcion) values
  ('Consulta general', 'Consulta todos los módulos, sin editar.'),
  ('Cuentas por pagar', 'Prepara la carga diaria a Libera: CUFE, archivo de carga y confirmación.'),
  ('Coordinación financiera', 'Prepara cargas y administra los proveedores que se revisan.')
on conflict do nothing;

insert into financiera.perfil_permisos (perfil_id, permiso)
select p.id, x.permiso
from financiera.perfiles p
join (values
  ('Consulta general', 'conciliacion-libera.consultar'),
  ('Cuentas por pagar', 'conciliacion-libera.consultar'),
  ('Cuentas por pagar', 'conciliacion-libera.preparar'),
  ('Coordinación financiera', 'conciliacion-libera.consultar'),
  ('Coordinación financiera', 'conciliacion-libera.preparar'),
  ('Coordinación financiera', 'conciliacion-libera.configurar')
) as x (perfil, permiso) on x.perfil = p.nombre
on conflict do nothing;

-- El primer administrador se agrega desde el editor SQL (sin sesión el actor queda 'sql'):
--   insert into financiera.administradores (email) values ('<correo>@firplak.com');
--
-- Configuración en el panel de Supabase (proyecto Servicios y comercial):
--   1. Project Settings › Data API › Exposed schemas: agregar financiera (sin quitar los existentes).
--   2. Authentication › Sign In / Providers › Azure: habilitar (app de Entra de Financiera).
--   3. Authentication › URL Configuration › Redirect URLs: http://localhost:3030/auth/callback y la URL de producción.
--
-- Rollback (solo lo de esta app):
--   drop schema financiera cascade;
