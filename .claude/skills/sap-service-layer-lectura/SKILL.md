---
name: sap-service-layer-lectura
description: Lee datos de SAP Business One (base Firplak_SA) por Service Layer, solo lectura, desde el servidor de la app de Financiera. Úsala cuando un módulo necesite facturas de proveedores, socios de negocio, pagos o anexos de SAP. Reemplaza las consultas SQL directas a SAP (decisión de la Dirección, Vibeworkflow «Migrar consultas SQL a Service Layer y Supabase», 2026-12-09).
---

# Leer SAP por Service Layer (solo lectura)

## Reglas que no se rompen

1. **Solo GET.** El cliente no expone POST/PATCH/PUT/DELETE contra entidades; los únicos POST permitidos son `/Login` y `/Logout`. Las escrituras van por la skill [`sap-service-layer-escritura`](../sap-service-layer-escritura/SKILL.md), solo para operaciones aprobadas.
2. **Credenciales solo en variables de entorno**, nunca en código, wiki, chat ni tarjetas: `SAP_BASE_URL`, `SAP_COMPANY_DB`, `SAP_USERNAME`, `SAP_PASSWORD` y `SAP_SL_CERT_SHA256` (huella del certificado). Las pone el desarrollador en `.env.local` y en Vercel. El agente no lee `.env.local`.
3. **Solo en el servidor** (`import "server-only"`): Server Components, Server Actions o route handlers. Nunca desde el navegador.
4. **Consultas mínimas:** siempre `$select` con los campos que se usan y `$filter`; nada de traer entidades completas. El objetivo de la decisión es bajar la carga sobre SAP.

## Conexión

- `POST {SAP_BASE_URL}/Login` con `{ CompanyDB, UserName, Password }` → cookies `B1SESSION` y `ROUTEID`. Reenviarlas en cada GET.
- La sesión vence (por defecto 30 min sin uso): guardar la sesión en memoria del servidor y, ante **401**, volver a iniciar sesión **una vez** y repetir la consulta.
- `POST /Logout` al terminar procesos largos (scripts); en la app, reutilizar la sesión.
- **Certificado autofirmado:** no desactivar la validación TLS de forma global (`NODE_TLS_REJECT_UNAUTHORIZED=0` está prohibido). Usar un agente HTTPS propio que acepte **solo** el certificado cuya huella SHA-256 sea `SAP_SL_CERT_SHA256` (certificate pinning) y rechace cualquier otro.
- **Paginación:** Service Layer devuelve 20 por página; pedir `Prefer: odata.maxpagesize=<n>` (máx. razonable 500) y seguir `odata.nextLink` hasta el final, con un tope de páginas para no quedar en bucle.
- **Alcance de red:** verificar que el servidor de la app (Vercel) llega al host de Service Layer. Si no, la consulta va por un intermediario en la red de Firplak (p. ej. `reporting-api`) que llame a Service Layer; decidirlo con el desarrollador antes de construir.

## Entidades útiles (SAP B1)

| Entidad | Tabla | Para qué |
|---|---|---|
| `PurchaseInvoices` | OPCH / PCH1 | Facturas de proveedores: `DocEntry`, `DocNum`, `CardCode`, `CardName`, `NumAtCard` (número de la factura del proveedor), `FederalTaxID`, `DocDate`, `TaxDate`, `DocDueDate`, `DocTotal`, `DocumentStatus`, `Cancelled` y campos de usuario (`U_…`) |
| `PurchaseCreditNotes` | ORPC | Notas crédito de proveedores |
| `BusinessPartners` | OCRD | Maestro de proveedores: `CardCode`, `CardName`, `FederalTaxID` (NIT, `LicTradNum`) |
| `Attachments2` | OATC / ATC1 | Anexos de un documento (`AttachmentEntry` de la factura) |

Ejemplo (conciliación SAP – Libera, `src/lib/conciliacion-libera/sap.ts`):

```
GET /PurchaseInvoices?$select=DocEntry,DocNum,CardCode,NumAtCard,FederalTaxID,TaxDate,DocDueDate,DocTotal,DocumentStatus
    &$filter=Cancelled eq 'tNO' and DocDate ge '2026-10-01' and (CardCode eq 'P001' or CardCode eq 'P002')
```

Confirmar nombres de campos contra `GET /$metadata` antes de usarlos; no suponerlos.

## Dónde va el código

- Cliente: `src/lib/sap/service-layer.ts` (login, sesión, `slGet`, paginación, pinning). Una sola instancia para toda la app.
- Consultas por módulo: `src/lib/<slug>/sap.ts`, con tipos propios y conversión a los nombres de la app.
- Caché: igual que VAB MP (memoria del servidor con tiempo corto) cuando el dato no cambia por minuto.

## Verificación

1. `npm run lint` y `npm run build`.
2. El desarrollador prueba con su cuenta: una solicitud real comparada contra la pantalla de SAP (número, líneas, cantidades).
3. Registrar en la ficha del Excel qué entidades y campos se usan.
