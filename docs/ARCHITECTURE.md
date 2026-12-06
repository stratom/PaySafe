# Arquitectura de PaySafe

## Estilo y composición

VSA con modularidad proporcional. Frontend React/TypeScript/Vite y API HTTP Node 24 con SQLite. app compone los módulos; no se introducen dependencias a internals ni ciclos. No se promete extracción universal o despliegue distribuido.

app/App.tsx organiza acceso, espacios y rutas. MerchantShell y BuyerShell presentan navegaciones distintas sobre una misma aplicación. app/server/index.mjs compone servicios públicos server/index.mjs, aplica autenticación/autorización en el borde HTTP y coordina transacciones entre capacidades. Los módulos poseen reglas, SQL y datos específicos.

## Ownership

| Entidad/regla | Propietario |
| --- | --- |
| Usuario, contraseña, sesión, membresía, rol, invitación | identity-access |
| Comercio, perfil, cuenta receptora, preferencias | merchant |
| Cobro, relación con comprador, token público, movimientos y saldo | payments |
| Registro de compartición manual | whatsapp |
| Indicadores derivados | reporting |
| Apertura de SQLite/transacción, HTTP, petición cliente | platform |
| Formatos y componentes visuales generales | ui |

Comercio+membresía propietaria se crean atómicamente desde composición mediante dos servicios públicos. Cada módulo crea sus tablas de esquema inicial con CREATE IF NOT EXISTS; cambios posteriores requieren migraciones explícitas conservando datos. No hay datos globales de un comercio precargado.

## Identidad y contexto

Una cuenta puede tener varias membresías. El comercio seleccionado es una preferencia de navegación, validada contra la sesión. Cada petición privada autoriza usuario, comercio y acción en servidor. La interfaz oculta funciones ajenas al rol, sin sustituir controles de API.

La sesión opaca usa cookie HttpOnly/SameSite, hash de token persistido, expiración fija y revocación al cerrar sesión. Contraseñas scrypt con sal individual; credenciales no salen del servidor. Origin obligatorio en mutaciones, límite de tamaño e intentos. HTTPS y cookies Secure en producción.

El comprador solo consulta solicitudes vinculadas a su ID por sesión al crearlas; no hay asignación por coincidencia de teléfono/correo/nombre. Un enlace público opaco autoriza únicamente la consulta de una solicitud y no revela configuración bancaria, equipo o el resto del historial.

## Persistencia y actualización

SQLite en .data, excluido de Git; copia de seguridad y acceso al archivo son responsabilidad de operación. Un servicio atiende varios navegadores y cuentas. Las antiguas claves del navegador quedan intactas pero sin uso; no se atribuyen a usuarios nuevos. No se guardan contraseñas o sesiones en localStorage.

Los módulos cliente consultan API y mantienen solo estado de presentación. Cambiar de comercio remonta su contexto para evitar datos visibles del anterior; cambios de sesión se notifican entre pestañas. Fallos de API detienen la operación afectada con mensaje y reintento.

## Evolución e integraciones pendientes

PEY (CoDi QR, CoDi Push, Payment Links) se integra dentro de `payments` (`pey-client.mjs`, `webhook-signature.mjs`, `instruments.mjs`, `reconciliation.mjs`) sin añadir dependencias cruzadas ni romper contratos entre módulos. `app/server/index.mjs` exenta únicamente `POST /api/webhooks/pey` del guard CSRF de `Origin` y valida la firma criptográfica Standard Webhooks sobre el `rawBody` antes de delegar en `payments.handlePeyWebhook`. WhatsApp Business automático y correo de verificación/recuperación permanecen pendientes; mensaje y pago siguen independientes y nunca se aceptan movimientos enviados desde el navegador.

Servicio de correo pendiente para verificación y recuperación. No afirmar email verificado ni envío automático de invitaciones. Los enlaces de invitación actuales se comparten directamente y requieren token, cuenta destinataria y vigencia.

El esquema local no afirma escalabilidad ilimitada: múltiples instancias requieren base compartida, límites distribuidos, paginación y operación acordadas. Adaptar el repositorio por módulo al elegir otra persistencia, conservando contratos.

## VSA y controles

Cada módulo mantiene SPEC.md y publica contracts o entradas UI/servidor explícitas. ui/platform no importan negocio. Código cliente no alcanza server ni builtins Node. Permitir server/index.mjs en composición habilita la entrada pública de servidor sin relajar imports de módulos: entre módulos solo contracts.

Dependencias reales y cambios coordinados permitidos; versiones independientes, plugins y reemplazo en caliente solo si existe necesidad. Submódulos con reglas propias pueden tener spec enlazada. Antes de retirar capacidad, revisar históricos, consumidores y obligaciones; nunca borrar datos por quitar código.

[Controles](ARCHITECTURE_CHECKS.md) y [VSA](VSA.md). Referencias de implementación: [SQLite de Node](https://nodejs.org/api/sqlite.html), [crypto Node 24](https://nodejs.org/docs/latest-v24.x/api/crypto.html) y [TypeScript en Node](https://nodejs.org/api/typescript.html). Las pruebas de estructura no sustituyen las pruebas de autorización o del negocio.

## Vistas personales equivalentes

BuyerWorkspace compone las cuatro áreas personales utilizando las entradas públicas de payments, reporting, whatsapp e identity-access. Los componentes específicos de comprador permanecen en su módulo propietario y comparten presentación/reglas existentes. payments no importa implementación de WhatsApp: app pasa el callback de compartición.

Movimientos personales consulta una proyección filtrada por buyer_user_id y coincidencia del comercio, no el endpoint del vendedor filtrado en el navegador. WhatsApp personal solo abre enlaces manuales de solicitudes propias, sin escribir seguimiento comercial. Configuración personal reutiliza perfil. No requiere migración de tablas o cambio en permisos comerciales.

## Guardián, Calendario y Analítica

app/server/capabilities.mjs coordina servicios públicos de fraud-shield y scheduling con identidad/comercio/pagos. Los módulos no escriben tablas de otro dominio. Guardián recibe proyecciones financieras, scheduling referencias autorizadas; ambos conservan SQL propio. No se introduce dependencia de fraud-shield hacia payments, evitando el ciclo con la política de pagos.

Nuevas tablas: guardian_rules/audit/reviews/challenges y calendar_resources/appointments/history. Inicialización aditiva e idempotente, sin eliminación o reasignación financiera; default Agenda principal por comercio. Confirmación y creación de cobro comparten transacción; reservas/series/historial usan transacciones y versiones. Campos de notas internas no salen al comprador.

reporting conserva su nombre técnico y publica Analítica con cálculos sobre contratos financieros autorizados. No se añade una base paralela de movimientos. Las rutas antiguas reports/informes redirigen a analytics. La navegación ampliada se adapta a escritorio/móvil.


## PostgreSQL administrado y transición

DATABASE_URL selecciona PostgreSQL de Supabase; producción lo exige. Sin conexión configurada el entorno local conserva SQLite. No hay escritura dual ni fallback por fallo de PostgreSQL. La API continúa autorizando sesión, comercio y acción; las tablas del esquema paysafe no se exponen a Data API. Se conserva scrypt y cookie HttpOnly, sin Supabase Auth.

Servicios públicos ahora asíncronos. El transporte genérico usa pg con parámetros y TLS remoto verificado, AsyncLocalStorage para mantener una única conexión durante cada transacción y liberación al terminar. Los módulos conservan SQL y publican puertos transfer para importaciones administrativas. Los bloqueos transaccionales por comercio serializan creación/reglas de Guardián y modificaciones de calendario. VSA sigue comprobando imports y límites; no se afirma aislamiento por proceso o por usuario SQL para cada módulo.

DDL PostgreSQL se aplica exclusivamente con migraciones versionadas y checksum; el arranque con rol restringido solo comprueba disponibilidad. SQLite conserva inicialización local por módulo. JSONB mantiene contratos existentes y record_order reemplaza el orden implícito. La composición posee los registros de importación/lote, no los datos del negocio. Ver [operación y reversión](SUPABASE_DEPLOYMENT.md).


## Paquete SQL directo

El generador administrativo reúne exportRows de los módulos y metadatos propios de composición, con las migraciones versionadas y sus checksums. La serialización SQL genérica vive en platform y no importa negocio. El archivo aplica toda la carga en una transacción, comprueba conteos, crea un usuario de ejecución y registra direct_loads privado. Repetir el mismo paquete omite escrituras; otra carga o un esquema preexistente no reconocido se rechaza. La plantilla de conexión y SQL contienen credenciales y se guardan fuera de Git y del contexto Docker, sin endpoints públicos. El esquema_migrations solo concede lectura al rol de la API.
