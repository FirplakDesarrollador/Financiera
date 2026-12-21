---
status: active
updated: 2026-12-17
sources:
  - ../package.json
  - ../src/
---

# Arquitectura

## Stack (igual que Logística)

| Pieza | Elección | Origen |
|---|---|---|
| Framework | Next.js 16 (App Router, `src/`, `proxy.ts`) + React 19 + TypeScript | Logística |
| Estilos | CSS con tokens (`globals.css`) + hojas por área en `src/app/styles/` | Logística (manual de identidad de IndicadoresFirplak) |
| Iconos | lucide-react | Logística |
| Excel | SheetJS (`xlsx` 0.20.3 desde el CDN oficial) | Logística |
| Datos | Supabase, proyecto **Servicios y comercial**, schema `financiera` | ADR-001 |
| Login | Supabase Auth + Microsoft 365, solo @firplak.com | Logística |
| Permisos | Perfiles con permisos `<módulo>.<acción>` | ADR-002 (copia de Logística) |
| SAP | Service Layer, solo lectura, con certificate pinning | ADR-003 (cliente copiado de Logística) |
| Puerto local | 3030 (Logística usa 3020) | — |

## Carpetas

```text
src/app/                 login, portal, /admin/permisos, módulos y estilos
src/app/<slug>/          páginas del módulo, acciones.ts (Server Actions)
src/app/api/<slug>/      descargas (p. ej. Excel de una carga)
src/components/          AppShell, ModuloShell, formulario, datos y componentes por módulo
src/lib/auth/            sesión, dominio, permisos (catálogo en permisos.ts)
src/lib/sap/             cliente de Service Layer (solo GET)
src/lib/supabase/        clientes (sesión del usuario; servicio solo para procesos sin usuario)
src/lib/<slug>/          tipos, reglas, lectura de SAP y de Supabase
supabase/migrations/     SQL en orden de fecha
scripts/                 probar SAP, perfilador de Excel, carga inicial de proveedores
excels-origen/, data/    archivos de origen y derivados (no versionados)
llm-wiki/                esta wiki
.claude/                 agentes y skills (copiados de Logística y adaptados)
```

## Lo que se copió de Logística y lo que no

- **Copiado y renombrado** (`logistica` → `financiera`): auth, proxy, clientes de Supabase, cliente de SAP, AppShell/ModuloShell, componentes de formulario y datos, administración de permisos, estilos, marca y manual de identidad, agentes y skills, scripts del perfilador.
- **No copiado:** módulos de Logística (razones, VAB MP, entregas, picking), escritura en SAP (`src/lib/sap/escritura.ts`), Recharts (todavía sin gráficos), motor de correos.
- **Cambiado:** el proxy no tiene rutas públicas (Logística tenía la página del proveedor y el motor de entregas).
