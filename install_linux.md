# PaySafe — Guía de instalación en Linux (Ubuntu/Debian)

## Requisitos previos

- **Sistema:** Ubuntu 24.04 LTS o Debian-based
- **Node.js:** Versión **24.x** o posterior (el proyecto requiere `node: ">=24"`)
- **npm:** Viene incluido con Node.js
- **Docker** (opcional, para despliegue en producción)
- **Supabase account** (necesario para la base de datos PostgreSQL)

---

## 1. Instalar Node.js 24.x

Este proyecto requiere Node.js 24.x. En Ubuntu 24.04, la forma recomendada es usar el repositorio NodeSource:

```bash
# Agregar repositorio NodeSource para Node 24
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -

# Instalar Node 24
sudo apt-get update
sudo apt-get install -y nodejs
```

**Verificar instalación:**

```bash
node -v    # debe mostrar v24.x.x
npm -v     # debe mostrar versión reciente
```

*Alternativa:* Si ya usas `nvm` o `fnm`, puedes cambiar a Node 24 directamente:
```bash
nvm use 24     # o: fnm use 24
```

---

## 2. Clonar y entrar al proyecto

```bash
git clone <url-del-repositorio>
cd peysafe
```

---

## 3. Instalar dependencias

Siempre usa `npm ci` para una instalación limpia y reproducible (usa el `package-lock.json` exacto):

```bash
npm ci
```

*Nota:* Si `npm ci` falla por permisos o corrupción, usa `npm install` como fallback.

---

## 4. Configurar variables de entorno

1. Copiar el archivo de ejemplo:
   ```bash
   cp .env.example .env
   ```

2. Editar `.env` con tus datos de Supabase. Los campos obligatorios:

   | Variable | Descripción |
   |---|---|
   | `DATABASE_URL` | Conexión PostgreSQL a Supabase (usando `paysafe_runtime` user) |
   | `APP_ORIGIN` | Origen web para desarrollo: `http://127.0.0.1:5173` |
   | `API_HOST` / `API_Port` | API: `127.0.0.1` / `3001` |
   | `WEB_PORT` | Puerto Vite: `5173` |
   | `APP_DOMAIN` | Dominio sin protocolo (ej. `cobros.tudominio.com`) |
   | `TRUST_PROXY` | `0` para desarrollo directo, `1` detrás de proxy Caddy/Compose |

   *Ejemplo `DATABASE_URL` (conexión directa):*
   ```
   postgres://paysafe_runtime:TU_PASSWORD_AQUI@db.abcdefghij.supabase.co:5432/postgres
   ```

   *Importante:* No agregues prefijo `VITE_` a estas credenciales. Mantén `paysafe` fuera de los esquemas expuestos en Supabase Data API.

3. **Opcional:** Si necesitas SSL/CA de Supabase:
   ```bash
   PGSSL_CA_FILE=.data/prod-ca-2021.crt
   ```
   y coloca el certificado en la ruta indicada.

---

## 5. Preparar la base de datos (Supabase)

1. Crear un proyecto nuevo en [Supabase Dashboard](https://supabase.com/dashboard)
2. Ejecutar migraciones administrativas:

```bash
npm run db:migrate
npm run db:runtime-role
```

3. Después de las migraciones, configura `DATABASE_URL` en `.env` con la contraseña de `APP_DB_PASSWORD`.

*Para una base nueva vacía:* Es obligatorio correr los dos comandos arriba antes de iniciar la app.

*Si Supabase ya tiene tus tablas:* Omite la preparación y las cargas iniciales. Solo asegúrate de que la conexión de ejecución funcione.

---

## 6. Iniciar en desarrollo

```bash
npm run dev
```

Esto levanta simultáneamente:
- **API Node** en `http://127.0.0.1:3001` (backend)
- **Vite dev server** en `http://127.0.0.1:5173` (frontend)

Abre tu navegador en `http://127.0.0.1:5173`.

*Para detener:* Presiona `Ctrl+C` en la terminal.

---

## 7. Verificar que funciona

Comprobar la salud de la API:

```bash
curl --fail http://127.0.0.1:5173/api/health
```

Debería devolver `{"ready":true}`.

---

## 8. Despliegue con Docker Compose (producción)

```bash
# Configurar .env con APP_DOMAIN y DATABASE_URL
# Verificar que Docker y Docker Compose funcionen
docker version
docker compose version

# Iniciar con CA si la necesitas:
docker compose -f compose.yaml -f deploy/compose.ca.yaml up -d --build

# O sin CA:
docker compose up -d --build
```

La app quedará disponible en `https://<tu-dominio>`.

---

## Solución de problemas habituales

| Problema | Solución |
|---|---|
| `npm ci` falla con errores de permisos | Usa `sudo npm ci` o corrige propietario de la carpeta |
| Error de certificado PostgreSQL | Configura `PGSSL_CA_FILE` en `.env` y monta el certificado en Docker |
| `Origen no permitido` en el navegador | Verifica que `APP_ORIGIN` en `.env` sea exactamente `http://127.0.0.1:5173` |
| Compose pide `APP_DOMAIN` | Completa el dominio en `.env`, sin `https://` ni rutas |
| Node 18 errores de `.ts` | Actualiza a Node 24.x (ver paso 1) |
| `schema_migrations` o tablas faltantes | Ejecuta `npm run db:migrate` y `npm run db:runtime-role` |

---

## Comandos útiles después de instalado

```bash
# Verificar tipo y estructura
npm run typecheck

# Revisar configuración VSA
npm run check

# Compilar para producción
npm run build

# Validación completa (pruebas + check + build)
npm run validate
```