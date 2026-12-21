-- Envíos a Libera: sin evidencia en Supabase (desarrollador, 2026-12-18). El robot ya no toma capturas y la copia del
-- archivo de carga va a SharePoint (TESORERIA/CONFIRMING/Archivos carga facturas). libera_envios.archivos guarda solo
-- el enlace de SharePoint. El bucket «financiera-libera» se vació y se eliminó por la API de Storage.
drop policy if exists "financiera libera lee evidencia" on storage.objects;
drop policy if exists "financiera libera sube evidencia" on storage.objects;
comment on column financiera.libera_envios.archivos is 'Copia del archivo de carga en SharePoint: [{ruta: URL de SharePoint, nombre}]. Sin capturas.';
