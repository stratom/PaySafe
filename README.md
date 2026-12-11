# PaySafe

<img width="1600" height="757" alt="WhatsApp Image 2026-12-09 at 6 53 02 PM" src="https://github.com/user-attachments/assets/bdbbf546-16c2-4559-9849-bd503a6e196a" />

PaySafe es una aplicación web multiusuario y multicomercio enfocada en apoyar la prevención de fraudes durante los cobros. Su módulo Guardián ayuda a revisar solicitudes mediante reglas configurables y permite verificar enlaces y códigos QR CoDi antes de pagar. Una cuenta puede comprar y administrar varios comercios; cada comercio conserva sus registros y permisos.

**Creadores:** Aldo Montes de Oca y Ramsés Avilés Reyes.

Desde una misma cuenta, las personas pueden consultar sus solicitudes y movimientos, mientras que los comercios pueden crear y dar seguimiento a cobros, compartir enlaces por WhatsApp y administrar el acceso de su equipo. Analítica presenta indicadores de la actividad y Calendario ayuda a organizar citas y recursos.

Guardián acompaña estas operaciones con reglas de importe y frecuencia, observaciones y herramientas para comprobar enlaces y códigos QR CoDi. Sus verificaciones ayudan a revisar una operación antes de continuar y no constituyen una garantía de ausencia de fraude.

El acceso de demostración permite explorar comercios, solicitudes y citas de ejemplo. Actualmente se puede entrar mediante el formulario con la cuenta demo configurada en la base de datos; el botón «Entrar como Jose (Demo)» requiere correcciones. Para probar un pago se necesita una integración PEY configurada y una prueba autorizada. Las solicitudes de ejemplo no representan pagos confirmados.

React/TypeScript/Vite en el navegador, API Node y PostgreSQL administrado por Supabase. La API guarda los datos directamente en Supabase. SQLite está disponible para desarrollo local de transición y pruebas; no es un paso intermedio ni se sincroniza automáticamente con Supabase.

https://github.com/user-attachments/assets/4ef6c874-f207-4acd-921e-d1b8ac826940

## Cobro QR Pey 
- cobro con QR 

https://github.com/user-attachments/assets/7fa1174c-9cae-4f5a-a553-68368dd2ff34


## Contenido

- [Capacidades](#capacidades)
- [Requisitos](#requisitos)
- [Instalación en Windows](#instalación-en-windows--powershell)
- [Configurar Supabase](#configurar-supabase)
- [Iniciar en desarrollo](#iniciar-en-desarrollo--windows)
- [Desplegar con Docker Compose](#desplegar-con-docker-compose--windows)
- [Pruebas](#pruebas)
- [Módulos, rutas y datos](#módulos-rutas-y-datos)
- [Integraciones](#integraciones)
- [Arquitectura y documentación](#arquitectura-y-documentación)

## Capacidades

- **Cuenta y comercios:** acceso con cuenta personal, selección de espacios y membresías con roles por comercio.
- **Cobros y movimientos:** creación y seguimiento de solicitudes, saldos e historial. Los instrumentos de pago dependen de la configuración del proveedor PEY.
- **Compartición y pedidos:** enlaces de cobro para compartir mediante WhatsApp y flujos de pedidos con chat interno.
- **Guardián:** evalúa importes y frecuencia de solicitudes, solicita confirmación o detiene la creación según las reglas del comercio, y permite revisar observaciones y verificar enlaces y QR CoDi. Sus resultados apoyan la revisión y no garantizan la ausencia de fraude. Consulta la [especificación de Guardián](src/features/fraud-shield/SPEC.md).
- **Calendario y analítica:** citas, recursos e indicadores derivados de los datos autorizados.

Las operaciones privadas se autorizan en la API. Consulta las especificaciones de cada módulo en `src/features/<módulo>/SPEC.md` para sus reglas y limitaciones.

## Requisitos

| Modalidad | Requisitos |
| --- | --- |
| Desarrollo o tareas administrativas | Node **24.12 o posterior de la rama 24.x**, npm incluido y acceso a Supabase si se configura PostgreSQL |
| Despliegue con contenedores | Docker con motor de contenedores Linux y el comando `docker compose`; Supabase preparado, dominio y puertos 80/443 disponibles |
| Pruebas de navegador | Dependencias de desarrollo y Chromium de Playwright |

Instala Node desde sus [descargas oficiales](https://nodejs.org/en/download), seleccionando la rama 24.x para coincidir con los Dockerfiles. No se necesita instalar PostgreSQL en el equipo para utilizar Supabase. Docker compila e instala las dependencias dentro de las imágenes; Node en el host solo es necesario si también se ejecutan desarrollo, migraciones o cargas desde ese host.

Todos los comandos siguientes se ejecutan desde **`peysec`**, la carpeta que contiene `package.json` y `compose.yaml`. Sustituye las rutas y dominios de ejemplo por los tuyos.

## Instalación en Windows — PowerShell

Instala Node y abre una terminal nueva. Para usar contenedores, instala [Docker Desktop para Windows](https://docs.docker.com/desktop/setup/install/windows-install/), configura el motor WSL 2 para contenedores Linux y mantén Docker Desktop iniciado.

La [guía de instalación de Windows](install_windows.md) describe el procedimiento paso a paso y los errores habituales de PowerShell.

```powershell
Set-Location 'C:\ruta\al\proyecto\peysec'
node --version
npm --version
npm ci --ignore-scripts
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
notepad .env
```

Si PowerShell bloquea `npm.ps1`, utiliza `npm.cmd` y `npx.cmd` en lugar de `npm` y `npx`. Conserva tu `.env` actual si ya tiene la conexión configurada. Continúa con [Configurar Supabase](#configurar-supabase).

## Configurar Supabase

La aplicación se conecta por PostgreSQL con `pg`, usando el esquema privado `paysafe`. La autenticación sigue siendo de PaySafe: contraseñas con scrypt y sal individual, sesiones en cookies HttpOnly y permisos comprobados por la API. Las cuentas están en `paysafe.access_users`, no en Supabase Authentication.

### Variables de `.env`

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión PostgreSQL con el usuario restringido `paysafe_runtime`. La utiliza la aplicación |
| `MIGRATION_DATABASE_URL` | Conexión administrativa para migrar, importar y cargar datos; no se entrega al contenedor de la API |
| `APP_DB_PASSWORD` | Contraseña del rol `paysafe_runtime`, de al menos 24 caracteres, utilizada al crearlo o actualizarlo administrativamente |
| `PGSSL_CA_FILE` | Ruta a la CA de Supabase cuando sea necesaria para verificar TLS |
| `DB_POOL_MAX` | Conexiones máximas por proceso; valor predeterminado `5`, rango admitido `1` a `50` |
| `APP_ORIGIN` | Origen web exacto para ejecución directa; en desarrollo `http://127.0.0.1:5173` |
| `API_HOST` / `API_PORT` | Dirección y puerto de la API; desarrollo: `127.0.0.1` / `3001` |
| `WEB_PORT` | Puerto de Vite en desarrollo; predeterminado `5173` |
| `APP_DOMAIN` | Dominio sin protocolo ni ruta para Compose, por ejemplo `cobros.tudominio.com` |
| `TRUST_PROXY` | `0` para ejecución directa; Compose establece `1` detrás de su proxy Caddy |
| `DATABASE_PATH` | Archivo SQLite cuando no existe `DATABASE_URL`; predeterminado `.data/paysafe.sqlite` |

Obtén las conexiones desde **Connect** en Supabase siguiendo su [guía de conexión](https://supabase.com/docs/guides/database/connecting-to-postgres). Utiliza conexión directa si la red del servidor la alcanza, o Session pooler si necesitas esa alternativa. Conserva el host y puerto indicados para la modalidad elegida. En conexión directa el usuario de ejecución es `paysafe_runtime`; en Session pooler normalmente es `paysafe_runtime.REFERENCIA_DEL_PROYECTO`. Codifica los caracteres reservados de la contraseña al construir la URL.

Las claves `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y otras claves del SDK no sustituyen la contraseña PostgreSQL y no son utilizadas por esta implementación. Tampoco se usan `SESSION_SECRET` ni `ADMIN_INITIAL_*`: las cuentas se registran desde la interfaz o se conservan mediante la importación.

El `.env` y los archivos de `.data` son privados y están excluidos de Git y del contexto Docker. Las credenciales de base se utilizan solo en el servidor; no deben llevar prefijo `VITE_`. Mantén `paysafe` fuera de los esquemas expuestos en Supabase Data API.

### Base existente o instalación nueva

**Si Supabase ya contiene tus tablas y datos**, conserva la conexión de ejecución y omite la preparación y las cargas iniciales. Reiniciar o desplegar la aplicación no requiere volver a importar datos ni cambiar contraseñas.

**Para una base nueva vacía**, configura primero `MIGRATION_DATABASE_URL`, `APP_DB_PASSWORD` y la CA si corresponde. Ejecuta:

```sh
npm run db:migrate
npm run db:runtime-role
```

Después configura `DATABASE_URL` con `paysafe_runtime` y la contraseña de `APP_DB_PASSWORD`. Las migraciones se aplican con checksums; no se ejecutan al arrancar. El rol de la API puede operar datos, pero no crear tablas ni ejecutar migraciones.

Para conservar una base SQLite anterior, usar el SQL completo desde SQL Editor o cargar los cinco comercios acordados, sigue la [guía de migración y cargas](docs/SUPABASE_DEPLOYMENT.md). El paquete SQL ya crea el rol de ejecución: utiliza la contraseña de su plantilla y no lo combines con otra carga inicial.

Los cinco comercios y sus solicitudes/citas de ejemplo son registros persistidos y editables. La carga es explícita e idempotente; no corre al iniciar. No crea pagos bancarios ni envíos confirmados. Los nuevos comercios creados desde la interfaz comienzan sin solicitudes ni movimientos.

### Certificado TLS

Si aparece un error de cadena de certificados, obtén la CA de Supabase desde la configuración SSL de la base y guárdala, por ejemplo, en `.data/prod-ca-2021.crt`. Configura en `.env` una ruta válida en el equipo:

```dotenv
PGSSL_CA_FILE=.data/prod-ca-2021.crt
```

El código actual usa TLS para conexiones remotas y verifica el certificado cuando se configura `PGSSL_CA_FILE`; sin esa variable desactiva la verificación del certificado. En Docker debes montar el certificado con el archivo Compose adicional descrito más abajo.

## Iniciar en desarrollo — Windows

Una vez completado `.env`, ejecuta:

```sh
npm run dev
```

Abre [PaySafe local](http://127.0.0.1:5173). El comando carga `.env` e inicia Vite y la API. Usa ese mismo host en el navegador: `localhost` y `127.0.0.1` son orígenes distintos. Puedes entrar con tus cuentas existentes o registrarte y crear comercios desde el selector de espacios. Detén ambos procesos con `Ctrl+C`.

Comprobar la conexión mediante el proxy web:

```powershell
# Windows / PowerShell
Invoke-RestMethod -Uri 'http://127.0.0.1:5173/api/health'
```

El estado correcto devuelve `ready: true`. Si PostgreSQL falla, la aplicación detiene la operación; no cambia automáticamente a SQLite. Sin `DATABASE_URL`, solo el entorno local puede utilizar SQLite de transición, separado de Supabase.

Para compilar, ejecuta `npm run build`. `npm run start:api` inicia solo la API y `npm run preview` sirve el compilado en `4173`: requiere la API iniciada con `APP_ORIGIN=http://127.0.0.1:4173`. Para despliegue HTTPS utiliza Compose.

## Desplegar con Docker Compose — Windows

### Archivos y servicios

| Archivo | Responsabilidad |
| --- | --- |
| [Dockerfile.api](Dockerfile.api) | API Node 24, usuario `node`, dependencias de ejecución y healthcheck |
| [Dockerfile.web](Dockerfile.web) | Compilación de React y servicio web Caddy |
| [compose.yaml](compose.yaml) | API y web en una red interna; publica 80/443 y conserva certificados de Caddy en volúmenes |
| [deploy/Caddyfile](deploy/Caddyfile) | HTTPS, rutas de React y proxy `/api` a la API |
| [deploy/compose.ca.yaml](deploy/compose.ca.yaml) | Montaje de la CA de Supabase en modo de solo lectura |
| [.dockerignore](.dockerignore) | Excluye secretos, bases locales y salidas del contexto de construcción |

Compose utiliza la base remota de Supabase; no crea otro contenedor PostgreSQL. La API no publica el puerto `3001` al host y recibe solo la conexión de ejecución. El frontend compilado accede a `/api` mediante Caddy.

Para habilitar PEY, configura en `.env` las variables `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` y, cuando corresponda, `PEY_BANK_ACCOUNT_ID` y `PEY_BASE_URL`. Compose las entrega únicamente a la API. Las opciones `PEY_TEST_AMOUNT`, `PEY_TEST_CREDIT_MODE` y `PEY_ALLOW_TEST_AMOUNT` controlan las pruebas según la [especificación de pagos](src/features/payments/SPEC.md).

### Preparar el despliegue

1. Comprueba que Docker está funcionando. En Windows, inicia Docker Desktop con contenedores Linux.
2. Configura en `.env` `DATABASE_URL` y `APP_DOMAIN=cobros.tudominio.com`. Utiliza tu dominio real, con DNS apuntando al servidor y acceso entrante a 80/443. Compose construye `APP_ORIGIN` como `https://` seguido del dominio y activa cookies seguras.
3. Si necesitas CA, configura `PGSSL_CA_FILE` con la ruta del certificado **en el host**. El montaje lo presenta dentro del contenedor en `/run/certs/supabase.crt`; no pongas esa ruta interna como origen del archivo en el host.
4. Verifica los comandos en PowerShell:

```sh
docker version
docker compose version
```

`docker version` debe mostrar tanto cliente como servidor. Un error de conexión al motor se resuelve antes de construir o iniciar los servicios.

### Iniciar con CA de Supabase

Utiliza esta variante cuando hayas configurado `PGSSL_CA_FILE`, como en la conexión local actual:

```sh
docker compose -f compose.yaml -f deploy/compose.ca.yaml config --quiet
docker compose -f compose.yaml -f deploy/compose.ca.yaml up -d --build
docker compose -f compose.yaml -f deploy/compose.ca.yaml ps
docker compose -f compose.yaml -f deploy/compose.ca.yaml logs --tail=100 api web
```

Si la conexión no necesita una CA adicional, utiliza la configuración base:

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api web
```

Abre `https://cobros.tudominio.com`, sustituyendo el dominio por el configurado. Comprueba también `/api/health` y el acceso con tu cuenta. Caddy espera al estado saludable de la API antes de iniciar la web.

### Actualizar y detener

Conserva los mismos argumentos `-f` de la variante que uses. Ejemplo con CA:

```sh
# Reconstruir después de actualizar el código
docker compose -f compose.yaml -f deploy/compose.ca.yaml up -d --build

# Detener los servicios conservando los volúmenes de Caddy
docker compose -f compose.yaml -f deploy/compose.ca.yaml down
```

Las actualizaciones de esquema se ejecutan por separado con `npm run db:migrate` y credencial administrativa, conforme a la [guía de operación](docs/SUPABASE_DEPLOYMENT.md). Reconstruir o detener contenedores conserva los datos remotos de Supabase. Para cambiar de dominio se inicia sesión nuevamente; las cuentas y contraseñas permanecen.

`APP_DOMAIN=localhost` sirve para una comprobación HTTPS local, pero requiere confiar explícitamente en la CA local de Caddy. Para acceso público utiliza tu dominio real.

**Estado de verificación — 2 de diciembre de 2026:** conexión local a Supabase comprobada y configuración Compose base/con CA validada usando un dominio temporal. El build y arranque real de contenedores siguen pendientes porque el motor Docker no estaba iniciado.

## Comprobaciones y problemas habituales

| Situación | Revisar |
| --- | --- |
| Compose pide `APP_DOMAIN` | Completar el dominio en `.env`, sin `https://` ni rutas |
| Docker no conecta con el motor | Docker Desktop o servicio Docker Engine iniciado y accesible para tu usuario |
| Error de certificado PostgreSQL | Archivo CA existente y, en contenedores, uso de `deploy/compose.ca.yaml` |
| Tiempo de espera o error al conectar a Supabase | Host, puerto, usuario, contraseña y conectividad de la modalidad elegida; revisar Session pooler si la conexión directa no es alcanzable desde esa red |
| No existe `schema_migrations` o faltan tablas | Preparación del esquema en el proyecto correcto; ejecutar migraciones administrativas según la guía |
| `Origen no permitido` al guardar o iniciar sesión | Coincidencia exacta entre dirección del navegador y `APP_ORIGIN`; reiniciar el proceso tras cambiar `.env` |
| Contenedor web esperando a la API | Consultar logs de `api`; revisar conexión y healthcheck antes de Caddy |
| No aparecen cuentas en Supabase Authentication | PaySafe utiliza `paysafe.access_users` y autenticación propia |

## Pruebas

```sh
npm run validate
```

`validate` ejecuta pruebas de API/UI, controles VSA y compilación, incluidas las pruebas PostgreSQL. `npm run test:postgres` permite repetir solo ese grupo, con PostgreSQL embebido aislado por defecto. Una base externa de pruebas se configura según la [guía](docs/SUPABASE_DEPLOYMENT.md).

Para las pruebas de navegador, detén primero `npm run dev`. Instala Chromium y ejecuta:

```powershell
# Windows / PowerShell
npx playwright install chromium
npm run test:e2e
```

Las pruebas de navegador usan puertos `5183`/`3011` y SQLite independiente en `.cache`; no usan los datos de la aplicación. Después puedes volver a iniciar `npm run dev`. Estas pruebas no certifican un despliegue Docker ni integraciones bancarias.

## Módulos, rutas y datos

| Área | Rutas principales |
| --- | --- |
| Acceso y selector | `/login`, `/register`, `/spaces` |
| Cuenta | `/account`, `/account/movements`, `/account/whatsapp`, `/account/settings` |
| Comercio | `/merchant`, `/merchant/movements`, `/merchant/whatsapp`, `/merchant/settings`, `/merchant/team` |
| Guardián, Analítica y Calendario | `/account/guardian`, `/account/analytics`, `/account/calendar` y equivalentes bajo `/merchant` |
| Enlaces públicos | `/business/:slug`, `/pay/:token` |

`/account/profile` redirige a Configuración. Las rutas antiguas `reports`/`informes` redirigen a Analítica. Equipo y administración comercial requieren membresía y permisos; el selector de la interfaz no concede acceso por sí mismo.

Guardián comprueba enlaces propios y reglas locales; propietario/administrador gestionan umbrales y revisiones. Analítica deriva indicadores y CSV de solicitudes/movimientos autorizados; el módulo técnico se llama `reporting` y no duplica el libro financiero. Calendario administra recursos, citas, capacidad, bloqueos, series semanales, estados, historial e ICS; cada comprador consulta únicamente sus citas.

El comprador autenticado puede solicitar un cobro desde el enlace de un comercio y consultarlo en su cuenta. Una solicitud anónima no se atribuye después por coincidencia de nombre, teléfono o correo. La consulta entre navegadores requiere acceder al mismo servidor. Las antiguas claves `paysafe:v2:` del navegador se conservan sin utilizarse ni reasignarse a nuevos usuarios.

## Integraciones

La integración PEY implementa emisión de instrumentos CoDi y enlaces de pago, recepción de webhooks y conciliación. Requiere configuración del servidor y acceso al proveedor; sin `PEY_API_KEY` la emisión se rechaza. Su configuración no acredita que se haya realizado o confirmado un pago. Consulta la [especificación de pagos](src/features/payments/SPEC.md).

WhatsApp abre enlaces para compartir manualmente y no envía mensajes en segundo plano. Los QR de solicitud pueden abrir una página web; los instrumentos CoDi son emitidos por PEY. Guardián y la cuenta receptora configurada no constituyen verificación bancaria.

La verificación de correo, recuperación de contraseña, sincronización externa de calendario y recordatorios requieren sus proveedores. Las invitaciones al equipo se comparten manualmente mediante un enlace de un uso para la cuenta destinataria. Varias instancias de la API requieren revisar límites compartidos y operación antes de desplegarse.

## Arquitectura y documentación

Cada módulo VSA mantiene su `SPEC.md` junto al código y posee sus reglas y datos. La composición conecta contratos públicos; la API autoriza identidad, comercio y acción. Los cambios de comportamiento actualizan código y specs conforme a [AGENTS.md](AGENTS.md).

| Ubicación | Contenido |
| --- | --- |
| `src/features/` | Módulos de negocio, contratos y especificaciones |
| `src/app/` | Composición de la aplicación y servidor |
| `src/platform/` | Servicios técnicos compartidos |
| `src/ui/` | Componentes de interfaz compartidos |
| `tests/` | Pruebas automatizadas |
| `supabase/migrations/` | Migraciones versionadas de PostgreSQL |
| `docs/` | Documentación de producto, arquitectura y operación |

Consulta [producto](docs/PROJECT_SPEC.md), [arquitectura](docs/ARCHITECTURE.md), [flujos](docs/UX_FLOWS.md), [decisiones](docs/DECISIONS.md), [plan](docs/IMPLEMENTATION_PLAN.md), [instrucciones de implementación](docs/IMPLEMENTATION_PROMPT.md), [controles VSA](docs/ARCHITECTURE_CHECKS.md) y [migración y despliegue](docs/SUPABASE_DEPLOYMENT.md).
