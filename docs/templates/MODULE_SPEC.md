# Nombre de la capacidad

Estado: propuesta. Sustituir esta plantilla por requisitos concretos antes de implementar.

## Integración y disponibilidad

Clasificar base/esencial para un flujo/requerido según política/complementario. Identificar dependencias obligatorias, condicionales y opcionales, consecuencias de ausencia, compromisos pendientes y conservación de datos. No exigir extracción independiente sin necesidad.

## Ownership y slices

Indicar datos y reglas propios, casos de uso, actores y límites. Publicar contratos mínimos y consumidores; registrar imports permitidos en vsa.config.json. Una organización interna por submódulos no requiere despliegue independiente.

## Reglas y estados

Describir entradas, resultados, validaciones, permisos, errores, transiciones, invariantes y consistencia según el caso. No duplicar entidades o reglas que pertenezcan a otro módulo.

## Aceptación

Definir escenarios observables de éxito, acceso, errores y recuperación según el riesgo. Indicar pruebas de contratos y consumidores si cambian interfaces. Enlazar SPEC.md de submódulos solo cuando se creen y aclarar su responsabilidad.
