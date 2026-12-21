---
status: active
updated: 2026-12-17
---

# Vibeworkflow (entorno FIRPLAK)

Consultado en modo lectura el 2026-12-17. No se ha creado ni modificado nada en Vibeworkflow.

| Elemento | Tipo | Relación con esta app |
|---|---|---|
| Área «Contabilidad y finanzas» | área | Área de los flujos de Financiera |
| «Finanzas FIRPLAK» | macroflujo | Macroflujo del área (egresos, tesorería, control) |
| «Gestión y Aprobación de Facturas de Proveedores» | flujo estándar | Ciclo de cuentas por pagar: recepción en Facture/correo, validación DIAN/CUFE, registro en SAP. **La conciliación con Libera no aparece**: es el hueco que cubre este módulo |
| «Extraer CUFE de las facturas electrónicas de plataforma de facture» | tarjeta solución (en ese flujo) | Antecedente directo de la obtención automática del CUFE |
| «Recibir facturas electrónicas en plataforma facture» | tarjeta acción | Origen de la factura y su CUFE |
| «Migrar consultas SQL a Service Layer y Supabase» | decisión de la Dirección (2026-12-09) | Base de ADR-003 |

**Pendiente (con aprobación del desarrollador):** documentar en Vibeworkflow el proceso de carga a Libera (acciones y la solución «Conciliación SAP – Libera») dentro del flujo de facturas de proveedores. Las credenciales que aparezcan en tarjetas no se copian al repositorio.
