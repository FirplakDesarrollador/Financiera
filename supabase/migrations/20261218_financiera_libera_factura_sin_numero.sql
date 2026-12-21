-- Facturas de SAP sin número de factura del proveedor (NumAtCard vacío).
-- Antes: libera_facturas exigía factura de 1 a 100 caracteres, así que no se podía descartar ni registrar el CUFE de una
-- factura sin número («No pudimos guardar el cambio»). Ahora se permite guardarla vacía (refleja SAP tal cual), pero
-- libera_generar_carga la rechaza: el archivo de Libera necesita la columna FACTURA.
alter table financiera.libera_facturas drop constraint if exists libera_facturas_factura_check;
alter table financiera.libera_facturas add constraint libera_facturas_factura_check check (length(factura) <= 100);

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
    if coalesce(trim(v_f ->> 'factura'), '') = '' then
      raise exception 'La factura SAP % no tiene número de factura del proveedor: complétalo en SAP antes de cargarla.', coalesce(v_f ->> 'doc_num', v_doc::text);
    end if;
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
