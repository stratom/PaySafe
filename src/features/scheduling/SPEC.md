# Calendario y citas

## Integración y disponibilidad

Capacidad de agenda independiente del catálogo no implementado. app compone su servidor/UI y aporta contexto autorizado de comercio, usuarios y cobros. Título y duración son snapshots propios; integrar servicios de catálogo será una ampliación. payments solo se consulta al vincular un cobro existente; no se exige a una cita gratuita. Notifications/WhatsApp automáticos no se activan en esta entrega.

## Ownership y persistencia

calendar_resources, calendar_appointments y calendar_history en SQLite. Inicialización idempotente de Agenda principal (capacidad 1) por comercio nuevo o existente; no se crean citas precargadas. Nuevas tablas e índices se incorporan sin modificar registros financieros o sesiones. Historial conserva snapshot de cada versión y fecha de cambio, incluidas versiones iniciales.

Contrato Appointment con comercio, comprador opcional, recurso, título/cliente, inicio/fin UTC, zona horaria, tipo cita/bloqueo, estado, notas internas, versión, serie y cobro opcional.

## Capacidades actuales

Vistas mes/semana/día/lista; fecha actual, navegación, filtros de comercio/recurso/estado; detalle; creación y reprogramación; confirmación/inicio/completado/cancelación/inasistencia; bloqueos; alta de recursos con capacidad; series semanales de 1 a 12 fechas; historial y exportación ICS.

Recursos nuevos admiten capacidad de 1 a 50. Edición/baja de recursos, horarios recurrentes de disponibilidad, descansos parametrizados, lista de espera, recordatorios y sincronización Google/Outlook quedan para una ampliación. Los bloqueos permiten reservar manualmente periodos sin citas.

## Tiempo y capacidad

El formulario captura fecha/hora de la zona del comercio; el servidor convierte a UTC mediante Intl. Rechazar fechas inválidas y horas inexistentes/ambiguas en cambios de horario. Duración entera de 5 a 480 minutos. Se aceptan registros entre el año anterior y los próximos dos años.

Capacidad se comprueba bajo BEGIN IMMEDIATE, por comercio/recurso, con intervalos semiabiertos y ocupación simultánea real, no simple número de solapamientos. Canceladas/inasistencias no consumen cupo. Bloqueo ocupa todo el recurso; no se permite donde ya hay citas. Una serie se guarda completa o se revierte completa si falla una fecha.

## Estados e historial

PENDING → CONFIRMED/CANCELLED; CONFIRMED → IN_PROGRESS/CANCELLED/NO_SHOW; IN_PROGRESS → COMPLETED/CANCELLED. Terminales conservan historial y no se reprograman. Un bloqueo solo se reprograma o cancela. Cada cambio exige versión actual y crea la siguiente; una versión obsoleta devuelve 409.

Pago y atención son independientes. Reprogramar/cancelar/completar no crea pagos ni devuelve dinero. Cambiar una cita de serie afecta solo esa ocurrencia. No hay recordatorios programados que invalidar en esta entrega.

## Acceso comercial y personal

Todo miembro consulta/gestiona citas comerciales; solo owner/admin crean recursos o bloqueos. Asociar comprador exige relación verificada con solicitudes del comercio o la identidad del actor. Vincular un cobro existente hereda su comprador cuando existe y rechaza cuentas incompatibles. No vincular por nombre/teléfono.

El espacio personal solo ve citas cuyo buyer_id coincide con su sesión, con notas internas eliminadas. Puede pedir citas pendientes en comercios asociados a sus solicitudes, membresías o citas previas. Servidor fija identidad, tipo cita, notas vacías y estado pendiente, sin confiar en valores enviados. Solo puede reprogramar/cancelar citas pendientes/confirmadas propias; reprogramar vuelve a Pendiente. Recursos públicos mínimos para elegir horario, sin agendas de otros compradores o configuración bancaria.

## Aceptación

Concurrencia sin sobrecapacidad, intervalos adyacentes, recursos de capacidad 2, bloqueos, cancelación que libera cupo, series atómicas, cambio de horario y versión obsoleta. Probar privacidad de notas/historial, permisos, identidad forjada y comercio ajeno. Completar cita no registra pago. ICS con UTC/texto escapado. Navegador: crear, reprogramar, historial, estados, recursos, vista personal y móvil.


## PostgreSQL y transferencia de datos

Servidor y servicios de persistencia asíncronos. DATABASE_URL selecciona PostgreSQL/Supabase con migraciones previas y esquema privado paysafe; SQLite queda como transición local explícita sin fallback ante fallos remotos. El módulo conserva ownership de sus consultas y publica transfer para inventario, lectura de un respaldo e importación verificada de sus propias tablas. La composición coordina el orden, preservando IDs y relaciones; no se crean endpoints HTTP de carga. El transporte genérico proporciona parámetros y transacciones con una sola conexión. Los documentos existentes se conservan en JSONB y el orden usa record_order. La credencial de ejecución permanece en servidor.

Crear/reprogramar y asegurar recurso inicial toman un bloqueo transaccional por comercio antes de leer capacidad/versiones; las series e historial se confirman juntos.

Aceptación: regresión de API, PostgreSQL con importación verificada y repetible, preservación de propietarios/contraseñas/movimientos y separación por usuario/comercio. La validación con PostgreSQL embebido se complementa con TEST_DATABASE_URL para concurrencia entre conexiones externas.


## Exportación para carga SQL directa

El puerto público transfer incorpora exportRows para entregar únicamente las tablas propias al orquestador administrativo. El paquete SQL se genera desde una copia consistente en PostgreSQL aislado, conserva IDs y relaciones e incluye las mismas migraciones e historial. No se añade una ruta HTTP de exportación. Repetir el mismo archivo no modifica datos posteriores; un esquema PaySafe ajeno o una carga distinta se rechazan sin sobrescribir. Los archivos generados son privados y no forman parte de la interfaz ni del arranque.

## Diseño de página

Calendario: La página usa la cabecera compartida `PageTop` (`src/ui/page-top.tsx`): el título queda solo para lectores de pantalla, sin antetítulo ni descripción; los indicadores compactos (icono, etiqueta y valor en una línea, detalle como título emergente) y las acciones de la página comparten una sola fila. Actualizar, Exportar ICS y Nueva cita quedan en esa fila.
