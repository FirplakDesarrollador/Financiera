-- Envío automático del archivo de carga a Libera (robot asistido). Requiere 20261217_financiera_conciliacion_libera.sql.
-- Flujo: «Generar archivo» crea la carga y arranca el robot (Playwright + Edge visible). Libera tiene reCAPTCHA en el inicio
-- de sesión: el robot escribe usuario y clave y una persona marca «No soy un robot»; no se salta. El robot sube el archivo,
-- marca «Facturas y Notas Crédito» / «Facturas con valor Positivo y Notas Crédito con valor Negativo», da Continuar,
-- verifica que Libera muestre la misma cantidad de facturas y da Enviar. Cada intento queda en libera_envios con su
-- evidencia (archivo subido y capturas) en el bucket privado «financiera-libera».
-- Ficha del proceso: llm-wiki/procesos/conciliacion-libera.md

create table if not exists financiera.libera_envios (
  id bigint generated always as identity primary key,
  carga_id bigint not null references financiera.libera_cargas (id),
  intento smallint not null,
  estado text not null default 'en_proceso'
    check (estado in ('en_proceso', 'esperando_ingreso', 'enviada', 'revisar', 'error')),
  paso text check (paso is null or length(paso) <= 200),
  mensaje text check (mensaje is null or length(mensaje) <= 2000),
  cantidad_libera integer,                       -- «Cantidad Facturas» que mostró Libera antes de enviar
  archivos jsonb not null default '[]'::jsonb,   -- rutas en el bucket financiera-libera (archivo y capturas)
  iniciado_por text not null default coalesce(nullif(financiera.correo_sesion(), ''), 'sql'),
  iniciado_el timestamptz not null default now(),
  actualizado_el timestamptz not null default now(),
  terminado_el timestamptz,
  unique (carga_id, intento)
);
create index if not exists libera_envios_carga_idx on financiera.libera_envios (carga_id, intento desc);

-- Inicia un intento de envío. Solo cargas «generada» y sin otro envío en curso (los que llevan más de 15 minutos
-- sin avanzar se dan por caídos).
create or replace function financiera.libera_iniciar_envio(p_carga bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_intento smallint;
begin
  perform financiera.libera_exigir_preparar();
  perform 1 from financiera.libera_cargas where id = p_carga and estado = 'generada' for update;
  if not found then
    raise exception 'La carga no existe o ya fue confirmada o anulada.';
  end if;
  if exists (select 1 from financiera.libera_envios where carga_id = p_carga and estado in ('en_proceso', 'esperando_ingreso')
             and actualizado_el > now() - interval '15 minutes') then
    raise exception 'Ya hay un envío a Libera en curso para esta carga.';
  end if;
  update financiera.libera_envios set estado = 'error', mensaje = 'Se interrumpió sin terminar.', terminado_el = now(), actualizado_el = now()
  where carga_id = p_carga and estado in ('en_proceso', 'esperando_ingreso');
  select coalesce(max(intento), 0) + 1 into v_intento from financiera.libera_envios where carga_id = p_carga;
  insert into financiera.libera_envios (carga_id, intento, paso) values (p_carga, v_intento, 'Abriendo Libera')
  returning id into v_id;
  return v_id;
end;
$$;

-- Avance o resultado de un intento. «enviada» confirma la carga (sus facturas dejan de estar pendientes).
create or replace function financiera.libera_actualizar_envio(
  p_envio bigint, p_estado text, p_paso text, p_mensaje text, p_cantidad integer, p_archivos jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_carga bigint;
  v_intento smallint;
  v_final boolean := p_estado in ('enviada', 'revisar', 'error');
begin
  perform financiera.libera_exigir_preparar();
  if p_estado not in ('en_proceso', 'esperando_ingreso', 'enviada', 'revisar', 'error') then
    raise exception 'Estado de envío no válido.';
  end if;
  update financiera.libera_envios
  set estado = p_estado,
      paso = coalesce(left(p_paso, 200), paso),
      mensaje = coalesce(left(p_mensaje, 2000), mensaje),
      cantidad_libera = coalesce(p_cantidad, cantidad_libera),
      archivos = case when p_archivos is null then archivos else archivos || p_archivos end,
      actualizado_el = now(),
      terminado_el = case when v_final then now() else null end
  where id = p_envio and estado in ('en_proceso', 'esperando_ingreso')
  returning carga_id, intento into v_carga, v_intento;
  if not found then
    raise exception 'El envío no existe o ya terminó.';
  end if;

  if v_final then
    insert into financiera.libera_eventos (entidad, clave, accion, detalle, actor)
    values ('carga', v_carga::text, 'envio_' || p_estado,
      jsonb_build_object('intento', v_intento, 'mensaje', left(p_mensaje, 300), 'cantidad_libera', p_cantidad),
      coalesce(nullif(financiera.correo_sesion(), ''), 'sql'));
  end if;
  if p_estado = 'enviada' then
    update financiera.libera_cargas
    set estado = 'confirmada', cerrada_por = financiera.correo_sesion(), cerrada_el = now(),
        observacion = format('Subida a Libera automáticamente (envío #%s).', v_intento)
    where id = v_carga and estado = 'generada';
    update financiera.libera_facturas set estado = 'confirmada' where carga_id = v_carga;
  end if;
end;
$$;

alter table financiera.libera_envios enable row level security;
drop policy if exists "consulta envios" on financiera.libera_envios;
create policy "consulta envios" on financiera.libera_envios for select to authenticated
  using ((select financiera.tiene_permiso('conciliacion-libera.consultar')));
revoke all on financiera.libera_envios from anon, authenticated;
grant select on financiera.libera_envios to authenticated;
revoke all on function financiera.libera_iniciar_envio(bigint), financiera.libera_actualizar_envio(bigint, text, text, text, integer, jsonb) from public, anon;
grant execute on function financiera.libera_iniciar_envio(bigint), financiera.libera_actualizar_envio(bigint, text, text, text, integer, jsonb) to authenticated;

-- Evidencia (archivo subido y capturas de pantalla): bucket privado. Leer con «consultar», subir con «preparar».
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('financiera-libera', 'financiera-libera', false, 10485760,
  array['image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;
drop policy if exists "financiera libera lee evidencia" on storage.objects;
create policy "financiera libera lee evidencia" on storage.objects for select to authenticated
  using (bucket_id = 'financiera-libera' and (select financiera.tiene_permiso('conciliacion-libera.consultar')));
drop policy if exists "financiera libera sube evidencia" on storage.objects;
create policy "financiera libera sube evidencia" on storage.objects for insert to authenticated
  with check (bucket_id = 'financiera-libera' and (storage.foldername(name))[1] = 'cargas'
    and (select financiera.tiene_permiso('conciliacion-libera.preparar')));

-- Rollback:
--   drop policy if exists "financiera libera lee evidencia" on storage.objects;
--   drop policy if exists "financiera libera sube evidencia" on storage.objects;
--   drop function if exists financiera.libera_iniciar_envio(bigint), financiera.libera_actualizar_envio(bigint, text, text, text, integer, jsonb);
--   drop table if exists financiera.libera_envios;
--   (el bucket se borra desde el panel, después de vaciarlo)
