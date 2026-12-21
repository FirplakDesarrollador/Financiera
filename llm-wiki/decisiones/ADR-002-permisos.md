---
status: propuesta
updated: 2026-12-17
sources:
  - ../../supabase/migrations/20261217_financiera_base.sql
  - ../../src/lib/auth/permisos.ts
---

# ADR-002: permisos por perfil y acción

Mismo modelo que Logística (su ADR-003), copiado al schema `financiera`:

- Permiso = `<módulo>.<acción>`; catálogo en `src/lib/auth/permisos.ts`.
- Perfiles agrupan permisos; una persona puede tener varios. Administradores tienen todo y gestionan en `/admin/permisos`.
- Todo cambio exige motivo; historial por triggers (`financiera.permisos_historial`).
- La base es la fuente de verdad (`financiera.tiene_permiso()` en RLS y en las funciones del módulo).

Permisos de la conciliación SAP – Libera: `conciliacion-libera.consultar`, `.preparar` (CUFE, generar, confirmar/anular cargas) y `.configurar` (proveedores).

Perfiles sugeridos (sin personas): Consulta general, Cuentas por pagar, Coordinación financiera. El primer administrador se agrega por SQL.

Diferencia con Logística: aquí la migración aplica las políticas por permiso desde el principio (Logística lo hizo en dos pasos porque ya tenía usuarios).
