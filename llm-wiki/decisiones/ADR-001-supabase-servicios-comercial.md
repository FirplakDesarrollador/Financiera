---
status: aceptada (migraciones aplicadas el 2026-12-17)
updated: 2026-12-17
sources:
  - ../../supabase/migrations/20261217_financiera_base.sql
  - ../../src/lib/supabase/
  - ../../src/proxy.ts
---

# ADR-001: datos y login en Supabase «Servicios y comercial», schema `financiera`

## Contexto

La base de la app es la de Logística, que usa el proyecto Manufactura con schema `logistica`. El desarrollador indicó (2026-12-17) que **Financiera va en el proyecto «Servicios y comercial»** (`lnphhmowklqiomownurw`). En la organización también existe un proyecto «Financiera y Gerencia»; no se usa por esa indicación.

Revisión de solo lectura del proyecto (2026-12-17):

- Ya existe un schema **`"Financiera"` (con mayúscula) vacío** (0 tablas).
- Ningún usuario ha entrado con Microsoft (Azure) en el proyecto; hay usuarios de varios dominios además de @firplak.com.

## Decisión

- Schema propio **`financiera`** en minúscula. Un nombre con mayúscula obliga a comillas en todo SQL y en la Data API. **Pendiente del desarrollador:** decidir si se elimina el schema `"Financiera"` vacío (no lo toca ninguna migración).
- Tablas con prefijo por módulo (`libera_…`).
- Login: Supabase Auth con Microsoft 365 (Azure), solo @firplak.com en tres capas: `/auth/callback`, `src/proxy.ts` y RLS (`financiera.es_firplak()` dentro de `tiene_permiso()`). Necesario porque el proyecto tiene usuarios de otros dominios.

## Configuración en el panel (proyecto Servicios y comercial)

1. *Project Settings › Data API › Exposed schemas*: agregar `financiera` sin quitar los existentes.
2. *Authentication › Sign In / Providers › Azure*: habilitar con una app de Entra **nueva, dedicada al proyecto de Supabase** y llamada «Firplak – Servicios y comercial (Supabase)», no «Financiera» (2026-12-17: no se reutiliza la de Logística ni la de otra app). Supabase admite una sola app de Azure por proyecto, así que esta será la de toda app de Servicios y comercial que use Microsoft. La de Logística no sirve: es un cliente público sin secreto para scripts de SharePoint y pertenece a otro proyecto; en Entra agregar la URI `https://lnphhmowklqiomownurw.supabase.co/auth/v1/callback`.
3. *Authentication › URL Configuration › Redirect URLs*: `http://localhost:3030/auth/callback` y la URL de producción.

Habilitar Azure no cambia el login por correo de las otras apps del proyecto.

## Rollback

`drop schema financiera cascade;` y quitar `financiera` de *Exposed schemas*.
