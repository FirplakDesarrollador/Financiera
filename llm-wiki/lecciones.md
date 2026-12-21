---
status: active
updated: 2026-12-04
---

# Lecciones de las migraciones

> **Heredado de la app de Logística el 2026-12-17.** Las entradas con fichas `excels/…` (razones de liberación, VAB MP, picking) son de Logística y viven en `Desktop/Logistica/llm-wiki/`. Se conservan porque los problemas de Excel y los patrones se repiten; lo nuevo de Financiera se agrega con su propia ficha (`procesos/…`).

Catálogo de problemas que traen los Excel y de patrones de diseño que funcionaron. Cada entrada cuenta **en cuántos Excel apareció**: lo frecuente se convierte en paso fijo del [playbook](playbook-migracion.md) o en código reutilizable.

Formato de cada entrada:

```
### <Nombre corto>
- Síntoma: cómo se ve en el Excel / en el perfil.
- Detección: qué columna del perfil o qué revisión lo delata.
- Solución: qué se hizo.
- Código: archivo que lo implementa.
- Apariciones: <slug>, <slug>… (N)
```

Excel analizados: 2 ([razones-incumplimiento-lib](excels/razones-incumplimiento-lib.md), [vab-mp](excels/vab-mp.md)).

## Problemas de datos

### Encabezado que no está en la fila 1
- Síntoma: títulos, logos o filtros encima de la tabla; el perfil muestra columnas `columna_N` o nombres raros.
- Detección: `filaEncabezado` del perfil y nombres de columna.
- Solución: el perfilador detecta la fila con más textos entre las 20 primeras; si falla, `--encabezado "Hoja=N"`.
- Código: `scripts/excel-a-json.mjs`.
- Apariciones: esperado, sin confirmar (0). En razones-incumplimiento-lib las 3 hojas tenían el encabezado en la fila 1; solo hubo columnas sin título (`columna_2`), que no es este problema.

### Celdas combinadas
- Síntoma: valores solo en la primera fila de un bloque; el resto queda vacío.
- Detección: `totalCombinadas` > 0 y `vaciosPct` alto en columnas de agrupación.
- Solución: `pendiente` (propagar el valor hacia abajo en la limpieza).
- Código: `pendiente`.
- Apariciones: esperado, sin confirmar (0).

### Tipos mixtos en una columna
- Síntoma: el perfil muestra `mixto (numero, texto)`: fechas escritas como texto, "N/A", guiones o números con espacios.
- Detección: columna `Tipo` del perfil; desde 2026-11-06 el perfil lista además los **valores atípicos** del tipo minoritario.
- Solución: en la limpieza de cada Excel, convertir lo convertible y marcar el resto como anomalía (no descartar en silencio). Implementación genérica `pendiente` (fase 3 del primer Excel).
- Código: detección en `scripts/excel-a-json.mjs`; limpieza `pendiente`.
- Apariciones: razones-incumplimiento-lib (`FECHA`: 12 × "09/12/20214" y 1 espacio entre 12.948 fechas) (1)

### Formato de fecha sobre celdas de texto (rompe la lectura)
- Síntoma: el perfilador fallaba con `RangeError: Invalid time value`. SheetJS `sheet_to_json` convierte a `Date` los **textos** de celdas que tienen formato de fecha (incluido el propio encabezado "FECHA" y textos mal escritos como "09/12/20214").
- Detección: el error al perfilar; la celda tiene `t: "s"` y `z: "m/d/yy"`.
- Solución: el perfilador ya no usa `sheet_to_json`; arma la matriz con el valor real de cada celda (`matrizDe`), de modo que un texto sigue siendo texto y aparece como tipo mixto. Fechas inválidas → `null`. De paso corrige el desfase de columnas si el rango no empieza en A.
- Código: `scripts/excel-a-json.mjs` (`matrizDe`, `normalizar`).
- Apariciones: razones-incumplimiento-lib (1)

### Fechas con año mal digitado
- Síntoma: fechas reales pero imposibles para el contexto (años futuros o anteriores al inicio del registro), en bloques de filas consecutivas.
- Detección: comparar `min`/`max` de la columna con el periodo esperado y con las filas vecinas.
- Solución: marcarlas como anomalía y preguntar al área; no corregir sin confirmación.
- Código: `pendiente` (`fechaValida` en fase 3).
- Apariciones: razones-incumplimiento-lib (27 filas: 2029, 2027, 2023 y una futura de 2026-12) (1)

### Catálogo con variantes fuera de la lista
- Síntoma: una columna que debería tomar valores de un catálogo tiene variantes (tilde, errata, sinónimo).
- Detección: cruzar los valores distintos contra la hoja catálogo; mirar las validaciones en "Salud del archivo" y su rango (`sqref`): la validación no cubre las filas agregadas después, y pegar valores la salta.
- Solución: `normalizarRazon` (recortar, comparar sin tildes y mapa de variantes confirmado por el área); guardar el valor original para trazabilidad. En el formulario nuevo la razón es un select del catálogo, así que ya no puede repetirse.
- Código: `src/lib/razones-incumplimiento-lib/reglas.ts`.
- Apariciones: razones-incumplimiento-lib (4 variantes, 43 filas) (1)

### Espacios al inicio o al final
- Síntoma: "DESMONTE DE ORDEN " y "DESMONTE DE ORDEN" cuentan como valores distintos.
- Detección: contar textos con `t !== t.trim()`.
- Solución: el perfilador recorta todos los textos al normalizar y guarda el original en el sidecar `<hoja>.originales.json`; la app marca la fila y muestra el original con ␣ visibles.
- Código: `scripts/excel-a-json.mjs` (`normalizar`, sidecar), `src/lib/datos.ts` (`leerOriginales`).
- Apariciones: razones-incumplimiento-lib (47 textos distintos, 2.172 filas) (1)

### Rango usado inflado y filas vacías al final
- Síntoma: `rango` del perfil mucho mayor que las filas de datos (Razones: A1:B14715 con 48 filas usadas; Obs: 145 filas vacías al final).
- Detección: comparar `rango` con `filas` en el perfil.
- Solución: el perfilador descarta filas vacías; no hace falta más.
- Código: `scripts/excel-a-json.mjs`.
- Apariciones: razones-incumplimiento-lib (1)

### Estilos de celda inflados (causa de lentitud)
- Síntoma: el archivo es lento o se satura aunque tenga pocos datos; `xl/styles.xml` pesa más que las hojas.
- Detección: sección "Salud del archivo" del perfil (`Estilos de celda` > 1.000 se marca como inflado).
- Solución: no se arrastra a la app (la app no usa estilos del Excel). Sirve como argumento para dirección: parte del dolor es el propio formato del archivo.
- Código: `scripts/excel-a-json.mjs` (`saludDelArchivo`).
- Apariciones: razones-incumplimiento-lib (62.492 estilos, styles.xml 12,9 MB vs. 6,9 MB de datos) (1)

### Una columna de código mezcla varias series
- Síntoma: un "No Orden" con 7 y 8 dígitos y prefijos distintos (cada serie es un tipo de documento diferente).
- Detección: agrupar el código por longitud y prefijo.
- Solución: derivar `tipoOrden` solo cuando el área confirme qué es cada serie.
- Código: `pendiente`.
- Apariciones: razones-incumplimiento-lib (3 series) (1)

### Columna agregada tarde (cobertura desigual)
- Síntoma: una columna (p. ej. FECHA) vacía en las primeras filas y en buena parte de las demás; solo se llena para ciertos casos.
- Detección: `vaciosPct` alto + cruzar vacíos contra la categoría principal.
- Solución: no construir tendencias ni porcentajes sobre esa columna para toda la población; mostrar la cobertura junto a la gráfica.
- Código: `pendiente`.
- Apariciones: razones-incumplimiento-lib (FECHA vacía en 67,8 %; solo 710 de 12.751 "CUMPLE" tienen fecha) (1)

### Texto libre con datos personales
- Síntoma: comentarios con nombres de personas u otros datos sensibles.
- Detección: revisar los comentarios más frecuentes antes de escribir ejemplos en la wiki.
- Solución: no copiarlos a la wiki; preguntar al área si se muestran, ocultan o anonimizan en la app.
- Código: `pendiente`.
- Apariciones: razones-incumplimiento-lib (1)

### Hoja oculta de notas de trabajo
- Síntoma: hoja oculta con pocas filas y una columna sin título con notas.
- Detección: `(oculta)` en el perfil.
- Solución: cruzarla con la hoja de datos; si las notas ya están aplicadas, proponer descartarla.
- Código: no aplica.
- Apariciones: razones-incumplimiento-lib (`Hoja1`, 15 notas ya aplicadas en `Obs`) (1)

### Filas de totales o subtotales mezcladas con los datos
- Síntoma: filas con "Total" en la primera columna; los totales de la app salen duplicados.
- Detección: buscar "total" en las columnas de texto; la suma de una columna es ~2× lo esperado.
- Solución: `pendiente`.
- Código: `pendiente`.
- Apariciones: esperado, sin confirmar (0). No apareció en razones-incumplimiento-lib.

### Códigos con ceros a la izquierda
- Síntoma: códigos de producto, cliente o guía que Excel guardó como número y perdieron ceros.
- Detección: columnas de código con tipo `numero`.
- Solución: `pendiente`.
- Código: `pendiente`.
- Apariciones: esperado, sin confirmar (0). En razones-incumplimiento-lib el código es numérico pero sin ceros iniciales.

## Reglas de negocio

### Excel sin fórmulas: las reglas están en la estructura
- Síntoma: 0 fórmulas, pero el archivo sí tiene reglas: validación de lista, formato condicional de duplicados, tabla catálogo.
- Detección: sección "Salud del archivo" del perfil (validaciones, nombres definidos, formatos condicionales, tablas).
- Solución: traducirlas como reglas con nombre de negocio (`normalizarRazon`, `ordenesDuplicadas`) y documentar su origen en la ficha.
- Apariciones: razones-incumplimiento-lib (1)

### El filtro guardado revela cómo se usa el Excel
- Síntoma: la tabla quedó guardada con un filtro activo (o hay vistas con nombre).
- Detección: "Tablas: … (con filtro guardado)" en "Salud del archivo".
- Solución: usar ese filtro como pista de la vista principal del módulo.
- Apariciones: razones-incumplimiento-lib (filtro por razón) (1)

### Fórmula que mezcla filas de otra hoja
- Síntoma: una columna calculada (p. ej. ESTADO) usa celdas de la misma fila en la primera condición y de otra hoja (desplazada) en las siguientes.
- Detección: leer la fórmula completa de la fila 2 y comparar las referencias de cada condición.
- Solución: no confiar en los conteos del Excel; reescribir la regla con el área y validarla contra la fuente (SAP).
- Código: reglas de estado de `vab-mp` (API).
- Apariciones: vab-mp (1)

### Excel que es una foto de una consulta de SAP
- Síntoma: Power Query lee un archivo exportado de SAP; no hay captura manual.
- Solución: no migrar el archivo sino la consulta: SP + tabla de informe con historial en SQL Server, endpoint en reporting-api y ediciones del área en Supabase (ver «Datos desde SAP» en el playbook). Verificar con 1–2 órdenes revisadas por el desarrollador directamente en SAP.
- Apariciones: vab-mp (1)

## Automatizaciones

### Vencimiento por fecha: comparar con «menor que hoy»
- Síntoma: el mismo día de entrega, el motor marcó «Sin confirmación» solicitudes recién enviadas y avisó a Compras.
- Causa: `fecha <= hoy`. Una fecha vence cuando **pasa** el día.
- Solución: `fecha < hoy`; probar el motor con una fecha igual a hoy antes de salir a producción.
- Código: `vencer` en `src/lib/entregas/motor.ts`.
- Apariciones: vab-mp (1)

### Prueba de punta a punta con un solo destinatario real
- Patrón: modo de pruebas + un solo proveedor activo; el desarrollador responde por el enlace; luego SQL de limpieza que el desarrollador corre y el agente verifica.
- Por qué: prueba Graph, pg_cron, Vault y el enlace público sin escribir a proveedores reales.
- Apariciones: vab-mp (1)

## Diseño

_(Patrones visuales que funcionaron, registrados por el agente `disenador-firplak`.)_

### Hoja de 40.000 filas: tabla paginada en el servidor + filtros por URL
- Síntoma: mandar todas las filas al navegador hace lenta la vista.
- Solución: el servidor filtra y pagina (50 por página) con `searchParams`; `FiltrosBorrador` escribe la URL; `Paginacion` conserva los filtros. Las respuestas tardan entre 24 y 150 ms con 40.277 filas en caché.
- Código: `src/components/datos/`, `src/lib/consulta.ts`.
- Apariciones: razones-incumplimiento-lib (1)

### Iconos Lucide hacia componentes cliente
- Síntoma: error 500 "Functions cannot be passed directly to Client Components" al pasar `icon: House` desde un layout de servidor a `AppShell`.
- Solución: pasar el icono como elemento (`<House size={17} aria-hidden="true" />`).
- Código: `src/components/AppShell.tsx`.
- Apariciones: razones-incumplimiento-lib (1)

### Clases heredadas de Indicadores con efectos ocultos
- Síntoma: `shell.css` oculta `.billing-table-panel` fuera de `.billing-shell-detail` y reordena los bloques con `order`.
- Solución: los módulos envuelven su contenido en `.modulo-pagina` (orden natural) y usan `.modulo-tabla-panel` para las tablas.
- Código: `src/app/styles/razones-incumplimiento-lib.css` (mover a `datos.css` si el segundo módulo lo repite).
- Apariciones: razones-incumplimiento-lib (1)

### Mostrar anomalías sin corregir
- Patrón: marcas (chips de advertencia) por fila, una vista "Calidad del registro" con conteos por tipo, el valor original entre comillas con ␣ para los espacios y un enlace para corregir la orden en el formulario.
- Apariciones: razones-incumplimiento-lib (1)

### El Excel es solo una parte del indicador oficial
- Síntoma: el % calculado con el Excel no se parece al que reporta el área (Power BI); los totales implícitos por día no son enteros.
- Detección: pedir una captura del indicador oficial al inicio y recalcular 3–5 puntos antes de diseñar KPIs.
- Solución: identificar la otra fuente (pedir el .pbix o el reporte de origen) y cruzar por la llave (No Orden). No publicar un % que contradiga al oficial.
- Código: no aplica.
- Apariciones: razones-incumplimiento-lib (1)

### Filtros de catálogo: mostrar conteo y vacío específico
- Patrón: en selects de catálogo, mostrar el número de registros de cada opción («SALDOS (0)»); si un filtro da 0, el estado vacío dice cuál filtro lo causa (opción sin uso vs. combinación de filtros).
- Por qué: el desarrollador percibió el vacío genérico como «se queda cargando».
- Código: `src/app/razones-incumplimiento-lib/ordenes/page.tsx`.
- Apariciones: razones-incumplimiento-lib (1)

## Autenticación

### Supabase Auth en un proyecto compartido
- Síntoma: tras Microsoft, el usuario termina en otra app (el Site URL del proyecto).
- Causa: `redirectTo` con parámetros no coincide con la lista de Redirect URLs.
- Solución: URL de retorno exacta y sin parámetros; datos de navegación en una cookie corta. Nunca cambiar el Site URL de un proyecto compartido.
- Apariciones: razones-incumplimiento-lib (1)

### HTTP 431 en localhost
- Síntoma: «Esta página no funciona · HTTP ERROR 431» justo después de iniciar sesión.
- Causa: cookies de varias apps locales (todas en localhost) + sesión de Azure grande superan los 16 KB de Node.
- Solución: `node --max-http-header-size=65536` en los scripts de dev/start. Si persiste, borrar las cookies de localhost.
- Apariciones: razones-incumplimiento-lib (1)

## SAP

### Escribir en SAP: tasa de cambio del día
- Síntoma: `POST StockTransfers` responde 400 «Update the exchange rate».
- Causa: SAP exige la tasa de cambio de `DocDate`, `DueDate` y `TaxDate` (por defecto hoy). Una compañía de pruebas copiada no tiene tasas después de la fecha de la copia.
- Solución: en pruebas, usar una fecha con tasa en las tres (ver tasas con `SBOBobService_GetCurrencyRate`). En la app, mensaje en español para que Contabilidad cargue la tasa.
- Apariciones: picking-traslados (1)

### Tiempo agotado en una escritura a SAP
- Síntoma: el primer login después de un rato sin uso tarda más de 60 s; el siguiente responde en segundos.
- Causa: probablemente SAP abre la compañía en frío. No se confirmó.
- Solución: el cliente (`src/lib/sap/service-layer.ts`) reintenta una vez el login y las lecturas (GET) que no responden; no reintenta escrituras. Si una escritura se corta por tiempo, no se sabe si SAP creó el documento: antes de reintentar, buscarlo en SAP; registrar la escritura como `pendiente` y verificarla.
- Apariciones: picking-traslados (2; la segunda al abrir la app con `npm run dev`, 2026-12-16)

### «Posting period locked» al crear la transferencia en PruebasFirplak
- Síntoma: SAP responde 400 «Posting period locked; specify an alternative date» al crear la transferencia con fecha de hoy.
- Causa: en PruebasFirplak el periodo 2026-12 está `ltLocked` (2026-10 y 2026-11 en cierre). En Firplak_SA el 2026-12 está desbloqueado. La compañía de pruebas es una copia y no se mantienen sus periodos. Se lee con `CompanyService_GetFinancePeriods` (categoría 15 = 2026).
- Solución: desbloquear el periodo del mes en PruebasFirplak desde el cliente de SAP (lo hace quien administra SAP). La app traduce el error al español. El rechazo es seguro: la entrega queda guardada y «Reintentar transferencias» no duplica.
- Apariciones: picking-traslados (1)

## Aprendido en Financiera

### El formato «0» esconde decimales

- **Síntoma:** en «Archivo de Carga 10 Diciembre.xlsx» la columna VALOR NETO FACTURA se ve entera (7224233) pero el valor guardado es 7224232,57.
- **Cómo se detectó:** comparando celda por celda el archivo generado contra el original (tipo, valor y formato).
- **Solución:** guardar el valor exacto (2 decimales) con formato `0`, igual que el original. `src/lib/conciliacion-libera/excel.ts`.
- **Apareció en:** conciliacion-libera (1).

### Fechas guardadas como texto con formato de fecha

- **Síntoma:** FECHA DOCUMENTO y FECHA VENCIMIENTO son texto «dd/mm/aaaa» aunque la celda tenga formato de fecha (`m/d/yy`, `d/mm/yyyy;@`), que no aplica sobre texto.
- **Solución:** escribirlas como texto dd/mm/aaaa (`fechaArchivo`). Si Libera pide fecha real, se cambia solo ahí.
- **Apareció en:** conciliacion-libera (1).

### Encabezado con espacio al final

- **Síntoma:** el encabezado es «NIT PROVEEDOR » (con espacio). Un sistema que lee por nombre de columna puede depender de él.
- **Solución:** se conserva exacto en `ENCABEZADOS`.
- **Apareció en:** conciliacion-libera (1).

### Archivo de parámetros sin la llave del sistema

- **Síntoma:** «Proveedores vinculados a Libera.xlsx» identifica al proveedor por nombre y NIT, sin código de SAP; tres proveedores no tienen NIT; los nombres varían entre hojas («SIMPLE SOLUTIONS» vs «SIMPLE SOLUTIONS S A S»).
- **Solución:** la tabla acepta NIT o código SAP; las facturas se buscan por código si existe y si no por NIT (`startswith(FederalTaxID, …)`); botón «Buscar en SAP» completa el código. El cruce entre hojas compara nombres normalizados y prefijos (`scripts/conciliacion-libera-proveedores.mjs`).
- **Apareció en:** conciliacion-libera (1).

### `String.replace` interpreta `$'` en el texto de reemplazo

- **Síntoma:** al editar una migración SQL con un script, el patrón `'^[0-9]{5,15}$'` dentro del texto nuevo insertó el resto del archivo (`$'` = «lo que sigue a la coincidencia»).
- **Solución:** en scripts de edición usar una función como reemplazo (`replace(re, () => texto)`) o `split().join()`.
- **Apareció en:** conciliacion-libera (1, al construir).

- **Validar el SQL generado contra las restricciones de la tabla antes de correrlo.** El script de proveedores generaba filas sin NIT ni código SAP; el `check` de la tabla las rechaza y, dentro de `begin/commit`, se cae la carga completa. Filtrar en el script lo que la tabla no acepta y listarlo.

- **Excel arrastrado = datos que se incrementan solos.** En los archivos de carga, el NIT aparecía +1 fila a fila (arrastre de celda). Al cruzar por NIT, revisar los NIT que no son de la lista y compararlos por nombre antes de concluir que «falta» algo.
- **Graph con permisos de aplicación no abre enlaces compartidos** (`/shares` → 401 «General exception»): entrar por `/sites/{host}:/sites/{sitio}` y la ruta. Y después de conceder el consentimiento, esperar unos minutos: hay 401 intermitentes mientras se propaga.

## Libera: cerrar sesión siempre y esperar a que cargue el menú (2026-12-18)

- Si el robot cierra el navegador sin cerrar la sesión, Libera **bloquea la cuenta un rato** («sesión ya iniciada»). Regla (desarrollador): una vez dentro, **nunca** se cierra el navegador sin haber dado «Salir» (botón verde arriba a la derecha) y comprobado que volvió al inicio de sesión. Si no se logra, la ventana queda abierta y se avisa para darlo a mano.
- Libera abre la aplicación en una **segunda ventana** (`login.startApp`); la primera (`login.start`) queda en gris. El menú y «Salir» son textos con clic, no botones ni enlaces: se buscan por texto en todas las ventanas.
- Después de «Ingresar», Libera muestra una pantalla gris unos segundos antes del menú: buscar «Facturas» con espera (hasta 60 s), no con una pausa fija.
