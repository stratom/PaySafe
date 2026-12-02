# Notificaciones

## Integración y disponibilidad

Clasificación: complementario, requerido para cumplir avisos aceptados. Consume hechos de negocio y contratos del canal elegido (por ejemplo whatsapp); no depende de un canal único para todo el producto. Un fallo no revierte pago/pedido/cita, pero debe mostrar incidencia y conservar avisos para recuperación o resolución explícita. Desactivar nuevos avisos no descarta trabajos comprometidos. Extracción no garantizada.

## Ownership y slices

Intención de aviso, programación e intentos. El canal posee entrega técnica; el módulo de negocio posee el hecho. Programar recordatorio, avisar pedido listo/pago, cancelar aviso obsoleto, reintentar y consultar incidencias.

## Reglas

Consumir hechos confirmados con entrega durable cuando el flujo lo requiera. Idempotencia por operación, aviso, versión y canal. Revalidar estado antes de enviar. Reprogramar/cancelar invalida recordatorios pendientes anteriores. Fallo de mensaje no revierte negocio.

Respetar destinatarios, preferencias, horarios y restricciones acordadas del canal. Enviado/leído requiere evidencia del adaptador, no solo una intención local.

## Aceptación

Evento repetido no duplica aviso. Cita cancelada no recibe recordatorio pendiente. Fallos visibles y recuperables sin duplicar cobros o pedidos.
