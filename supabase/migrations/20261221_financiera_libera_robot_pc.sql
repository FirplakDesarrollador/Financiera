-- Robot de Libera en el PC (la app corre en Vercel). Requiere 20261218_financiera_libera_envios.sql.
-- En Vercel no hay Edge visible para el reCAPTCHA de Libera: el envío queda «en_cola» y un programa local del PC
-- (scripts/robot-libera-pc.mjs) lo toma por la API /api/robot-libera, que valida LIBERA_ROBOT_TOKEN y llama estas
-- funciones con la clave de servicio. Las credenciales de Libera viven solo en ese PC.
-- Ficha del proceso: llm-wiki/procesos/conciliacion-libera.md, sección 6d.

alter table financiera.libera_envios drop constraint if exists libera_envios_estado_check;
alter table financiera.libera_envios add constraint libera_envios_estado_check
  check (estado in ('en_cola', 'en_proceso', 'esperando_ingreso', 'enviada', 'revisar', 'error'));
alter table financiera.libera_envios add column if not exists modo text not null default 'servidor'
  check (modo in ('servidor', 'pc'));
alter table financiera.libera_envios add column if not exists tomado_el timestamptz;
comment on column financiera.libera_envios.modo is 'servidor: el robot corre donde corre la app; pc: lo toma el programa local del PC (app en Vercel).';

-- Inicia un intento. p_modo «pc» lo deja en cola para el programa del PC. Un envío sin avanzar en 15 minutos se da
-- por caído (también uno en cola que ningún PC tomó).
drop function if exists financiera.libera_iniciar_envio(bigint);
create or replace function financiera.libera_iniciar_envio(p_carga bigint, p_modo text default 'servidor')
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
  if p_modo not in ('servidor', 'pc') then
    raise exception 'Modo de envío no válido.';
  end if;
  perform 1 from financiera.libera_cargas where id = p_carga and estado = 'generada' for update;
  if not found then
    raise exception 'La carga no existe o ya fue confirmada o anulada.';
  end if;
  if exists (select 1 from financiera.libera_envios where carga_id = p_carga and estado in ('en_cola', 'en_proceso', 'esperando_ingreso')
             and actualizado_el > now() - interval '15 minutes') then
    raise exception 'Ya hay un envío a Libera en curso para esta carga.';
  end if;
  update financiera.libera_envios
  set estado = 'error', terminado_el = now(), actualizado_el = now(),
      mensaje = case when estado = 'en_cola' then 'Ningún PC con el robot de Libera tomó el envío.' else 'Se interrumpió sin terminar.' end
  where carga_id = p_carga and estado in ('en_cola', 'en_proceso', 'esperando_ingreso');
  select coalesce(max(intento), 0) + 1 into v_intento from financiera.libera_envios where carga_id = p_carga;
  insert into financiera.libera_envios (carga_id, intento, modo, estado, paso)
  values (p_carga, v_intento, p_modo,
    case when p_modo = 'pc' then 'en_cola' else 'en_proceso' end,
    case when p_modo = 'pc' then 'Esperando que el robot de Libera del PC tome el envío' else 'Abriendo Libera' end)
  returning id into v_id;
  return v_id;
end;
$$;

-- Programa del PC: toma el envío en cola más antiguo (de los últimos 15 minutos) con las filas de su carga.
-- Devuelve null si no hay nada. Solo la clave de servicio (API con LIBERA_ROBOT_TOKEN).
create or replace function financiera.libera_robot_tomar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_envio financiera.libera_envios%rowtype;
  v_archivo text;
  v_filas jsonb;
begin
  update financiera.libera_envios
  set estado = 'error', mensaje = 'Ningún PC con el robot de Libera tomó el envío.', terminado_el = now(), actualizado_el = now()
  where estado = 'en_cola' and actualizado_el <= now() - interval '15 minutes';

  select * into v_envio from financiera.libera_envios
  where estado = 'en_cola' and modo = 'pc'
  order by id
  limit 1
  for update skip locked;
  if not found then
    return null;
  end if;

  select archivo into v_archivo from financiera.libera_cargas where id = v_envio.carga_id and estado = 'generada';
  if v_archivo is null then
    update financiera.libera_envios
    set estado = 'error', mensaje = 'La carga ya fue confirmada o anulada.', terminado_el = now(), actualizado_el = now()
    where id = v_envio.id;
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'docEntry', f.doc_entry, 'orden', f.orden, 'docNum', f.doc_num, 'codigoProveedor', f.codigo_proveedor,
      'factura', f.factura, 'nit', f.nit, 'proveedor', f.proveedor, 'valorNeto', f.valor_neto,
      'fechaDocumento', f.fecha_documento, 'fechaVencimiento', f.fecha_vencimiento, 'cufe', f.cufe) order by f.orden), '[]'::jsonb)
  into v_filas
  from financiera.libera_carga_facturas f where f.carga_id = v_envio.carga_id;

  update financiera.libera_envios
  set estado = 'en_proceso', paso = 'El robot del PC tomó el envío', tomado_el = now(), actualizado_el = now()
  where id = v_envio.id;

  return jsonb_build_object('envio', v_envio.id, 'carga', v_envio.carga_id, 'intento', v_envio.intento,
    'archivo', v_archivo, 'filas', v_filas);
end;
$$;

-- Programa del PC: avance o resultado de un envío que tomó. Igual que libera_actualizar_envio, pero solo para envíos
-- en modo «pc» y con el correo de quien inició el envío como actor (no hay sesión de usuario).
create or replace function financiera.libera_robot_actualizar(
  p_envio bigint, p_estado text, p_paso text, p_mensaje text, p_cantidad integer, p_archivos jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_carga bigint;
  v_intento smallint;
  v_actor text;
  v_final boolean := p_estado in ('enviada', 'revisar', 'error');
begin
  if p_estado not in ('en_proceso', 'esperando_ingreso', 'enviada', 'revisar', 'error') then
    raise exception 'Estado de envío no válido.';
  end if;
  if p_archivos is not null and jsonb_typeof(p_archivos) <> 'array' then
    raise exception 'Archivos no válidos.';
  end if;
  update financiera.libera_envios
  set estado = p_estado,
      paso = coalesce(left(p_paso, 200), paso),
      mensaje = coalesce(left(p_mensaje, 2000), mensaje),
      cantidad_libera = coalesce(p_cantidad, cantidad_libera),
      archivos = case when p_archivos is null then archivos else archivos || p_archivos end,
      actualizado_el = now(),
      terminado_el = case when v_final then now() else null end
  where id = p_envio and modo = 'pc' and estado in ('en_proceso', 'esperando_ingreso')
  returning carga_id, intento, iniciado_por into v_carga, v_intento, v_actor;
  if not found then
    raise exception 'El envío no existe, no es del robot del PC o ya terminó.';
  end if;

  if v_final then
    insert into financiera.libera_eventos (entidad, clave, accion, detalle, actor)
    values ('carga', v_carga::text, 'envio_' || p_estado,
      jsonb_build_object('intento', v_intento, 'mensaje', left(p_mensaje, 300), 'cantidad_libera', p_cantidad, 'robot', 'pc'),
      v_actor);
  end if;
  if p_estado = 'enviada' then
    update financiera.libera_cargas
    set estado = 'confirmada', cerrada_por = v_actor, cerrada_el = now(),
        observacion = format('Subida a Libera automáticamente por el robot del PC (envío #%s).', v_intento)
    where id = v_carga and estado = 'generada';
    update financiera.libera_facturas set estado = 'confirmada' where carga_id = v_carga;
  end if;
end;
$$;

revoke all on function financiera.libera_iniciar_envio(bigint, text) from public, anon;
grant execute on function financiera.libera_iniciar_envio(bigint, text) to authenticated;
revoke all on function financiera.libera_robot_tomar(), financiera.libera_robot_actualizar(bigint, text, text, text, integer, jsonb)
  from public, anon, authenticated;
grant execute on function financiera.libera_robot_tomar(), financiera.libera_robot_actualizar(bigint, text, text, text, integer, jsonb)
  to service_role;

-- Rollback:
--   drop function if exists financiera.libera_robot_tomar(), financiera.libera_robot_actualizar(bigint, text, text, text, integer, jsonb);
--   drop function if exists financiera.libera_iniciar_envio(bigint, text);
--   (volver a crear libera_iniciar_envio(bigint) desde 20261218_financiera_libera_envios.sql)
--   alter table financiera.libera_envios drop column if exists tomado_el, drop column if exists modo;
--   (restaurar el check de estado sin 'en_cola', después de pasar esos envíos a 'error')
