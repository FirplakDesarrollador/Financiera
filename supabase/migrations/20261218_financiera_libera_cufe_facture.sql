-- Nuevo origen del CUFE: «facture». La app lee el CUFE de la tabla Registro_Facturas del Supabase de Contabilidad
-- (proyecto «Visitantes y proveedores», organización «Otros desarrollos»), que Contabilidad sincroniza desde Facture.
-- Cruce por NIT + número de factura. Ficha: llm-wiki/procesos/conciliacion-libera.md
alter table financiera.libera_facturas drop constraint if exists libera_facturas_cufe_origen_check;
alter table financiera.libera_facturas add constraint libera_facturas_cufe_origen_check
  check (cufe_origen is null or cufe_origen in ('sap', 'xml', 'correo', 'manual', 'facture'));
alter table financiera.libera_proveedores drop constraint if exists libera_proveedores_origen_cufe_check;
alter table financiera.libera_proveedores add constraint libera_proveedores_origen_cufe_check
  check (origen_cufe in ('sap', 'xml', 'correo', 'manual', 'facture'));
