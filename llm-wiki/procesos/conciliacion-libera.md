---
slug: conciliacion-libera
estado: en-desarrollo
fase: 4 (módulo construido; falta conectar Supabase y SAP y validar con Financiera)
updated: 2026-12-17
sources:
  - ../../excels-origen/conciliacion-libera/Proveedores vinculados a Libera.xlsx
  - ../../excels-origen/conciliacion-libera/Archivo de Carga 10 Diciembre.xlsx
  - ../../supabase/migrations/20261217_financiera_conciliacion_libera.sql
  - ../../src/lib/conciliacion-libera/
  - ../../src/app/conciliacion-libera/
---

# Conciliación SAP – Libera

Antes llamado «SAFL» (Sistema de Automatización de Facturas SAP – Libera) en la propuesta inicial.

## 1. Proceso actual (manual, diario)

1. Financiera revisa, **uno por uno**, los proveedores vinculados a Libera (38 al 2026-12-17).
2. Para cada uno busca en **SAP** sus facturas de proveedor y revisa si ya están cargadas en **Libera**.
3. Si falta alguna, abre la factura electrónica, **copia el CUFE** y comprueba a mano que tenga **96 caracteres**.
4. Arma el **archivo de carga del día** (Excel) con una fila por factura.
5. Al terminar todos los proveedores, **sube el archivo a Libera**.

Dolor: tiempo diario proporcional al número de proveedores, errores al copiar el CUFE, sin registro de qué se cargó ni quién lo hizo.

Fuentes de la factura y del CUFE: las facturas electrónicas de proveedores llegan por la plataforma **Facture** y el correo de recepción de facturas (Vibeworkflow, flujo «Gestión y Aprobación de Facturas de Proveedores»; ver [vibeworkflow.md](../vibeworkflow.md)). Hay una solución registrada allí, «Extraer CUFE de las facturas electrónicas de plataforma de facture». Para dos proveedores el archivo dice que el CUFE se le pide a Contabilidad.

## 2. Archivos de origen (perfil)

Copiados sin modificar a `excels-origen/conciliacion-libera/` (no versionados).

### «Proveedores vinculados a Libera.xlsx»

| Hoja | Contenido | Uso en la app |
|---|---|---|
| `VINCULADOS` | 38 proveedores: Proveedores, **Modelo** (1 o 2), **Días** (solo modelo 1) y una nota | Lista que se revisa → `libera_proveedores` (`nombre_sap`, `modelo`, `dias`, `observaciones`) |
| `LIBERA` | Proveedores, **Nit**, **Nombre en libera**, nota; nombres marcados en **rojo** (2) y **amarillo** (2) | `nit`, `nombre_libera`, `marca`, `observaciones` |
| `USAN` | Proveedores, **Usan** (Sí/No) — 36 filas | `usa_libera` |
| `PROV ABR22` | 30 nombres sin encabezado ni columnas adicionales | No se migra (pendiente: ¿qué es?) |
| `NO SE VINCULAN` | 22 proveedores | No se migra (pendiente: ¿se muestra como referencia?) |

Observaciones del perfil:

- No hay **código SAP**: el proveedor se identifica por NIT; el código se completa con «Buscar en SAP» (por NIT en `BusinessPartners`).
- 3 proveedores **sin NIT** en la hoja LIBERA (todos de modelo 1). Hasta tener NIT o código SAP, sus facturas no se revisan (la app lo avisa).
- Nombres que no coinciden entre hojas (`SIMPLE SOLUTIONS` vs `SIMPLE SOLUTIONS S A S`): el script de carga los empareja por nombre normalizado y prefijo; 0 sin pareja.
- El nombre en Libera difiere del de SAP en varios casos (p. ej. razón social vs sigla comercial).

### «Archivo de Carga 10 Diciembre.xlsx» (el entregable diario)

Hoja `Hoja1`, 6 facturas de 5 proveedores. Estructura exacta (reproducida en `src/lib/conciliacion-libera/excel.ts`):

| Col | Encabezado (exacto) | Tipo en el original | Origen en la app |
|---|---|---|---|
| A | `FACTURA` | texto | `NumAtCard` (número de la factura del proveedor) |
| B | `NIT PROVEEDOR ` (**con espacio final**) | número con formato texto `@`, sin dígito de verificación | `FederalTaxID` sin DV |
| C | `PROVEEDOR` | texto: **nombre de SAP**, no el de Libera | `CardName` de la factura |
| D | `VALOR NETO FACTURA` | número **con decimales**, formato `0` (se ve entero) | `DocTotal` — **pendiente validar** |
| E | `FECHA DOCUMENTO` | **texto** dd/mm/aaaa | `TaxDate` — **pendiente validar** |
| F | `FECHA VENCIMIENTO` | **texto** dd/mm/aaaa | `DocDueDate` |
| G | `CUFE` | texto, 96 hexadecimales en minúscula | registrado en la app (o campo de SAP si existe) |

Nombre del archivo: «Archivo de Carga {día} {Mes}.xlsx».

**Verificación 2026-12-17:** se leyeron las 6 filas del archivo real, se regeneró el Excel con `generarLibro` y se comparó celda por celda (tipo, valor y formato numérico): **49 celdas, 0 diferencias**. Los 6 CUFE pasan `validarCufe` (96 hexadecimales).

## 3. Reglas de negocio

| Regla | Implementación |
|---|---|
| CUFE válido = 96 caracteres hexadecimales; se quitan espacios y saltos de línea y se pasa a minúsculas | `validarCufe` (`cufe.ts`) y `check` en la base |
| Un CUFE no puede estar en dos facturas | índice único + estado «CUFE repetido» |
| Pendiente = factura de SAP (no cancelada) de un proveedor activo, que no está confirmada en Libera ni descartada | `conciliar()` (`datos.ts`) |
| La factura vieja que siga sin cargar también aparece (no solo las del día) | rango «Contabilizadas desde», 60 días por defecto, hasta 400 |
| Generar el archivo no es lo mismo que cargarlo: la factura queda «en archivo de carga» hasta que alguien confirma que Libera lo aceptó; si se anula, vuelve a pendientes | `libera_generar_carga`, `libera_cerrar_carga` |
| El archivo de una carga es siempre el mismo (foto de las filas al generarlo) | `libera_carga_facturas` |
| Del navegador solo llegan identificadores, CUFE y motivos; los datos de la factura se releen de SAP en el servidor | `acciones.ts` |

## 4. Modelo de datos (Supabase, schema `financiera`)

`libera_proveedores`, `libera_facturas`, `libera_cargas`, `libera_carga_facturas`, `libera_eventos` (auditoría por triggers). Detalle y comentarios en la migración `20261217_financiera_conciliacion_libera.sql`. Escrituras de facturas y cargas solo por funciones `security definer` que exigen `conciliacion-libera.preparar`.

Estados de una factura: `pendiente` → `en_carga` → `confirmada`; `descartada` (con motivo, reversible). En pantalla además: «Lista para cargar», «Falta el CUFE», «CUFE de SAP no válido», «CUFE repetido».

## 5. Pantallas

| Ruta | Para qué | Permiso |
|---|---|---|
| `/conciliacion-libera` | Pendientes: indicadores, filtros, registrar CUFE (contador n/96), «No cargar», seleccionar y **generar archivo** | consultar / preparar |
| `/conciliacion-libera/cargas` y `/cargas/[id]` | Cargas generadas, descarga del Excel, **confirmar** en Libera o **anular** | consultar / preparar |
| `/conciliacion-libera/proveedores` | Lista de proveedores (reemplaza el Excel), editar, «Buscar en SAP» | consultar / configurar |
| `/conciliacion-libera/historial` | Auditoría | consultar |

## 6. Puesta en marcha (lo hace el desarrollador)

1. `.env.local` con las variables de `.env.example` (Supabase Servicios y comercial y SAP).
2. ~~Aplicar las migraciones~~ — hecho el 2026-12-17 en Servicios y comercial (`20261217_financiera_base` y `20261217_financiera_conciliacion_libera`).
3. Panel de Supabase: exponer el schema `financiera`, habilitar Azure y la URL de retorno (ver ADR-001).
4. Primer administrador por SQL y perfiles desde `/admin/permisos`.
5. ~~Carga de proveedores~~ — 35 de 38 cargados el 2026-12-17; faltan FLEXCO, KOOLL y MADECENTRO (sin NIT en el Excel).
6. `npm run sap:probar` y «Buscar en SAP» para completar códigos.
7. Comparar con Financiera: las facturas del 10 de diciembre deben salir iguales al archivo real (valor, fechas y vencimiento).

## 6b. Historial de cargas anteriores a la app

- Fuente: SharePoint *FPK Tesorería y Cartera › TESORERIA › CONFIRMING › Archivos carga facturas* (695 archivos, oct-2023 a dic-2026, mismas 7 columnas que el archivo de carga). Los nombres no traen el año: se usa la fecha de modificación en SharePoint.
- Tabla `financiera.libera_historial` (una fila por fila de archivo, con repetidos). Una factura de SAP se da por cargada si su **NIT + número de factura** (`clave`) aparece ahí: SAP no tiene el CUFE.
- Actualizar con archivos nuevos: `node scripts/descargar-sharepoint.mjs conciliacion-libera "sitio:FPKTesoreriayCartera902/TESORERIA/CONFIRMING/Archivos carga facturas"` y `node scripts/conciliacion-libera-historial.mjs --importar` (no duplica).
- Calidad: 45 NIT mal por arrastre en Excel, corregidos (original en `nit_archivo`); 11 CUFE inválidos y 12 vacíos se guardan tal cual.

## 6c. CUFE automático desde Contabilidad

- SAP no tiene el CUFE; Contabilidad sí: `Registro_Facturas` en su Supabase («Visitantes y proveedores»), sincronizada desde Facture.
- La app lo busca solo para facturas sin CUFE, sin cargar y que no están en el historial; cruza por NIT + número de factura y exige 96 hexadecimales. Origen que se ve en la tabla: «Facture (Contabilidad)».
- Si no está o no tiene 96, la factura queda «Falta el CUFE» o «CUFE no válido» y se registra a mano como antes.

## 6d. Subida automática a Libera (robot asistido)

- **Flujo:** la persona revisa las facturas y da «Generar archivo». Si el servidor tiene `LIBERA_URL`, `LIBERA_USUARIO` y `LIBERA_CLAVE` en `.env.local`, el robot arranca solo; si no, o para reintentar, se usa el botón «Subir a Libera» en la página de la carga.
- **reCAPTCHA (no se salta):** el robot abre **Microsoft Edge visible en el equipo donde corre la app**, escribe usuario y clave, y la persona marca «No soy un robot» y da «Ingresar» (tiene 5 minutos). Por eso la app tiene que correr en el equipo de quien hace la carga, o en uno donde alguien vea la ventana. Libera no pide doble factor.
- **Dos modos** (2026-12-21, `modoRobotLibera()` en `robot-libera.ts`):
  - **servidor:** la app corre en el PC de quien carga (`npm run dev`/`start`). El robot corre ahí mismo con la sesión del usuario.
  - **pc:** la app corre en Vercel (sin Edge ni pantalla). «Generar archivo» / «Subir a Libera» dejan el envío **en cola** (`en_cola`). El **programa del PC** (`npm run robot:libera`, `scripts/robot-libera-pc.mjs`) pregunta cada 5 s a `/api/robot-libera/tomar`, abre Edge en ese PC para el reCAPTCHA y reporta cada paso a `/api/robot-libera/avance`. La página de la carga muestra el avance igual que antes.
  - **Seguridad del modo pc:** la API valida una llave propia (`LIBERA_ROBOT_TOKEN`, 32+ caracteres, igual en Vercel y en el PC, comparación en tiempo constante) y solo puede tomar envíos en cola y reportar su avance (`financiera.libera_robot_tomar` / `libera_robot_actualizar`, ejecutables solo por la clave de servicio). Las credenciales de Libera viven solo en el PC; la clave de servicio y las de Microsoft solo en Vercel. La copia en SharePoint la hace el servidor al entregar el envío.
  - **Kit para un PC sin el proyecto:** en *Cargas* › «Robot de Libera para el PC» (solo con permiso «preparar» y modo pc) se descarga un .zip (`/api/conciliacion-libera/robot-kit`, `robot-kit.ts`): el programa y el núcleo ya en JavaScript, `package.json` solo con `playwright-core`, `configuracion.env` **sin credenciales** (solo trae `FINANCIERA_URL`), «Iniciar robot de Libera.cmd», «Agregar al inicio de Windows.cmd» y un LÉAME. En el PC solo hace falta Node.js LTS. Para actualizar se descarga de nuevo y se conserva `configuracion.env`.
  - Si ningún PC toma el envío en 15 minutos, queda en error («Ningún PC con el robot de Libera tomó el envío») y se puede reintentar. El núcleo del robot (`robot-libera-nucleo.ts`) es el mismo en los dos modos; Node lo carga directo en el PC, por eso no usa alias `@/` ni sintaxis TypeScript que genere código.
- **Pasos reales del robot** (`src/lib/conciliacion-libera/robot-libera-nucleo.ts`, validados con el ensayo del 2026-12-18 hasta antes del «Enviar» final):
  1. Login.jsp → la persona marca reCAPTCHA e «Ingresar». Libera abre la aplicación en una **segunda ventana** (`login.startApp`, con marcos topFrame / leftFrame / nav).
  2. Menú «Facturas» (imagen `pagador_facturas.png`) › «Carga de Facturas» (`startFunction('/otc/manualLoad.start…')`).
  3. «Elegir archivos» › «Cargar» › aviso «…debe contener una hoja sola» → Aceptar › «¿El archivo a cargar contiene una Estructura usada previamente?» → **Sí** (desarrollador).
  4. Se abre una **tercera ventana**: «HOMOLOGACIÓN COLUMNAS LIBERA VS COLUMNAS PROPIAS» (columnas ya emparejadas) → su «Enviar» solo confirma columnas.
  5. «Confirmar Tipos de Documentos»: radios `documentTypesToUpload = I&C` (Facturas y Notas Crédito) y `documentNatureToUpload = IP` (Facturas positivo / NC negativo) → Continuar.
  6. «FILTROS COLUMNAS ARCHIVO PROPIO»: lee «Cantidad Facturas en: COP = N» y, si N = facturas de la carga, pulsa el «Enviar» final (`#botonEnviar`).
  7. Verifica en «Lista de Procesos de Carga» la fila con el **mismo nombre de archivo**, registrada después del envío: TERMINADO, mismas facturas cargadas y 0 errores → «Enviada» y la carga se confirma sola. Si no, «Revisar en Libera».
  8. Siempre «Salir» (`closeSession`) y comprobar que volvió al inicio de sesión antes de cerrar el navegador.
- Libera lee el `.xlsx` de la app (ensayo con el archivo del 10 de diciembre: 6 facturas, columnas, fechas, valores y CUFE correctos), aunque las cargas manuales eran `.xls`.
- **Control antes de enviar:** lee «Cantidad Facturas en: COP = N» y solo da Enviar si N es igual a las facturas de la carga. Si no coincide o no lo puede leer, se detiene sin enviar.
- **Resultado:** si Libera muestra un mensaje claro de éxito, el envío queda «Enviada a Libera» y la carga se confirma sola. Si el mensaje no es claro, queda «Revisar en Libera» y la persona confirma o anula a mano, como antes. Ante cualquier falla queda «No se pudo subir» con captura y se puede reintentar.
- **Evidencia e historial:** cada intento queda en `financiera.libera_envios` (paso, mensaje, cantidad que leyó Libera). **Sin capturas de pantalla** y **sin archivos en Supabase** (desarrollador, 2026-12-18): la copia del Excel se guarda en SharePoint, en la carpeta de siempre (*FPK Tesorería y Cartera › TESORERIA › CONFIRMING › Archivos carga facturas*, variable `SHAREPOINT_CARGAS_LIBERA`), y la app muestra su enlace en la carga y en «Historial › Archivos subidos a Libera». Si ya existe un archivo con ese nombre, SharePoint renombra el nuevo (no sobrescribe).
- **Permiso:** la app de Entra «Financiera» tiene `Sites.ReadWrite.All` (aplicación). Decisión del desarrollador (2026-12-18) en lugar de `Sites.Selected` solo sobre el sitio de Tesorería: permite escribir en cualquier sitio, pero el código solo escribe en la carpeta de `SHAREPOINT_CARGAS_LIBERA`.
- **Por validar con el primer envío real:** los textos de los menús y botones se tomaron de los pantallazos; el ensayo `scripts/libera-ensayo.mjs` (nunca da Enviar) sirve para ajustarlos. También falta ver qué mensaje muestra Libera al aceptar el archivo, para afinar la detección de éxito.
- Migración: `supabase/migrations/20261218_financiera_libera_envios.sql`.

## 7. Preguntas abiertas para Financiera

1. **Valor neto:** ¿es el total de la factura en SAP (`DocTotal`, ya descontadas retenciones) u otro cálculo? Comparar con las 6 facturas del 10 de diciembre.
2. **Fecha documento:** ¿fecha de la factura del proveedor (`TaxDate`) o de contabilización (`DocDate`)?
3. ¿Qué significan **Modelo 1/2**, **Días**, la hoja **USAN** (ADQ dice «No» pero está en la carga) y las marcas **roja/amarilla**?
4. ¿Se cargan solo facturas **pendientes de pago** en SAP o todas? (hoy la app muestra ambas y marca «pagada en SAP»).
11. ¿Finaktiva ofrece **API, SFTP o un usuario de integración sin reCAPTCHA**? Permitiría que la subida a Libera sea 100 % automática (hoy una persona marca el reCAPTCHA).
5. ¿Cómo se sabe hoy en Libera si una factura ya está cargada? ¿Libera tiene **exportación o API**? (permitiría conciliar contra Libera en vez de solo contra las cargas confirmadas en la app).
6. ~~¿Existe en SAP un campo con el CUFE?~~ **No** (desarrollador, 2026-12-17): `SAP_CAMPO_CUFE` queda vacío y el CUFE se registra en la app. Queda por ver si el XML adjunto (`Attachments2`) lo trae.
7. ¿Desde qué fecha se empieza a revisar (rango por defecto de 60 días)?
8. Hojas `PROV ABR22` y `NO SE VINCULAN`: ¿se necesitan en la app?
10. **Las facturas que faltan se concentran en pocos proveedores** (últimos 60 días: ECOFORT, PRIMADERA, MADECENTRO, ALTAMIRA, FLEXCO…). ¿Es porque esos proveedores no se cargan, se cargan distinto (modelo 1, marca roja, hoja USAN = No) o de verdad están atrasados? FLEXCO, KOOLL y MADECENTRO nunca aparecen en los 695 archivos: **resuelto, no se cargan** (desactivados el 2026-12-18).
9. **Proveedores con dos códigos en SAP** (prefijos `AC` y `PN` con el mismo NIT; 6 de los 35, varios con facturas recientes en ambos): ¿qué significa cada prefijo y se cargan a Libera las facturas de los dos? Mientras tanto quedan sin `codigo_sap` y se buscan por NIT. **No usar «Buscar en SAP» para asignarles un código**: la app dejaría de ver las facturas del otro.

## 8. Siguientes pasos

1. Conectar y validar (sección 6) y responder la sección 7.
2. **Obtener el CUFE automáticamente**: campo de SAP → XML adjunto (`Attachments2`) → API/correo de Facture (Microsoft Graph). Solo como último recurso, el PDF.
3. Conciliar contra Libera (exportación o API) para detectar lo cargado fuera de la app.
4. Revisión diaria programada con aviso (Teams o correo) cuando haya facturas listas.

## 9. Métricas

| Fase | Fecha | Notas |
|---|---|---|
| 0–4 | 2026-12-17 | Base copiada de Logística, módulo construido, Excel verificado contra el archivo real. Preguntas al área: 8 (sección 7). |
