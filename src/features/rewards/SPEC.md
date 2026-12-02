# Recompensas

## Integración y disponibilidad

Clasificación: complementario. Requiere contexto/autorización y hechos de payments/orders según campaña. Su ausencia no bloquea pago o entrega; se ocultan nuevas ofertas cuando corresponda, sin borrar premios obtenidos ni abandonar canjes comprometidos. Documentar vigencia y resolución antes de deshabilitar. Versionado/empaquetado independiente solo si se justifica.

## Ownership y slices

Campañas, elegibilidad, asignación, revelado y canje. Evaluar, asignar, consultar/revelar, canjear, expirar e historial.

## Reglas

Servidor asigna resultado; Canvas solo revela. Unicidad por campaña/operación elegible, no por entrega de webhook. Varios pagos de un QR no producen premios ilimitados. Abonos y excedentes respetan elegibilidad. Canje atómico; revelar repetidamente conserva resultado.

Capacidad opcional con términos/configuración pendientes; no todo pago ni comercio tiene premio.

## Aceptación

Recarga, dos pestañas y webhook duplicado no generan premios adicionales. Dos canjes concurrentes no consumen dos veces el mismo beneficio.
