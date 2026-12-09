# Analítica e indicadores

## Integración y disponibilidad

Nombre visible Analítica; se conserva reporting como módulo técnico para compatibilidad VSA. Consume exclusivamente contratos públicos de payments. No posee libro financiero ni modifica pagos. app compone páginas comercial/personal y los indicadores existentes de Cobros/Mis solicitudes.

## Ownership

Proyecciones de indicadores, agregaciones y exportación. summarizeCollections conserva indicadores del comercio; summarizePersonalRequests los personales. analyze transforma registros ya autorizados y mantiene cálculos enteros en centavos; el promedio redondea al centavo más cercano.

## Analítica implementada

Rutas /merchant/analytics y /account/analytics. Redirecciones /reports y /informes de cada espacio a /analytics. Panel con filtros de hoy/7 días/30 días/historial y canal; importe registrado, cantidad/importe solicitado, promedio por movimiento y saldo actual de solicitudes seleccionadas; evolución temporal, tabla alternativa, distribución de estados/canales, clientes o comercios por importe registrado y CSV.

Solicitudes se filtran por createdAt; movimientos por receivedAt y su propio contexto autorizado, aun si la solicitud se creó antes del periodo. El saldo es actual, no una reconstrucción del saldo histórico. Excluir canceladas del importe solicitado y saldo pendiente; conservarlas en distribución/historial. Varios pagos de una solicitud se suman individualmente una vez. No confundir número de pagos y solicitudes ni afirmar que el comprador fue el ordenante.

Gráfica por día hasta 31 días, por mes en rangos mayores; accesible mediante texto y tabla. Exportación incluye filas de solicitudes y movimientos como tipos distintos, con escape CSV existente. No se insertan registros para llenar gráficas. Sin datos se presentan indicadores en cero y estados útiles.

## Contexto y métricas existentes

Comercial recibe únicamente PaymentsState autorizado por membresía; personal combina solicitudes propias y /api/account/movements. No mezclar datos entre usuarios/comercios. Comercios usan su zona; vista personal unifica en America/Mexico_City y lo indica.

En Cobros, CollectionMetrics usa la variante compacta de MetricGrid: cada indicador muestra solo ícono, etiqueta y valor en dos renglones; la descripción se conserva como texto de ayuda (title) y no cambia ningún cálculo. Analítica y las vistas personales conservan la variante completa.

Indicadores personales: vigentes con saldo, saldo pendiente no cancelado incluidas vencidas, solicitudes con abonos/saldo cubierto, vencidas con saldo. Un parcial vencido no cuenta como vigente. Estos indicadores no certifican ingresos/saldo bancario.

## Aceptación

Sumas exactas de parciales y múltiples pagos, cancelaciones, periodo de movimiento distinto a creación, filtro de canal y cero registros. Navegador: filtros, gráfico/tabla, CSV, nombre Analítica, redirección legada y separación personal/comercial. No hay proyección de datos bancarios externos o conciliación nueva.

## Diseño de página

Analítica: título solo para lectores de pantalla; Exportar datos pasa al final de la barra «Resumen de actividad», junto a canal y periodo. Los indicadores usan la variante compacta de una línea (ahora predeterminada en `MetricGrid`).
