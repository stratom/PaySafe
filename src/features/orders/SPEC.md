# Pedidos — extensión comercial futura

## Integración y disponibilidad

Capacidad opcional sin código activo en esta entrega. No es requisito de Cobros, Movimientos, WhatsApp ni Configuración. No conservar dependencias desde el flujo financiero hacia pedidos para un cobro genérico.

## Ownership

Si se acuerda su implementación: pedido, snapshot comercial de renglones, preparación y entrega. Estos estados se mantienen separados de pagos y mensajes; un pago no acredita entrega.

## Alcance

La operación actual gestiona solicitudes de cobro, no un restaurante. No hay tablero de preparación/entrega ni datos de pedidos en ejecución. La ruta legada /merchant/orders redirige a Cobros para conservar navegación previa. Implementar catálogo o entrega exige actualizar esta spec y revisar sus consumidores.

## Aceptación

La aplicación actual inicia y permite consultar cobros sin implementación de orders. No deben reaparecer preparación/entrega como condiciones para registrar un movimiento financiero.
