# Instrucciones para agentes de IA

App de Financiera Firplak: automatiza procesos manuales del área (el primero: conciliación de facturas de proveedores SAP → Libera). Misma base que la app de Logística (`Desktop/Logistica`): Next.js 16, Supabase proyecto **Servicios y comercial** (`lnphhmowklqiomownurw`) con schema propio **`financiera`**, login Microsoft 365 solo @firplak.com y permisos por perfil (ver `llm-wiki/decisiones/`). Toda tabla nueva va en `supabase/migrations/` y con RLS.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Git y ramas

- Mismo esquema que Logística: se trabaja en la rama `Milton` y el desarrollador hace los merge (Milton → Dev → main). Nunca hacer merge, push a `Dev` o `main`, ni crear pull requests por cuenta propia.
- No se versionan `.env*` (salvo `.env.example`), `excels-origen/`, `data/`, `.cache/` ni `logs/`.

## Antes de trabajar

1. Lee [`llm-wiki/index.md`](llm-wiki/index.md) y abre solo las páginas relacionadas con la tarea.
2. **Para leer SAP**, usa la skill [`sap-service-layer-lectura`](.claude/skills/sap-service-layer-lectura/SKILL.md): Service Layer, solo lectura. No se escriben consultas SQL nuevas contra SAP.
3. **Para cualquier pantalla**, aplica el agente [`disenador-firplak`](.claude/agents/disenador-firplak.md) y el [manual de identidad web](docs/manual-identidad-web.md).
4. Comprueba el código real antes de afirmar que algo existe.
5. **Seguridad:** aplica la skill de usuario `desarrollo-seguro-firplak` (estándar de la empresa) en login, permisos, RLS, llaves, secretos, integraciones e importaciones, y corre su revisor de secretos antes de cualquier commit: `node ~/.claude/skills/desarrollo-seguro-firplak/scripts/revisar-secretos.mjs .`

## Reglas

- Nada de datos, KPIs, metas ni tendencias inventadas.
- Sin datos personales, NIT ni valores de facturas en la wiki.
- Documentación en español; nombres de código conservan su forma.
- Toda decisión que cambie comportamiento va a la ficha del proceso y a `llm-wiki/log.md`.
- Verificación: `npm run lint` y `npm run build` sin errores.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
