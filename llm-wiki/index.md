---
status: active
updated: 2026-12-17
sources:
  - ../README.md
  - ../package.json
---

# Índice de la wiki de Financiera

## Propósito

Plataforma web del área Financiera de Firplak para automatizar procesos manuales. Se construyó el 2026-12-17 sobre la misma base que la app de Logística (`Desktop/Logistica`): Next.js 16, Supabase con schema propio, Microsoft 365 solo @firplak.com, permisos por perfil y lectura de SAP por Service Layer.

## Mapa del sistema

```text
SAP Business One (Service Layer, solo lectura) ──┐
                                                  ▼
Next.js 16 (Server Components y Server Actions) ── src/app/<slug>/
                                                  ▲
Supabase · Servicios y comercial · schema financiera (RLS por permiso)
```

## Procesos

| Proceso | Slug | Fase | Estado |
|---|---|---|---|
| [Conciliación SAP – Libera](procesos/conciliacion-libera.md) | `conciliacion-libera` | 4 (módulo construido; falta conectar y validar) | en-desarrollo |

## Arquitectura y decisiones

- [Arquitectura](arquitectura.md): stack, carpetas y qué se tomó de Logística.
- [ADR-001: Supabase Servicios y comercial, schema financiera](decisiones/ADR-001-supabase-servicios-comercial.md).
- [ADR-002: permisos por perfil y acción](decisiones/ADR-002-permisos.md).
- [ADR-003: SAP por Service Layer y archivo de carga en vez de integración con Libera](decisiones/ADR-003-sap-y-libera.md).
- [Vibeworkflow](vibeworkflow.md): flujos y tarjetas relacionadas.
- [Log](log.md): bitácora.

## Migración de Excel (heredado de Logística)

- [Playbook de migración](playbook-migracion.md) y [lecciones](lecciones.md).

## Diseño

- [Manual de identidad web](../docs/manual-identidad-web.md) y el agente [`disenador-firplak`](../.claude/agents/disenador-firplak.md).

## Agentes y skills

| Pieza | Para qué |
|---|---|
| [`migrador-excel`](../.claude/agents/migrador-excel.md) | Migra Excel del área y mantiene esta wiki. |
| [`disenador-firplak`](../.claude/agents/disenador-firplak.md) | Diseña y audita pantallas con la identidad Firplak. |
| [`migrar-excel`](../.claude/skills/migrar-excel/SKILL.md) | Fases fijas de una migración de Excel. |
| [`crear-modulo`](../.claude/skills/crear-modulo/SKILL.md) | Construcción de la pantalla de un módulo. |
| [`sap-service-layer-lectura`](../.claude/skills/sap-service-layer-lectura/SKILL.md) | Leer SAP (facturas de proveedor, socios de negocio). |
| [`sap-service-layer-escritura`](../.claude/skills/sap-service-layer-escritura/SKILL.md) | Reglas si algún día se aprueba escribir en SAP (hoy ninguna operación). |
