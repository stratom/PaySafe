# Compartición por WhatsApp

## Integración y disponibilidad

Complementario al cobro; importa exclusivamente el contrato público de payments y no requiere orders. Sin WhatsApp los cobros y movimientos siguen consultables. App coordina callbacks sin exponer escritura de pagos al módulo.

## Ownership

ShareRecord: chargeId, sharedAt, method=operator. Persistencia en servidor con merchantId/chargeId. No posee saldos, pagos, entregas comerciales o estados de lectura del proveedor.

## Reglas y UI

Tablero y tabla: Por enviar → Enviado → Pagado. Incluye canal WhatsApp y cobros compartidos desde otros canales, conservando canal original. Sin registro de compartición y saldo pendiente=Por enviar. Declaración manual de operador=Enviado. Saldo cubierto según movimientos=Pagado, independientemente de la compartición. Abonos conservan saldo visible. Vencidos/cancelados pendientes se muestran en incidencias.

Abrir WhatsApp prepara un enlace wa.me codificado con teléfono y mensaje; no modifica pagos ni confirma envío. Marcar compartido/Ya lo envié registra declaración manual y fecha, sin afirmar entrega/lectura. No hay arrastre ni acción para marcar Pagado. Validar teléfono de 10 a 15 dígitos; números nacionales de 10 reciben prefijo 52. No se envían mensajes en segundo plano.

Plantilla admite cliente, referencia, monto y enlace. El usuario puede revisar y editar el texto antes de abrir la conversación. Los cobros vencidos/cancelados no permiten iniciar nueva compartición de cobro. Envío automático, webhooks, consentimiento y WhatsApp Business quedan pendientes de integración segura.

## Aceptación

Codificación de enlace/plantilla, teléfono inválido, seguimiento persistente sin modificar pagos, columnas derivadas del saldo, búsqueda y tabla, incidencia de vencimiento. Probar en navegador que abrir diálogo/enlace no marca envío automáticamente y que el registro manual mueve solo el seguimiento.

## Acceso y persistencia multicomercio

ShareRecord ahora se guarda en whatsapp_shares por merchantId/chargeId, mediante server/index.mjs; no se consume paysafe:v2:sharing ni se cargan comparticiones precargadas. La API comprueba sesión y membresía y app valida que el cobro exista en ese mismo comercio y esté vigente antes de registrar compartición. No aceptar un chargeId de otro comercio. Todos los roles miembros pueden compartir; enlace a configuración solo owner/admin. Esperar respuesta antes de confirmar actualización visual. Los errores no cambian pagos.

## WhatsApp personal del comprador

/account/whatsapp es una vista propia dentro de este módulo. Recibe únicamente solicitudes autorizadas del comprador mediante el contrato público de payments. Búsqueda por comercio/referencia/concepto, tarjetas con importe/estado y diálogo para revisar destinatario/mensaje/enlace. Abrir WhatsApp usa wa.me con codificación del mensaje y validación del teléfono existente. El destinatario inicia vacío; no reutilizar el teléfono del comprador como destino implícito.

El enlace concede consulta de esa solicitud y el diálogo lo explica. No se inventa un token nuevo ni se expone otro historial. Compartir es manual; no registra estados de enviado/entregado/leído, no modifica pagos y no escribe whatsapp_shares del comercio. No hay tablas o endpoints de envío personal nuevos. El comerciante conserva su capacidad orientada a WhatsApp Business, cuya conexión automática continúa pendiente; ambas experiencias usan apertura manual hasta integrar el servicio correspondiente.

Aceptación personal: navegación y búsqueda propias, destinatario inválido bloqueado, enlace y texto codificados, diálogo con Escape y foco, sin mutaciones financieras o de seguimiento comercial.


## PostgreSQL y transferencia de datos

Servidor y servicios de persistencia asíncronos. DATABASE_URL selecciona PostgreSQL/Supabase con migraciones previas y esquema privado paysafe; SQLite queda como transición local explícita sin fallback ante fallos remotos. El módulo conserva ownership de sus consultas y publica transfer para inventario, lectura de un respaldo e importación verificada de sus propias tablas. La composición coordina el orden, preservando IDs y relaciones; no se crean endpoints HTTP de carga. El transporte genérico proporciona parámetros y transacciones con una sola conexión. Los documentos existentes se conservan en JSONB y el orden usa record_order. La credencial de ejecución permanece en servidor.

La carga inicial usa los servicios públicos y permisos del propietario; no se ejecuta al iniciar ni sobrescribe ediciones.

Aceptación: regresión de API, PostgreSQL con importación verificada y repetible, preservación de propietarios/contraseñas/movimientos y separación por usuario/comercio. La validación con PostgreSQL embebido se complementa con TEST_DATABASE_URL para concurrencia entre conexiones externas.


## Exportación para carga SQL directa

El puerto público transfer incorpora exportRows para entregar únicamente las tablas propias al orquestador administrativo. El paquete SQL se genera desde una copia consistente en PostgreSQL aislado, conserva IDs y relaciones e incluye las mismas migraciones e historial. No se añade una ruta HTTP de exportación. Repetir el mismo archivo no modifica datos posteriores; un esquema PaySafe ajeno o una carga distinta se rechazan sin sobrescribir. Los archivos generados son privados y no forman parte de la interfaz ni del arranque.

## Diseño de página

WhatsApp de comercio y personal: La página usa la cabecera compartida `PageTop` (`src/ui/page-top.tsx`): el título queda solo para lectores de pantalla, sin antetítulo ni descripción; los indicadores compactos (icono, etiqueta y valor en una línea, detalle como título emergente) y las acciones de la página comparten una sola fila. Configurar WhatsApp queda en esa fila; se retiró la etiqueta decorativa «WhatsApp personal» y el aviso «Tú eliges con quién compartir» pasa al final de la página.

## Navegación

La entrada «WhatsApp» del menú se sustituyó por «Pedidos» (chat interno, src/features/orders/SPEC.md). Las páginas de seguimiento de enlaces compartidos siguen en `/merchant/whatsapp` y `/account/whatsapp`.
