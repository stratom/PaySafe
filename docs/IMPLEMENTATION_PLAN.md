# Plan de implementación

## Entrega implementada

Base multiusuario/multicomercio: registro/login/logout, perfil, sesiones, selección de espacios, creación de comercios, membresías, roles e invitaciones manuales. Módulos actuales conectados a API y SQLite por comercio. Comprador con cuatro áreas personales y datos propios; misma aplicación, vistas distintas por contexto.

Se preservan Cobros, Movimientos, WhatsApp y Configuración. Nuevos comercios inician vacíos; registros del navegador sin dueño no se migran de forma automática. Validación incluye pruebas de autorización de API, persistencia, arquitectura y recorridos entre navegadores.

## Siguientes entregas

Configurar correo para verificación/recuperación; decidir operación y despliegue; conectar PEY y WhatsApp Business con contratos vigentes. Ampliar las capacidades implementadas e incorporar fiscal por sus specs, sin exponer funciones administrativas. Evolucionar persistencia y operación para múltiples instancias cuando se requiera.

No desplegar o realizar pagos/mensajes reales como parte de esta entrega.

## Ampliación personal actual

Completar solicitudes, movimientos, WhatsApp personal y configuración con la misma estructura visual del comercio, conservando permisos y ownership VSA. Agregar lectura de movimientos propios sin nueva persistencia. Probar cuenta vacía, datos propios, CSV/comprobante y compartición sin mutación de pagos. Recompensas y las integraciones externas permanecen fuera de esta entrega anterior; Calendario y Guardián se incorporan en la ampliación actual.

## Entrega de Guardián, Analítica y Calendario

Implementar y validar los tres módulos funcionales en ambos espacios, con persistencia de reglas/revisiones y citas/historial, análisis de los datos existentes y control de acceso. Guardián se integra en creación de cobros sin convertir revisión en evidencia bancaria. Calendario conserva independencia de pagos. Actualizar specs, pruebas de reglas/tiempo/concurrencia y recorridos de navegador. Preservar Tacos El Güero, sus nueve solicitudes, cinco movimientos y asociaciones personales al añadir tablas/configuración.
