# Guardián

## Integración y disponibilidad

Módulo de reglas locales, observaciones, revisión y auditoría. Es requerido en la creación de nuevas solicitudes de cobro por las rutas privadas y públicas; una evaluación fallida no se interpreta como aprobación. No escribe pagos ni revierte fondos. app compone server/index.mjs y ui/index.tsx, aportando proyecciones públicas de payments; no hay imports privados ni dependencia inversa hacia payments.

## Ownership y slices

guardian_rules, guardian_audit, guardian_reviews y guardian_challenges en SQLite. Casos: evaluar importe/frecuencia, solicitar confirmación explícita, revisar observación, actualizar reglas y comprobar enlace. Contratos públicos propios, sin entidades financieras globales.

## Reglas y confirmación

Configuración inicial v1: revisión sobre 500000 centavos, detención sobre 5000000 centavos y revisión desde 20 solicitudes en 10 minutos. Son políticas locales configurables; no límites bancarios. Owner/admin actualizan con versión esperada; operadores solo consultan. Rechazar límites inválidos y versiones obsoletas.

ALLOW permite crear; REVIEW devuelve 409/GUARDIAN_REVIEW y un token opaco con vigencia de cinco minutos; DENY devuelve 422/GUARDIAN_DENY. La UI exige un segundo envío explícito con Confirmar importe y crear. Editar un campo descarta la confirmación pendiente.

El servidor conserva solo el hash del token, vinculado a comercio, actor, cliente, teléfono, concepto, importe, canal, vigencia y versión de reglas. Rechazar confirmación consumida, expirada, de otro contexto o datos cambiados. Consumo y creación se confirman en una transacción. Auditoría de la evaluación se conserva aun cuando se requiere confirmar o se detiene la creación. La identidad del comprador no se deduce del usuario vendedor que crea una solicitud.

## Observaciones y revisión

GET del panel calcula observaciones de importe y vigencia a partir del contexto financiero actual. Saldo vencido se presenta como observación informativa, no prueba de fraude. Cada observación tiene huella de datos/versión; los cambios relevantes requieren nueva revisión. Registrar revisión exige owner/admin, nota y evaluación vigente. Repetir la revisión no duplica auditoría. No altera cobros, movimientos o saldos.

Auditoría append-only en servidor; UI consulta los últimos 100 eventos del comercio. El espacio personal solo ve observaciones de solicitudes propias, sin reglas editables ni auditoría comercial.

## Verificación de enlaces y UI

Vendedor: Resumen, Observaciones, Reglas y Auditoría según rol. Comprador: resumen/observaciones propias y Verificar enlace. El checkout público incorpora una tarjeta Guardián.

El verificador analiza URL sin visitar sitios externos: protocolo, origen exacto, credenciales incrustadas, formato, token/destino registrado, cancelación y vigencia. Un dominio externo devuelve No reconocido, no una acusación de phishing comprobado. No aceptar parámetros/fragmentos añadidos como enlace limpio.

No se escanean imágenes, no hay reputación externa, HMAC visible, certificación oficial, verificación bancaria o garantía de ausencia de fraude. La interfaz lo expresa sin rótulos provisionales. Estas ampliaciones pueden vivir como slices/submódulos futuros con specs propias; no son funcionalidades ya activas.

## Aceptación

Umbrales en centavos; revisión/detención; confirmación explícita, cambio de importe/actor/versión, expiración, repetición, revisión idempotente y conservación financiera. Probar aislamiento comercial/personal, permisos y que un enlace externo no desencadene peticiones de red. Navegador: verificador, reglas, confirmación, revisión, auditoría y diseño móvil.


## PostgreSQL y transferencia de datos

Servidor y servicios de persistencia asíncronos. DATABASE_URL selecciona PostgreSQL/Supabase con migraciones previas y esquema privado paysafe; SQLite queda como transición local explícita sin fallback ante fallos remotos. El módulo conserva ownership de sus consultas y publica transfer para inventario, lectura de un respaldo e importación verificada de sus propias tablas. La composición coordina el orden, preservando IDs y relaciones; no se crean endpoints HTTP de carga. El transporte genérico proporciona parámetros y transacciones con una sola conexión. Los documentos existentes se conservan en JSONB y el orden usa record_order. La credencial de ejecución permanece en servidor.

Cambiar reglas y revisar observaciones usan el mismo bloqueo por comercio que la creación de cobros; la confirmación de un uso permanece atómica con su creación.

Aceptación: regresión de API, PostgreSQL con importación verificada y repetible, preservación de propietarios/contraseñas/movimientos y separación por usuario/comercio. La validación con PostgreSQL embebido se complementa con TEST_DATABASE_URL para concurrencia entre conexiones externas.


## Exportación para carga SQL directa

El puerto público transfer incorpora exportRows para entregar únicamente las tablas propias al orquestador administrativo. El paquete SQL se genera desde una copia consistente en PostgreSQL aislado, conserva IDs y relaciones e incluye las mismas migraciones e historial. No se añade una ruta HTTP de exportación. Repetir el mismo archivo no modifica datos posteriores; un esquema PaySafe ajeno o una carga distinta se rechazan sin sobrescribir. Los archivos generados son privados y no forman parte de la interfaz ni del arranque.
