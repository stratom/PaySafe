# Decisiones del proyecto

## Producto general de cobros

Fecha: 1 de diciembre de 2026. Aprobado en conversación.

PaySafe intermedia solicitudes de cobro y pagos para comercios en general. El tablero se llama Cobros; el historial financiero se llama Movimientos. Implementar también WhatsApp y Configuración. La preparación/entrega de restaurante sale del flujo activo; orders queda como extensión opcional de diseño. Esto evita que el producto dependa de un pedido para solicitar un pago.

## Datos y conexiones

Datos precargados con persistencia local para la entrega de interfaz. Sin rótulos o identificadores provisionales en código activo o UI. Esta decisión no convierte los registros locales en operaciones bancarias: documentar backend e integraciones pendientes y comunicar el estado de conexión dentro de Configuración.

Los QR contienen enlaces de la web; no se presentan como instrumentos bancarios. WhatsApp usa apertura manual de wa.me; la confirmación del operador registra compartición, nunca pago ni entrega. No hay API keys o tokens de proveedor en localStorage. Los enlaces públicos solo operan en el almacenamiento del navegador actual hasta integrar servidor.

## Arquitectura y dependencias

VSA con ownership y contratos públicos. Modularidad proporcional: se permiten dependencias legítimas, cambios coordinados y migraciones. Extracción/versionado independiente solo cuando se justifique; reinicio controlado permitido, hot swap no requerido.

payments deja de depender de pedidos para el flujo activo. whatsapp y reporting consumen payments/contracts. merchant configura contexto sin importar otros módulos. app compone módulos por entradas públicas. Las specs locales se actualizan con comportamiento y contratos; AGENTS.md establece reglas generales. Los controles automáticos detectan límites y cambios, sin sustituir revisión semántica.

## Stack

React, TypeScript, Vite, React Router, CSS, lucide-react y qrcode.react. Node 24 para aplicación y herramientas; versiones de dependencias en package-lock.json. La configuración de CI vive en la raíz Git del repositorio padre y tiene plantilla en docs/ci.

## Pendientes

Elegir backend/DB/autenticación y permisos; contratar/configurar PEY y WhatsApp Business; verificar contratos oficiales actuales; implementar autorización por comercio, webhooks firmados, idempotencia, conciliación, sincronización pública y retención de datos. Calendar, Guardián, fiscal y recompensas necesitan su propia entrega. No activar funciones futuras mediante botones que aparenten integración completa.

## Mantenimiento

Registrar cambios de límites con contexto, decisión y consecuencias. No usar una decisión pasada como autorización para pagos o mensajes reales. Actualizar la spec propietaria y consumidores cuando cambie un contrato.

## Identidad multiusuario y varios comercios — 1 de diciembre de 2026

Aprobado: una cuenta por persona, espacio personal y cero o más comercios; comercios con varios integrantes y permisos por membresía. Una interfaz compartida con contexto autorizado y vistas de comprador/vendedor. Implementar esta base antes de ampliar el portal del comprador.

Se elige API Node 24 y SQLite local persistente para concretar registro y autorización sin proveedor externo ni credenciales pendientes. Sesiones opacas en cookies HttpOnly, hash scrypt individual y datos separados por merchantId. La creación de comercio y membresía propietaria es atómica. app compone server/index.mjs públicos; cada módulo conserva SQL/reglas propios. No se agrega una dependencia cruzada hacia internals.

Esto sustituye la persistencia activa en navegador descrita en decisiones anteriores. Los datos antiguos sin propietario no se asignan automáticamente; cada nuevo comercio inicia vacío. No hay cuentas universales. Invitaciones manuales de uso único; correo de verificación/recuperación pendiente de servicio configurado, sin simular envío. SQLite/proceso único no certifican escalado distribuido; se documenta evolución posterior.

## Módulos equivalentes para el comprador

Aprobado: mantener las cuatro áreas principales del comercio con vistas personales adaptadas: Mis solicitudes, Movimientos, WhatsApp personal y Configuración. Equipo permanece exclusivo del comercio. No replicar herramientas administrativas deshabilitadas en la cuenta personal.

Conservar diseño claro/magenta, indicadores, filtros y tarjeta de detalle incluso sin registros. Sin operaciones inventadas. WhatsApp Business corresponde al comercio (integración automática pendiente); el comprador comparte manualmente desde su WhatsApp. No hay nuevas tablas ni cambios de proveedor en esta entrega.

## Guardián, Analítica y Calendario — entrega actual

El usuario solicita continuar estos tres módulos y renombrar Informes a Analítica. Se conserva reporting como identificador técnico; las pantallas y documentación usan Analítica. Se agregan a ambos espacios siguiendo las adaptaciones y permisos ya acordados.

Guardián implementa políticas locales explicables y revisión de enlaces propios, sin reputación externa o certificación bancaria. Confirmación de importe vinculada a datos/actor/versión y de un uso, integrada en creación comercial/pública. Una revisión histórica no cambia dinero.

Calendario inicia con recursos/capacidad, citas, bloques, series semanales e historial persistente. No se exige catalog ni notifications porque todavía no se han implementado: título/duración son snapshots de la cita y no se prometen recordatorios. Integraciones de calendario, lista de espera y catálogo se incorporarán por separado. No se crean citas ni pagos de relleno. Las tablas se añaden sin borrar datos actuales; Agenda principal es configuración inicial idempotente.


## Supabase administrado, acceso actual y carga permanente

Acordado con el usuario: proyecto nuevo dedicado, PostgreSQL de Supabase, conservar acceso actual y datos existentes. Cinco comercios permanentes bajo su cuenta: Tianguis La Plaza, Cocina Doña Lupita, Gasolinería Pemex, Elotes La Esquina y Tacos El Güero reutilizable. Cada comercio recibe cinco solicitudes y dos citas pendientes; no se inventan liquidaciones ni comparticiones confirmadas. La definición de carga se separa del código de la aplicación y se registra por lote/propietario para evitar duplicados y sobrescrituras.

Se conserva SQLite para transición local y respaldo, sin failover automático. Migraciones administrativas y usuario de ejecución separados; esquema privado detrás de API con autenticación actual. Los contratos HTTP se mantienen y los servicios internos pasan a async. Compose conserva web/API separados, con Caddy y base remota. PostgreSQL embebido permite comprobar SQL y migración sin Docker, pero no reemplaza pruebas externas de conexiones concurrentes ni un build real de contenedores. Ver [procedimiento](SUPABASE_DEPLOYMENT.md).


## Carga directa desde SQL Editor

El usuario solicita un único SQL para crear las tablas y subir los datos directamente a Supabase. Se genera sin conexión remota a partir de respaldo SQLite, usando la importación/carga existentes y PostgreSQL temporal aislado para verificar el resultado. Incluye los cinco comercios y mantiene autenticación propia, movimientos anteriores y compatibilidad con futuras migraciones. Se entrega SQL privado y plantilla .env privada con una contraseña de ejecución nueva. No sobrescribe archivos ya generados ni esquemas de destino ocupados. El motor temporal se cierra al terminar; no es un servicio adicional de despliegue.
