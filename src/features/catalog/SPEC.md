# Catálogo

## Integración y disponibilidad

Clasificación: esencial para flujos basados en productos/servicios. Requiere comercio y autorización para cambios; publica consultas de catálogo/precios a orders/scheduling. Sin catálogo no se confirman nuevas selecciones; pedidos existentes conservan snapshots y no se reescriben. La indisponibilidad de una consulta puede afectar al flujo consumidor; no se promete retirada independiente.

Propuesta explícita para soportar selección pública y nota con precios. Alcance mínimo sin inventario/ERP.

## Ownership y slices

Productos/servicios, precio vigente, moneda, opciones y disponibilidad comercial. Crear/editar, activar/desactivar, listar público y consultar valores aplicables al confirmar pedido.

## Reglas

- Precio y cantidades validados en servidor.
- Notas libres no alteran precios.
- Cambios durante captura requieren revalidación.
- orders conserva snapshot; cambios futuros no modifican ventas previas.
- scheduling referencia servicios y posee capacidad/recursos y reglas operativas de reserva.

## Aceptación

Enviar precio alterado no reduce total. Producto desactivado no admite pedido nuevo. Notas históricas conservan conceptos y precio unitario original.
