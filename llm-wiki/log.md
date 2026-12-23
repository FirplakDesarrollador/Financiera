# Log de Financiera

## 2026-12-17 · Base de la app y módulo Conciliación SAP – Libera

- Base copiada de la app de Logística y renombrada (`logistica` → `financiera`): login Microsoft 365, permisos por perfil, cliente de SAP Service Layer, shell, estilos, agentes, skills y scripts. Puerto 3030.
- Supabase: proyecto **Servicios y comercial** (indicación del desarrollador), schema `financiera`. Hay un schema `"Financiera"` vacío que no se usa (ADR-001). Migraciones escritas y **aplicadas** el 2026-12-17 (ver entrada siguiente).
- Excel de origen entregados por el desarrollador: «Proveedores vinculados a Libera.xlsx» y «Archivo de Carga 10 Diciembre.xlsx» (copiados a `excels-origen/conciliacion-libera/`). Perfil en la ficha.
- El generador del archivo de carga reproduce el archivo real: 49 celdas, 0 diferencias. Los 6 CUFE reales pasan la validación.
- Se corrigió el valor neto: el original guarda decimales y los oculta con formato `0` (lecciones).
- Script de carga inicial de proveedores: 38 proveedores, 3 sin NIT, 0 sin pareja entre hojas.
- Vibeworkflow consultado (solo lectura): no hay flujo de Libera; relacionado con «Gestión y Aprobación de Facturas de Proveedores».
- Verificación: `npm run lint` y `npm run build` sin errores. Pendiente: conectar Supabase y SAP y validar con Financiera (ficha, secciones 6 y 7).

## 2026-12-17 · Migraciones aplicadas en Servicios y comercial

- Aplicadas por MCP de Supabase: `20261217_financiera_base` y `20261217_financiera_conciliacion_libera` (mismo contenido que `supabase/migrations/`).
- Verificado: schema `financiera` con 11 tablas (todas con RLS), 13 funciones y 3 perfiles sembrados (Consulta general, Cuentas por pagar, Coordinación financiera) con sus permisos.
- Asesor de seguridad de Supabase: sin hallazgos en `financiera` (los que reporta son de otros schemas del proyecto compartido).
- Falta en el panel: exponer `financiera` en la Data API, habilitar Azure y la URL de retorno, primer administrador, carga de proveedores (ficha, sección 6).

## 2026-12-17 · Carga inicial de proveedores

- Cargados **35 de 38** proveedores en `financiera.libera_proveedores` (Servicios y comercial); el trigger dejó 35 eventos de auditoría.
- **No cargados (3): FLEXCO, KOOLL IMPORTACIONES y MADECENTRO**: la hoja LIBERA no trae su NIT y la tabla exige NIT o código SAP. Falta pedir el NIT a Financiera (o resolver el código en SAP) y agregarlos desde «Proveedores» o volviendo a correr el script.
- `scripts/conciliacion-libera-proveedores.mjs` corregido: antes generaba esos 3 con NIT vacío, lo que hacía fallar toda la transacción; ahora los omite y los lista.

## 2026-12-17 · Configuración del entorno

- Administrador inicial: el desarrollador (cuenta corregida; se borró un correo equivocado).
- `.env.local` armado con valores de otros proyectos del escritorio, sin mostrarlos: Supabase de Servicios (verificado que las llaves son de Servicios y comercial); usuario y clave de SAP de Contabilidad (iguales a los de Logística) con compañía **`Firplak_SA`** (decisión del desarrollador).
- **SAP no tiene campo con el CUFE** (desarrollador): `SAP_CAMPO_CUFE` vacío; el CUFE se registra en la app (ficha, pregunta 6).
- **Entra:** se creará una app propia de Financiera; `ENTRA_CLIENT_ID` vacío hasta tenerla (ADR-001).
- `npm run sap:probar` falla con 401 en `Firplak_SA` y `PruebasFirplak`: SAP responde «La conversión del tipo de datos nvarchar en datetime produjo un valor fuera de intervalo» al iniciar sesión. Por revisar con quien administra SAP.
- Más tarde el mismo día: con las credenciales actualizadas por el desarrollador, `npm run sap:probar` **conecta** con `Firplak_SA` (solo lectura). SAP reporta 1.168 facturas de proveedor abiertas.

## 2026-12-17 · Códigos SAP de los proveedores

- `npm run libera:codigos-sap` (nuevo, solo lectura) buscó en SAP los 35 NIT: 29 con un código único (18 con prefijo `PN`, 11 con `AC`) quedaron guardados en `codigo_sap` (29 eventos de auditoría).
- **6 NIT tienen dos códigos en SAP (`AC…-01` y `PN…-01`)** y varios con facturas recientes en ambos. Se dejaron **sin código** a propósito: así la app los busca por NIT y ve las facturas de los dos. Asignarles un código haría perder facturas (ficha, sección 7).

## 2026-12-17 · Login con Microsoft y Data API

- App de Entra nueva para el proyecto de Supabase (no se reutilizó la de Logística ni la de Nexus, que es para Graph). Azure habilitado en Servicios y comercial con la URL del tenant de Firplak; verificado que Supabase redirige a Microsoft con el tenant, el ID de cliente y la URL de retorno correctos.
- Schema `financiera` expuesto en la Data API. Cuidado: el panel ofrece también `Financiera` (mayúscula, vacío) y se expuso primero por error; se corrigió.
- Verificado: un visitante sin sesión (`anon`) recibe «permission denied for schema financiera», como se espera. `/login` responde y las rutas protegidas redirigen al login.

## 2026-12-18 · Historial de cargas desde SharePoint y lista de pendientes real

- App de Entra «Financiera» con permiso **de aplicación** `Sites.Read.All` (con consentimiento de administrador) y secreto nuevo. Lección: Graph no resuelve enlaces compartidos (`/shares`) con permisos de aplicación; se entra por sitio + ruta. Tras el consentimiento hubo 401 intermitentes unos minutos (propagación).
- Descargados **695 archivos de carga** (oct-2023 a dic-2026) de *FPK Tesorería y Cartera › TESORERIA › CONFIRMING › Archivos carga facturas* con `scripts/descargar-sharepoint.mjs` (ahora baja carpetas completas).
- Migración `20261218_financiera_libera_historial.sql` aplicada: tabla `libera_historial` con `clave` = NIT + factura normalizada. Importadas **6.297 filas** con `scripts/conciliacion-libera-historial.mjs` (idempotente). Una fecha imposible (31/11/2025) quedó vacía.
- **45 filas con NIT mal por arrastre en Excel** (NIT +1 fila a fila) corregidas por nombre del proveedor; el original queda en `nit_archivo`. Después de corregir, todos los NIT del historial son de la lista.
- **Los 3 proveedores sin NIT** (FLEXCO, KOOLL, MADECENTRO) se agregaron con NIT tomado de SAP por nombre exacto (un único NIT cada uno). Nunca aparecen en el historial. Lista completa: 38 proveedores, 31 con código SAP.
- La app ahora marca «Ya está en Libera» las facturas de SAP que están en el historial y Pendientes las oculta. Verificado contra SAP: últimos 60 días, 246 facturas → 197 ya en Libera, **49 faltan**; desde el 1 de septiembre, 505 → 91 faltan.

## 2026-12-18 · CUFE automático desde Contabilidad (Facture)

- Fuente encontrada por el desarrollador: Supabase de Contabilidad, proyecto «Visitantes y proveedores» (organización «Otros desarrollos»), tabla `Registro_Facturas` (Nit, Nro_Factura, CUFE), que Contabilidad sincroniza desde Facture. 7.262 facturas, 4.603 con CUFE.
- Prueba (solo lectura): de las 49 facturas que faltan en los últimos 60 días, 48 están en Contabilidad y **44 con CUFE válido de 96**. Control: de 180 facturas ya cargadas que están en ambos lados, 178 tienen el mismo CUFE que el archivo de carga.
- La app ahora toma el CUFE de ahí (`src/lib/conciliacion-libera/contabilidad.ts`): cruza por NIT + factura, valida 96 hexadecimales y, si es válido, la factura queda «Lista para cargar» con origen «Facture (Contabilidad)». Dos CUFE válidos distintos para la misma factura → no se usa ninguno. Lee con la llave **pública** de Contabilidad (`CONTABILIDAD_SUPABASE_URL`, `CONTABILIDAD_SUPABASE_ANON_KEY`), nunca la de servicio.
- Migración `20261218_financiera_libera_cufe_facture.sql`: nuevo origen `facture`.
- **Hallazgo de seguridad para Contabilidad (no se tocó):** la llave pública lee las 7.262 filas de `Registro_Facturas`; esa llave va al navegador, así que la tabla queda abierta a cualquiera que la tenga.

## 2026-12-18 · Proveedores que no se cargan

- FLEXCO, KOOLL IMPORTACIONES y MADECENTRO **no se cargan a Libera** (desarrollador). Se desactivaron (`activo = false`, con nota), no se borraron: dejan de aparecer en la conciliación y se pueden reactivar. Quedan 35 proveedores activos de 38.
- Después, también **ECOFORT y PRIMADERA** (los dos con marca roja en la hoja LIBERA): desactivados igual. Quedan 33 activos de 38. Hipótesis por confirmar con Financiera: la marca roja = no se carga.
- Después, también **ALTAMIRA WATER** (modelo 1, 21 días): desactivado. Quedan 32 activos de 38. Con esto **ningún proveedor de modelo 1 queda activo** (los 4 de modelo 1 —ALTAMIRA, FLEXCO, KOOLL, MADECENTRO— no se cargan); por confirmar con Financiera si «modelo 1» significa que no van por Libera.

## 2026-12-18 · Facturas sin número de factura en SAP

- Error al marcar «no cargar» una factura: SAP no tenía número de factura del proveedor (`NumAtCard` vacío) y `libera_facturas` exigía 1 a 100 caracteres → `libera_facturas_factura_check`. Migración `20261218_financiera_libera_factura_sin_numero.sql`: se permite guardar vacía (para descartarla o registrar su CUFE), pero `libera_generar_carga` la rechaza porque el archivo de Libera necesita FACTURA.
- La app muestra el estado nuevo «Sin número de factura en SAP» (pendiente, no seleccionable para la carga).

## 2026-12-18 · Carga #1 eliminada

- A pedido del desarrollador se eliminó la carga #1 («Archivo de Carga 17 Diciembre.xlsx», 44 facturas, generada y **sin confirmar** en Libera) para generarla desde cero. Las 44 tenían CUFE de Facture y nada registrado a mano. Se borraron la carga, sus filas y la marca «en carga»; queda un evento `eliminar` en `libera_eventos`. La factura descartada antes se conserva. La próxima carga tendrá el número 2.

## 2026-12-18 · Subida automática a Libera (robot asistido)

- Nuevo: después de «Generar archivo», un robot sube la carga a Libera (Edge visible + playwright-core). Libera tiene reCAPTCHA: **no se salta**. El robot escribe usuario y clave y la persona marca «No soy un robot» y da «Ingresar». Detalle en la ficha, sección 6d.
- Antes de «Enviar», el robot compara «Cantidad Facturas» de Libera con la carga y no envía si no coinciden. Confirma la carga sola solo si Libera muestra un éxito claro; si no, queda «Revisar en Libera».
- Cada intento queda en `libera_envios`, con el archivo subido y las capturas en el bucket privado `financiera-libera`. Se ve en la página de la carga y en Historial. Migración `20261218_financiera_libera_envios.sql`, aplicada.
- Restricción: la app debe correr en el equipo de quien hace la carga, porque la ventana de Edge se abre ahí. Pendiente: validar los selectores con el ensayo y hacer el primer envío real.

## 2026-12-18 · Ensayo del robot de Libera hasta antes del «Enviar» final

- El ensayo llegó a la pantalla de filtros con el archivo del 10 de diciembre: Libera leyó 6 facturas, igual que el archivo. No se dio el «Enviar» final.
- Pasos reales y selectores en la ficha (6d). Pasos que no estaban en el proceso descrito: botón «Cargar», aviso «una hoja sola», «Estructura usada previamente» → Sí (desarrollador) y pantalla de homologación de columnas con su propio «Enviar» (desarrollador: se pulsa).
- Regla (desarrollador): nunca cerrar el navegador sin dar «Salir» en Libera; si queda una sesión abierta, la cuenta se bloquea un rato.
- El robot ya no da una carga por enviada por un mensaje en pantalla: la verifica en la «Lista de Procesos de Carga» de Libera (mismo archivo, TERMINADO, mismas facturas, 0 errores).

## 2026-12-18 · Primer envío real a Libera desde la app (carga #2)

- El robot llegó solo hasta el «Enviar» final (Libera leyó 7 facturas = carga). Después de «Enviar», Libera pide confirmar en un cuadro de la página («Confirmar Envío — Resumen… Cantidad Facturas en COP = N … ¿Está seguro?» Sí/No); el robot no lo respondía y el desarrollador dio «Sí» a mano. Libera mostró «File load finished» y la carga apareció en la lista como PENDIENTE.
- Corregido: el robot responde «Sí» solo si el resumen tiene la misma cantidad que la carga (si no, «No»). La verificación compara el nombre sin extensión (Libera lo guarda como «.xls» aunque se suba «.xlsx») y espera hasta 5 minutos a que pase de PENDIENTE a TERMINADO.
- El envío #1 quedó «Revisar en Libera»; la carga #2 se confirma a mano cuando Libera la muestre TERMINADO con 7 facturas y 0 errores.
- Las consultas de facturas a SAP ahora van en serie: en paralelo, Service Layer cortaba conexiones («SAP no respondió»).

## 2026-12-18 · Archivos de carga en SharePoint, sin capturas

- A pedido del desarrollador: el robot ya no toma capturas y la copia del Excel va a SharePoint (*TESORERIA/CONFIRMING/Archivos carga facturas*, donde Financiera guarda las cargas), no a Supabase.
- Permiso: `Sites.ReadWrite.All` (aplicación) en la app de Entra «Financiera» (opción simple elegida por el desarrollador). Tardó ~1 minuto en propagarse (primer intento 403).
- El Excel de la carga #2 se pasó a SharePoint («Archivo de Carga 18 Diciembre.xlsx») y se borró de Supabase; también las 6 capturas. El bucket `financiera-libera` se eliminó y sus políticas se quitaron (migración `20261218_financiera_libera_envios_sin_bucket.sql`).

## 2026-12-21 · Repositorio y despliegue en Vercel

- Código subido a GitHub `FirplakDesarrollador/Financiera`, rama `Milton`; el desarrollador hizo el merge a `main` y Vercel despliega desde `main` (financiera-mu.vercel.app).
- Supabase: se agregó `https://financiera-mu.vercel.app/auth/callback` a las Redirect URLs.
- Login: en el proyecto compartido `auth.users.encrypted_password` es NOT NULL (no es lo estándar de Supabase), así que una cuenta que entra por primera vez con Microsoft falla («Error updating user»). Solo funcionan cuentas que ya existen con correo; Microsoft se vincula al entrar. Mientras el administrador del proyecto no cambie eso, cada persona nueva se crea antes (Admin API, correo confirmado, clave aleatoria no guardada). Creada así la cuenta del aprendiz de Financiera. Ojo: el disparador del CRM la agrega a `CRM_Usuarios` como VENDEDOR.
- La página de conciliación fallaba en Vercel porque el módulo del robot importaba `playwright-core` al inicio y Vercel no empaca `browsers.json`. Ahora Playwright se importa solo al lanzar el robot, y el robot queda apagado cuando corre en Vercel (`process.env.VERCEL`): allí no hay Edge visible para el reCAPTCHA. En Vercel la carga se genera y se sube a Libera a mano (o desde la app corriendo en el PC).

## 2026-12-21 · Robot de Libera en el PC (app en Vercel)

- Pedido del desarrollador: con la app en Vercel no se abría Libera para el reCAPTCHA. Se separó el robot en núcleo (`robot-libera-nucleo.ts`, solo Node + Playwright) y dos modos: «servidor» (como antes, app en el PC) y «pc» (envío en cola + programa local `npm run robot:libera`).
- Migración `20261221_financiera_libera_robot_pc` aplicada: estado `en_cola`, columnas `modo` y `tomado_el`, `libera_iniciar_envio(p_carga, p_modo)` y las funciones `libera_robot_tomar` / `libera_robot_actualizar` (solo `service_role`).
- API `/api/robot-libera/tomar` y `/avance` con llave `LIBERA_ROBOT_TOKEN`; el proxy de login las deja pasar porque validan su propia llave.
- Probado: la API rechaza llaves malas (401) y datos no válidos (400) y no toca envíos que no son del PC (409); la cola en la base, dentro de una transacción revertida (toma una sola vez, avance, «enviada» confirma la carga y escribe el evento). Asesor de seguridad: sin hallazgos nuevos. Falta la prueba con un envío real a Libera.

## 2026-12-21 · Kit del robot de Libera descargable desde la app

- Pedido del desarrollador: poder usar el robot en un PC que no tiene el proyecto. En *Cargas* (con la app en Vercel y permiso «preparar») hay un botón «Robot de Libera para el PC» que descarga un .zip armado en el servidor (`robot-kit.ts` + `src/lib/zip.ts`, sin librerías nuevas). El kit no trae credenciales: la persona llena la llave del robot y las de Libera en `configuracion.env`.
- `next.config.ts`: `outputFileTracingIncludes` para que Vercel incluya el programa y el núcleo del robot en esa ruta (rutas fijas para no incluir todo el proyecto).
- Probado: el .zip abre con Windows (Expand-Archive) y el programa arranca en una carpeta sin el proyecto, con el núcleo convertido a JavaScript. Falta probarlo en un PC real.

## 2026-12-23 · Robot de Libera: el resumen de confirmación se leía doble

- En dos envíos desde el PC el robot respondió «No» porque leyó en el resumen el doble de facturas que tenía la carga. El cuadro «Confirmar Envío» sale en el mismo marco que la barra inferior «Cantidad Facturas en: COP = N», y el robot sumaba los dos números. Ahora lee solo el tramo entre «Resumen de las facturas a procesar» y «desea continuar». El control sigue igual: si no cuadra, responde «No» y no envía. Hay que volver a descargar el kit en el PC.
- Mismo día: con el conteo ya corregido, la carga entró a Libera pero el robot falló después del «Sí»: Libera cierra la ventana de filtros al enviar y el robot esperaba sobre ella. Ahora espera sin usarla, y cualquier falla después del «Sí» queda como «revisar» (ya pudo haber entrado), no como «error», para que nadie la reintente y la duplique.
