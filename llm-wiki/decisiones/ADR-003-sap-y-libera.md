---
status: propuesta
updated: 2026-12-17
sources:
  - ../../src/lib/conciliacion-libera/sap.ts
  - ../../src/lib/conciliacion-libera/excel.ts
---

# ADR-003: SAP por Service Layer y archivo de carga en lugar de integración con Libera

## Contexto

La propuesta inicial planteaba consultar SAP con SQL Server (OPCH, OCRD, etc.), un motor en Python/FastAPI y la interfaz en FlutterFlow o React. La base de Logística ya resolvió esto de otra forma, alineada con la decisión de la Dirección del 2026-12-09 (Vibeworkflow: «Migrar consultas SQL a Service Layer y Supabase»).

## Decisión

1. **SAP por Service Layer, solo lectura** (`PurchaseInvoices`, `BusinessPartners`), con el cliente de Logística. No se escriben consultas SQL contra SAP ni se modifica SAP.
2. **Todo en Next.js** (Server Components y Server Actions), sin Python ni FastAPI: un solo stack igual al de Logística.
3. **Libera sin integración por ahora**: la app genera el mismo Excel que hoy se sube a mano y registra la carga; la confirmación la hace una persona. «Cargada» = carga confirmada en la app. Cuando se conozca si Libera tiene exportación o API, se agrega la conciliación contra Libera.
4. **CUFE**: se registra en la app con validación (96 hexadecimales, sin duplicados). Si SAP tiene un campo de usuario con el CUFE, se activa con `SAP_CAMPO_CUFE`. No se usa IA para extraerlo: es un dato que debe ser exacto.

## Consecuencias

- Lo cargado en Libera por fuera de la app no se detecta hasta tener exportación o API de Libera.
- El primer uso requiere confirmar que el servidor llega a Service Layer (mismo requisito que Logística).
