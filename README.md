# Financiera Firplak

Plataforma web para automatizar procesos manuales del área Financiera, con la identidad visual Firplak. Primer módulo: **Conciliación SAP – Libera** (antes «SAFL»): detecta las facturas de proveedores que faltan por cargar en Libera, valida el CUFE y genera el archivo de carga del día.

## Ejecutar

```bash
npm install
npm run dev
```

Copia `.env.example` a `.env.local` y completa los valores. Abre [http://localhost:3030](http://localhost:3030) e ingresa con tu cuenta de Microsoft 365 (solo correos @firplak.com).

Datos en Supabase, proyecto **Servicios y comercial**, schema `financiera`: ver [ADR-001](llm-wiki/decisiones/ADR-001-supabase-servicios-comercial.md). Las migraciones de `supabase/migrations/` se aplican en orden.

Prueba de conexión con SAP: `npm run sap:probar`.

El proceso, las decisiones y lo pendiente viven en [`llm-wiki/`](llm-wiki/index.md).
