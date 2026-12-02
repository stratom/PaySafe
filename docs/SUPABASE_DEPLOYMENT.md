# Supabase, migración y despliegue

## Opción rápida: un archivo SQL en Supabase

Este camino sustituye la ejecución separada de migración, importación y carga inicial. Los comandos de las secciones siguientes continúan disponibles para mantenimiento.

1. Generar desde la carpeta peysec:

~~~sh
npm run data:sql -- --source .data/paysafe.sqlite --owner-id ID_DE_TU_CUENTA
~~~

No requiere URL ni claves de Supabase para generar el archivo. Usa dependencias de desarrollo y un PostgreSQL temporal aislado que se cierra al terminar; no instala otro servicio de producción ni modifica los datos locales.

2. Se generan dos archivos privados en .data:
   - supabase-carga-completa.sql: tablas, usuarios con sus hashes, registros existentes, los cinco comercios, 25 solicitudes nuevas, 10 citas, usuario de ejecución e historial de migraciones.
   - supabase-carga-completa.env: plantilla de conexión con la contraseña aleatoria del usuario paysafe_runtime generado en ese mismo SQL.

3. En el proyecto nuevo de Supabase, abrir SQL Editor, seleccionar el rol postgres, pegar TODO el contenido del SQL y pulsar Run. El resultado final muestra conteos. El script comprueba el estado del esquema y aplica todo dentro de una transacción. Mantener el esquema paysafe fuera de los esquemas expuestos en Data API.

4. En Connect > Session pooler consultar el host y referencia del proyecto. En la plantilla .env generada sustituir PROJECT_REF y HOST_POOLER; no reemplazar la contraseña generada por una clave sb_secret. Añadir DATABASE_URL y APP_DB_PASSWORD completados al .env del servidor, conservando sus otras variables. No hace falta ejecutar db:runtime-role: el SQL ya crea el usuario con esa contraseña.

5. Reiniciar PaySafe y entrar con tu cuenta/contraseña actuales. En Table Editor elegir el esquema paysafe; las cuentas están en access_users, no en Authentication > Users, porque se conserva el acceso propio.

El SQL se valida ejecutándolo y repitiéndolo en una base aislada, comparando registros y comprobando compatibilidad con db:migrate. Una repetición del mismo archivo no sobrescribe ediciones ni cambia contraseñas. Una exportación diferente sobre un esquema ocupado se rechaza. Antes del corte final, detener escrituras locales: el archivo representa la copia del momento de exportación.

Los archivos contienen información privada y una credencial de base; .data está ignorado por Git y Docker. No se publican en la web. El generador no sobrescribe archivos de salida existentes; para regenerar usar --output .data/otra-carga.sql. La contraseña y plantilla nueva corresponden únicamente a su SQL; no mezclar archivos de exportaciones distintas.

## Estado y arquitectura

La API admite PostgreSQL gestionado por Supabase a través de pg. Conserva el acceso actual (scrypt, cookie HttpOnly), rutas, roles y contratos. No usa Supabase Auth ni expone tablas al navegador. El esquema privado paysafe y el rol paysafe_runtime evitan entregar credenciales de base al cliente. Mantener paysafe fuera de los esquemas expuestos en Data API.

Sin DATABASE_URL, desarrollo local conserva SQLite para facilitar la transición; producción exige PostgreSQL y HTTPS. Una conexión PostgreSQL fallida no activa SQLite como reemplazo. No se escribe simultáneamente en ambas bases.

Cada módulo conserva SQL y su puerto público transfer. La composición orquesta importación y carga; platform aporta transporte, transacciones y verificación genérica. PostgreSQL usa JSONB conservando los documentos existentes y record_order explícito para ordenar registros importados.

## Preparación del proyecto nuevo

1. Crear un proyecto nuevo de Supabase dedicado a PaySafe.
2. Copiar .env.example a .env (archivo ignorado por Git).
3. En Connect de Supabase obtener conexión directa o Session pooler. Configurar MIGRATION_DATABASE_URL con la conexión administrativa; no pegar credenciales en chats.
4. Para TLS, se verifica certificado y nombre del servidor. Si falta la cadena de confianza, descargar el certificado CA de Supabase y configurar PGSSL_CA_FILE con su ruta. No desactivar la verificación.
5. Ejecutar desde peysec, con Node 24.12 o posterior:

~~~sh
npm ci
npm run db:migrate
~~~

El ejecutor usa los archivos versionados de supabase/migrations y conserva checksums en paysafe.schema_migrations. Repetir el comando no reaplica migraciones. No modificar archivos ya aplicados ni mezclar este historial con supabase db push; futuras tablas/cambios se agregan como otra migración. No editar el esquema remoto manualmente.

## Importar los registros actuales

Detener las escrituras de la aplicación antes del corte definitivo. El proceso toma un respaldo SQLite consistente, verifica integridad y relaciones y compara cada registro después de convertir los JSON a JSONB.

~~~sh
npm run data:import -- --source .data/paysafe.sqlite --dry-run
npm run data:import -- --source .data/paysafe.sqlite
~~~

El informe muestra backup, conteos y IDs de propietarios. Conserva IDs, hashes de contraseña, sesiones, invitaciones, tokens públicos, membresías, cobros, movimientos y vínculos personales. No imprime contraseñas ni hashes.

El destino debe estar vacío. Una importación distinta en un destino ocupado se rechaza; conflictos y diferencias revierten la transacción. Repetir la misma importación devuelve alreadyImported y no sobrescribe ediciones posteriores. Los valores financieros existentes se preservan, sin atribuirles nuevas confirmaciones de proveedor.

## Cargar los cinco comercios

La definición está separada del código de la aplicación en data/initial-businesses.json. Usar el ID de tu cuenta devuelto por la importación:

~~~sh
npm run data:populate -- --owner-id ID_DE_TU_CUENTA
~~~

Crea Tianguis La Plaza, Cocina Doña Lupita, Gasolinería Pemex, Elotes La Esquina y Tacos El Güero. Reutiliza comercios del mismo nombre que ya sean propiedad de esa cuenta; ante coincidencias ambiguas se detiene. Para seleccionar una taquería existente con otro nombre:

~~~sh
npm run data:populate -- --owner-id ID_DE_TU_CUENTA --taqueria-id ID_DE_LA_TAQUERIA
~~~

Añade cinco solicitudes por comercio (mostrador, WhatsApp, QR, mostrador, WhatsApp) con vigencia de 24 horas, y dos citas pendientes de 30 minutos para los dos días siguientes (12:00 y 13:00). Conserva registros anteriores. Los importes están expresados en MXN en el archivo y se convierten a centavos enteros.

No inserta pagos ni envíos confirmados, ni datos bancarios o teléfonos inventados; las solicitudes nuevas no se atribuyen al propietario como comprador. Guardián evalúa las solicitudes y una regla que las rechace revierte todo el lote. Las citas respetan capacidad; si hay conflicto se revierte el lote.

El lote comercios-v1 se registra por propietario en data_batches. Una repetición no duplica datos ni reprograma citas ni sobrescribe ediciones. No corre al arrancar la aplicación.

## Credencial de ejecución y activación

Definir APP_DB_PASSWORD con una contraseña nueva de al menos 24 caracteres y ejecutar:

~~~sh
npm run db:runtime-role
~~~

Configurar DATABASE_URL con la conexión del usuario paysafe_runtime. Con Session pooler, el usuario normalmente será paysafe_runtime.REFERENCIA_DEL_PROYECTO; mantener host/puerto de Connect. MIGRATION_DATABASE_URL se usa solo para tareas administrativas, nunca en el contenedor de ejecución.

El rol de ejecución tiene uso del esquema, DML y secuencias; no puede crear tablas, migrar, importar ni ejecutar cargas por su cuenta. La autorización por sesión/comercio sigue en la API. Esta etapa no utiliza políticas auth.uid() porque las cuentas siguen siendo gestionadas por PaySafe.

Iniciar npm run dev o npm run start:api para verificar PostgreSQL. El comando dev carga .env en el proceso de servidor. Comprobar /api/health, login con contraseña existente y conteos de comercios/cobros/movimientos.

## Compose

Configurar APP_DOMAIN con un dominio que apunte al servidor (sin protocolo ni ruta). Caddy gestiona HTTPS y sirve React compilado; /api se dirige al servicio Node. La API no publica su puerto al host. APP_ORIGIN se deriva del dominio en Compose; en ejecución directa debe configurarse explícitamente.

~~~sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api web
~~~

Si PostgreSQL requiere la CA descargada, usar deploy/compose.ca.yaml; PGSSL_CA_FILE debe apuntar al certificado en el host:

~~~sh
docker compose -f compose.yaml -f deploy/compose.ca.yaml up -d --build
~~~

Los contenedores solo reciben credenciales de ejecución. La API funciona como usuario node y sistema de archivos de solo lectura. Caddy conserva certificados en volúmenes. El proxy sobrescribe X-PaySafe-Client-IP; TRUST_PROXY=1 se utiliza únicamente con la API aislada detrás de este proxy para conservar los límites por cliente.

Para comprobar HTTPS local con APP_DOMAIN=localhost se debe confiar explícitamente en la CA local de Caddy. Para publicación, usar el dominio real y abrir 80/443. Las rutas internas de React funcionan al actualizar el navegador.

No se realizó publicación ni importación remota sin configurar las conexiones del proyecto nuevo.

## Pruebas y reversión

npm run validate ejecuta pruebas, controles VSA y compilación. npm run test:e2e usa SQLite aislado para conservar la regresión completa de interfaz.

npm run test:postgres usa PostgreSQL embebido (PGlite) con protocolo TCP y pg. Verifica SQL, importación, credenciales, datos permanentes y reglas. Su pool de una conexión no certifica contención entre conexiones reales.

Para probar PostgreSQL externo, definir TEST_DATABASE_URL en una base aislada cuyo nombre termine en _test y ejecutar npm run test:postgres. Se crean y eliminan únicamente esquemas test_ aleatorios, con pool de cinco conexiones. Nunca apuntar las pruebas a la base de uso.

Antes de cambiar tráfico verificar respaldo, conteos, propietarios, login, acceso personal y roles. Conservar SQLite sin borrarlo. Ante fallo antes de nuevas escrituras, detener PostgreSQL y volver al respaldo/configuración local. Si ya hubo operaciones nuevas, detener escrituras y reconciliarlas antes de restaurar; no alternar bases automáticamente.

Cambiar el dominio exige iniciar sesión de nuevo en ese dominio; no cambia contraseñas ni ownership. Supabase Auth, integración PEY y envíos automáticos de WhatsApp no forman parte de esta migración.
