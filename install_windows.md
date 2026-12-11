# PaySafe — Guía de instalación en Windows

Esta guía usa PowerShell. Ejecuta los comandos desde la carpeta `peysec`, donde se encuentra `package.json`.

## 1. Instalar los requisitos

- Instala [Node.js 24.x](https://nodejs.org/en/download), versión 24.12 o posterior. El instalador incluye npm.
- Instala [Git para Windows](https://git-scm.com/downloads/win) si vas a clonar el repositorio.
- Para conectarte a Supabase, necesitas la conexión PostgreSQL del proyecto y acceso a la red correspondiente. No necesitas instalar PostgreSQL en tu equipo.
- Docker Desktop es opcional y se utiliza para el despliegue con contenedores Linux.

Abre una nueva ventana de PowerShell y comprueba las versiones:

```powershell
node --version
npm.cmd --version
git --version
```

Los ejemplos usan `npm.cmd` para evitar el bloqueo de `npm.ps1` por la política de ejecución de PowerShell.

## 2. Obtener el proyecto

Si aún no tienes una copia, clona el repositorio y entra en la carpeta que contiene `package.json`:

```powershell
git clone <URL-DEL-REPOSITORIO>
Set-Location '<RUTA-A-LA-CARPETA-PEYSEC>'
```

Sustituye los valores entre `<>` por la URL y la ruta correspondientes. Si ya tienes el proyecto, entra directamente en esa carpeta:

```powershell
Set-Location 'C:\ruta\al\proyecto\peysec'
```

Para actualizar una copia existente, revisa primero tus cambios locales con `git status` y después ejecuta `git pull --ff-only`. Git avisará si algún archivo local impide actualizar.

## 3. Instalar las dependencias

```powershell
npm.cmd ci --ignore-scripts
```

Este comando instala las versiones del archivo `package-lock.json` y reemplaza el contenido de `node_modules`. Tras actualizar el repositorio, vuelve a instalar las dependencias cuando cambie el archivo de bloqueo.

## 4. Configurar el entorno

Crea `.env` a partir del ejemplo si todavía no existe y ábrelo para editarlo:

```powershell
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
notepad .env
```

Para usar una base de Supabase existente, configura `DATABASE_URL` con la conexión PostgreSQL de ejecución del proyecto. Conserva las credenciales en el servidor y en `.env`, sin prefijo `VITE_`. Para desarrollo directo se usan estos valores:

```text
APP_ORIGIN=http://127.0.0.1:5173
API_HOST=127.0.0.1
API_PORT=3001
WEB_PORT=5173
TRUST_PROXY=0
```

Si la base de Supabase ya contiene las tablas y datos, conserva su conexión y omite la preparación inicial. Para una base nueva, configura también `MIGRATION_DATABASE_URL` y `APP_DB_PASSWORD`, y sigue los pasos de [preparación de Supabase](docs/SUPABASE_DEPLOYMENT.md#preparación-del-proyecto-nuevo). La contraseña del rol de ejecución debe tener al menos 24 caracteres.

Sin `DATABASE_URL`, la aplicación usa SQLite local de transición en `.data/paysafe.sqlite`. Esta base es independiente de Supabase y no se sincroniza automáticamente.

## 5. Iniciar la aplicación

```powershell
npm.cmd run dev
```

Abre [http://127.0.0.1:5173](http://127.0.0.1:5173). La API se inicia en `http://127.0.0.1:3001` y Vite en el puerto 5173 con la configuración indicada. Para detener ambos procesos, presiona `Ctrl+C` en la terminal.

En otra ventana de PowerShell puedes comprobar la conexión de la API:

```powershell
Invoke-RestMethod 'http://127.0.0.1:5173/api/health'
```

La respuesta debe mostrar `ready` como `True`.

## 6. Validar y compilar

```powershell
npm.cmd run typecheck
npm.cmd run check
npm.cmd run build
npm.cmd run validate
```

`validate` ejecuta pruebas, controles de arquitectura y compilación. Para pruebas de navegador, instala Chromium de Playwright y detén antes el servidor de uso manual:

```powershell
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

## Problemas frecuentes

| Problema | Acción |
| --- | --- |
| PowerShell bloquea `npm.ps1` | Usa `npm.cmd` y `npx.cmd` como en esta guía. |
| Vite no encuentra `jsqr` u otra dependencia | Detén la aplicación, ejecuta `npm.cmd ci --ignore-scripts` y vuelve a iniciarla. |
| `Origen no permitido` | Abre la aplicación con el mismo origen configurado en `APP_ORIGIN`, incluidos host y puerto. |
| Fallo de conexión a Supabase | Revisa `DATABASE_URL`, acceso de red y permisos del usuario PostgreSQL. La aplicación no cambia automáticamente a SQLite si falla PostgreSQL. |
| Tablas o migraciones pendientes | Revisa la [guía de Supabase](docs/SUPABASE_DEPLOYMENT.md) antes de ejecutar migraciones administrativas. |

Para desplegar con Docker Desktop, consulta las instrucciones de contenedores y las variables de dominio en el [README](README.md).
