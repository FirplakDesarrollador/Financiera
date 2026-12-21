import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { crearZip, type ArchivoZip } from "@/lib/zip";

// Kit del robot de Libera para un PC sin el proyecto (se descarga desde la app, Cargas › «Robot de Libera para el PC»).
// Trae el programa del PC y el núcleo del robot ya en JavaScript, un package.json con solo playwright-core (usa el Edge
// de Windows, no descarga navegadores), la plantilla de configuración SIN credenciales y accesos de doble clic.
// En el PC solo hace falta Node.js LTS. Ficha: llm-wiki/procesos/conciliacion-libera.md, sección 6d.
// Los dos archivos fuente se incluyen en el despliegue con outputFileTracingIncludes (next.config.ts).

const CARPETA = "Robot de Libera";
const VERSION_PLAYWRIGHT = "1.66.1";

const crlf = (texto: string) => texto.replace(/\r?\n/g, "\r\n");

type QuitarTipos = (codigo: string, opciones: { mode: "strip" }) => string;

// Rutas fijas (no armadas en tiempo de ejecución) para que Next no incluya todo el proyecto en el despliegue.
const leerPrograma = () => fs.readFile(path.join(process.cwd(), "scripts", "robot-libera-pc.mjs"), "utf8");
const leerNucleo = () => fs.readFile(path.join(process.cwd(), "src", "lib", "conciliacion-libera", "robot-libera-nucleo.ts"), "utf8");
const sinCr = (texto: string) => texto.replace(/\r\n/g, "\n");

export async function armarKitRobot(financieraUrl: string): Promise<{ nombre: string; zip: Buffer }> {
  const modulo = (await import("node:module")) as unknown as { stripTypeScriptTypes?: QuitarTipos };
  if (!modulo.stripTypeScriptTypes) throw new Error("Este servidor no puede convertir el robot a JavaScript (Node.js muy antiguo).");

  const [programaTs, nucleoTs] = (await Promise.all([leerPrograma(), leerNucleo()])).map(sinCr);
  const importacion = `const NUCLEO = "../src/lib/conciliacion-libera/robot-libera-nucleo.ts";`;
  if (!programaTs.includes(importacion)) throw new Error("El programa del robot cambió: no se encontró la importación del núcleo.");
  const programa = programaTs.replace(importacion, `const NUCLEO = "./robot-libera-nucleo.mjs";`);
  const nucleo = modulo.stripTypeScriptTypes(nucleoTs, { mode: "strip" });

  const version = (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7);
  const fecha = new Date().toISOString().slice(0, 10);

  const archivos: ArchivoZip[] = [
    { nombre: `${CARPETA}/robot-libera.mjs`, contenido: programa },
    { nombre: `${CARPETA}/robot-libera-nucleo.mjs`, contenido: nucleo },
    {
      nombre: `${CARPETA}/package.json`,
      contenido: JSON.stringify({
        name: "robot-libera-pc", private: true, type: "module", description: "Robot de Libera para el PC (Financiera Firplak)",
        scripts: { start: "node robot-libera.mjs" }, dependencies: { "playwright-core": VERSION_PLAYWRIGHT },
      }, null, 2) + "\n",
    },
    {
      nombre: `${CARPETA}/configuracion.env`,
      contenido: crlf(`# Configuración del robot de Libera en este PC. Llena los valores después del «=», sin comillas.
# Este archivo queda con claves en texto plano: guárdalo solo en el PC de quien hace la carga y no lo compartas.

# Dirección de la app de Financiera (ya viene llena).
FINANCIERA_URL=${financieraUrl}

# Llave del robot: la MISMA que está en Vercel como LIBERA_ROBOT_TOKEN. Pídesela al administrador de la plataforma.
LIBERA_ROBOT_TOKEN=

# Credenciales de Libera (By Finaktiva).
LIBERA_URL=
LIBERA_USUARIO=
LIBERA_CLAVE=
`),
    },
    {
      nombre: `${CARPETA}/Iniciar robot de Libera.cmd`,
      contenido: crlf(`@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Robot de Libera - Financiera Firplak
where node >nul 2>nul
if errorlevel 1 (
  echo Falta instalar Node.js LTS: https://nodejs.org  ^(instálalo y vuelve a abrir este archivo^)
  pause
  exit /b 1
)
if not exist "node_modules\\playwright-core" (
  echo Primera vez: instalando lo necesario. Tarda unos segundos...
  call npm install --omit=dev --no-audit --no-fund --loglevel=error
  if errorlevel 1 (
    echo No se pudo instalar. Revisa la conexión a internet y vuelve a intentar.
    pause
    exit /b 1
  )
)
node robot-libera.mjs
echo.
echo El robot se cerró.
pause
`),
    },
    {
      nombre: `${CARPETA}/Agregar al inicio de Windows.cmd`,
      contenido: crlf(`@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$a = Join-Path ([Environment]::GetFolderPath('Startup')) 'Robot de Libera.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($a); $s.TargetPath = Join-Path (Get-Location) 'Iniciar robot de Libera.cmd'; $s.WorkingDirectory = (Get-Location).Path; $s.WindowStyle = 7; $s.Save()"
if errorlevel 1 (
  echo No se pudo crear el acceso directo.
) else (
  echo Listo: el robot de Libera arrancará solo, minimizado, cada vez que inicies sesión en Windows.
  echo Para quitarlo, borra "Robot de Libera" de la carpeta de Inicio ^(Win+R, shell:startup^).
)
pause
`),
    },
    {
      nombre: `${CARPETA}/LÉAME.txt`,
      contenido: crlf(`ROBOT DE LIBERA PARA EL PC — Financiera Firplak
Versión ${version} · descargado el ${fecha}

Qué hace
  Cuando en la app de Financiera se genera un archivo de carga (o se pulsa «Subir a Libera»), este programa abre
  Microsoft Edge en este PC con Libera, escribe el usuario y la clave, y espera a que marques «No soy un robot» y des
  «Ingresar». Después sigue solo: sube el archivo, verifica la cantidad de facturas, envía, confirma en la lista de
  procesos de carga de Libera y da «Salir». La app muestra cada paso en la página de la carga.

Instalación (una sola vez)
  1. Instala Node.js versión LTS desde https://nodejs.org (siguiente, siguiente, finalizar).
  2. Copia esta carpeta «${CARPETA}» a un lugar fijo, por ejemplo Documentos.
  3. Abre «configuracion.env» con el Bloc de notas y llena LIBERA_ROBOT_TOKEN, LIBERA_URL, LIBERA_USUARIO y
     LIBERA_CLAVE. Guarda.
  4. Doble clic en «Iniciar robot de Libera.cmd». La primera vez instala lo necesario.
     Debe decir «Robot de Libera listo…». Deja esa ventana abierta (puedes minimizarla).
  5. Opcional: doble clic en «Agregar al inicio de Windows.cmd» para que arranque solo al iniciar sesión.

Uso diario
  - Con el robot abierto, genera la carga en la app. En unos segundos se abre Libera: marca «No soy un robot» e
    «Ingresar» (tienes 5 minutos).
  - Si el robot no está abierto, la app espera 15 minutos y luego cancela el envío; lo puedes reintentar.
  - NUNCA cierres la ventana de Libera sin dar «Salir»: Libera bloquea la cuenta un tiempo si la sesión queda abierta.
  - Para cerrar el robot: Ctrl+C en su ventana. Si hay un envío en curso, espera a que termine.

Actualizar
  Descarga el kit otra vez desde la app y reemplaza todo MENOS «configuracion.env» (ahí están tus claves).

Seguridad
  «configuracion.env» guarda claves en texto plano. Solo en el PC de quien hace la carga, con su sesión de Windows.
  Si la llave se filtra, el administrador la cambia en Vercel y aquí; la anterior deja de servir.
`),
    },
  ];

  return { nombre: "Robot de Libera.zip", zip: crearZip(archivos) };
}
