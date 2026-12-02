# Comprobantes y facturación

## Integración y disponibilidad

Clasificación: complementario al flujo de pedido/pago, con obligaciones documentales que deben conservarse. Requiere contexto/autorización y pagos/operaciones para emitir recibos; PAC solo para factura real. Sin PAC puede continuar recibo operativo si su implementación no depende de él; indicar facturación indisponible. No retirar acceso a documentos o abandonar solicitudes fiscales pendientes sin resolución. No garantizar extracción separada por defecto.

## Ownership y slices

Recibo operativo publicado desde pagos autorizados; solicitud y resultado fiscal mediante proveedor. Consultar/descargar, solicitar factura, validar, enviar al PAC, recibir resultado y recuperar error.

## Reglas

- Recibo, CFDI y comprobante externo son documentos distintos.
- Emisión depende de política fiscal validada y contrato de PAC; aquí no se establece tratamiento fiscal.
- No asumir cierre irreversible al elegir No necesito factura.
- RFC de tercero requiere validación/política explícita.
- Evitar timbrados repetidos y conciliar resultados inciertos.
- Archivos privados y secretos/certificados solo en servidor.
- No prometer CEP si no existe obtención disponible y autorizada.

## Aceptación

Error de factura no revierte pago. Reintentar no duplica emisión. Comprador solo descarga documentos propios autorizados. Demo no aparenta timbrado real.
