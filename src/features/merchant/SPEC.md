# Comercio y configuración

## Integración y disponibilidad

Contexto comercial para las páginas de cobro. Publica MerchantSettings por contracts/index.ts y SettingsPage/useMerchantSettings/BusinessLinkBanner por ui/index.tsx. App coordina enlaces y formularios de payments; merchant no escribe pagos ni mensajes.

## Ownership

Perfil comercial, identificador de página pública, datos declarados de cuenta receptora, preferencias y plantilla de compartición. Persistencia en servidor por comercio, sin consumir el antiguo almacenamiento web. No posee credenciales de proveedor, autorización o sesiones bancarias.

## Comportamiento

Configuración separa borrador de datos guardados. Guardar valida nombre, correo, identificador, teléfonos, formato CLABE, banco/titular si se proporciona CLABE, vigencia, zona horaria y plantilla; Descartar recupera valores guardados. El nombre guardado se refleja en encabezado/tarjetas/comprobantes. Vigencia predeterminada afecta solicitudes nuevas, no modifica las existentes.

Conexión PEY y registro bancario permanecen pendientes. Guardar CLABE no confirma existencia, titularidad o activación. No capturar secretos en navegador. WhatsApp permite plantilla y teléfono del comercio; compartir usa el número de destinatario y requiere envío manual. Conexión automática pendiente.

QR/enlace del negocio abre /business/:slug. Datos del cliente, concepto e importe generan una solicitud en servidor de canal business-qr. El canal se fija en ese flujo; no es una orden de restaurante. El servidor valida el importe declarado y fija canal/vigencia. El cobro bancario continúa pendiente.

## Aceptación

Guardar/persistir nombre, descartar cambios, errores de CLABE/teléfono/plantilla, estados pendientes veraces, credencial no editable y propagación del contexto comercial. No presentar almacenamiento local como registro ante una institución.

## Identidad y persistencia multicomercio

Perfil/configuración se guarda ahora en merchant_profiles de SQLite, identificado por merchantId. Comercios nuevos vacíos con nombre aportado y slug único; ya no se consume paysafe:v2:merchant. No importar datos antiguos sin propietario.

Entrada pública server/index.mjs para crear/leer/guardar perfiles. app coordina creación con membresía propietaria en transacción. Cada petición verifica sesión y pertenencia; lectura/escritura de settings solo owner/admin. Colaboradores reciben un contexto mínimo sin cuenta bancaria. Selector en /spaces muestra solo membresías autorizadas. Cuenta personal y perfil de negocio son distintos.

El enlace público recibe solicitudes en servidor, visibles desde otros navegadores del mismo servicio. Datos mínimos públicos: nombre, slug y vigencia; no cuenta bancaria, miembros o historial. Aceptación ampliada: dos comercios de una cuenta, varias cuentas, cambio de contexto sin mezcla y rechazo del colaborador en settings incluso por API.

## Contexto de Calendario

El servidor publica ids de comercios solo para inicialización interna por composición. app crea Agenda principal en scheduling para comercios existentes/nuevos sin citas precargadas ni cambios financieros. Contexto comercial aporta zona horaria y nombre a calendarios/Analítica/Guardián; no se expone configuración bancaria en las vistas personales.


## PostgreSQL y transferencia de datos

Servidor y servicios de persistencia asíncronos. DATABASE_URL selecciona PostgreSQL/Supabase con migraciones previas y esquema privado paysafe; SQLite queda como transición local explícita sin fallback ante fallos remotos. El módulo conserva ownership de sus consultas y publica transfer para inventario, lectura de un respaldo e importación verificada de sus propias tablas. La composición coordina el orden, preservando IDs y relaciones; no se crean endpoints HTTP de carga. El transporte genérico proporciona parámetros y transacciones con una sola conexión. Los documentos existentes se conservan en JSONB y el orden usa record_order. La credencial de ejecución permanece en servidor.

La carga inicial usa los servicios públicos y permisos del propietario; no se ejecuta al iniciar ni sobrescribe ediciones.

Aceptación: regresión de API, PostgreSQL con importación verificada y repetible, preservación de propietarios/contraseñas/movimientos y separación por usuario/comercio. La validación con PostgreSQL embebido se complementa con TEST_DATABASE_URL para concurrencia entre conexiones externas.


## Exportación para carga SQL directa

El puerto público transfer incorpora exportRows para entregar únicamente las tablas propias al orquestador administrativo. El paquete SQL se genera desde una copia consistente en PostgreSQL aislado, conserva IDs y relaciones e incluye las mismas migraciones e historial. No se añade una ruta HTTP de exportación. Repetir el mismo archivo no modifica datos posteriores; un esquema PaySafe ajeno o una carga distinta se rechazan sin sobrescribir. Los archivos generados son privados y no forman parte de la interfaz ni del arranque.

## Diseño de página

Configuración: La página usa la cabecera compartida `PageTop` (`src/ui/page-top.tsx`): el título queda solo para lectores de pantalla, sin antetítulo ni descripción; los indicadores compactos (icono, etiqueta y valor en una línea, detalle como título emergente) y las acciones de la página comparten una sola fila. Descartar y Guardar cambios quedan en esa fila, alineados a la derecha.

## Directorio

`directory({ ids } | { query })` devuelve solo nombre y slug (lo mismo que la página pública `/business/:slug`) para iniciar chats de Pedidos: por ids o por coincidencia de nombre/slug sin acentos, con límite.
