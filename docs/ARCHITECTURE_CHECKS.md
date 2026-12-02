# Controles automáticos de VSA y specs

## Estado y alcance

Herramientas ejecutables con Node >=22, Git y TypeScript 5.9.3 fijado como dependencia de desarrollo. La aplicación frontend usa Node 24 con React/Vite; la API Node/SQLite también se analiza bajo src. Se instalan con `npm ci`; los comandos de revisión no modifican el código. `spec:review` sí genera un registro explícito.

El analizador cubre archivos JS/JSX/TS/TSX/MJS/CJS/MTS/CTS dentro de `src`, incluidos imports/exportaciones de tipos, require y cargas dinámicas literales. No es un compilador completo ni un sistema de aislamiento de procesos. Una importación computada se rechaza porque no es auditable estáticamente por esta implementación.

## Comandos

Desde `peysec`:

```sh
npm ci --ignore-scripts
npm run validate
npm run check:watch
```

`validate` ejecuta pruebas del validador, API de identidad/aislamiento y lógica de cobros/configuración, controles VSA y build con TypeScript/Vite. `check:watch` repite controles al guardar mientras está abierto; no bloquea guardar ni hace commits. Las pruebas de navegador se ejecutan con `npm run test:e2e`; el workflow también las incluye después de instalar Chromium. Vite sirve la UI con `npm run dev`.

```sh
npm run check:structure
npm run check -- --base main
npm run check:ci -- --base <commit-base>
```

`check:structure` revisa estructura, documentación e imports, sin afirmar revisión de cambios. `check` usa HEAD por defecto, incluye cambios staged/unstaged y archivos nuevos no ignorados. `--base` compara desde el ancestro común con esa referencia hasta el estado final actual. Una base inexistente falla, sin omitir controles silenciosamente.

CI exige `--base` o `VSA_BASE_SHA`. `EMPTY` representa incorporación inicial y revisa el árbol completo; no debe usarse para evitar revisión de una actualización existente. Un SHA de ceros de primera publicación se convierte en EMPTY. Antes del primer commit las specs nuevas pasan su validación estructural sin una versión anterior que comparar.

## Reglas verificadas

1. Cada carpeta de módulo tiene SPEC.md con título, integración/disponibilidad, responsabilidad y aceptación.
2. Cada módulo está declarado en `vsa.config.json`. `moduleImports` es una lista permitida de dependencias de código, no un manifiesto de plugins ni prueba de que todas sean obligatorias al ejecutar.
3. Entre módulos solo se importan archivos de `contracts/`, con dependencia declarada. Los contratos no importan su implementación privada.
4. Se rechazan ciclos reales entre módulos, también a través de tipos. La composición conecta puertos cuando la relación del negocio sea bidireccional; no se resuelve el ciclo ocultando imports.
5. `app` compone usando contratos o los puntos públicos configurados; `platform`, `shared` y `ui` genérica no importan negocio o composición. Los módulos no dependen de `app`.
6. Entradas `ui/`, `client/`, `shells/`, archivos `.client.*` o con `use client` no alcanzan código `server/`, `.server.*`, server-only o builtins Node en ejecución. Se sigue la cadena de imports locales; los tipos borrados no se confunden con runtime.
7. Se detectan imports sin resolver, fuentes locales fuera del proyecto, errores de sintaxis y lenguajes comunes aún sin analizador. Alias de la configuración y tsconfig se resuelven con TypeScript.
8. Se rechazan copias antiguas en docs/specs y enlaces locales rotos. Si existe spec de submódulo, la spec padre inmediata debe enlazarla.

Se permiten imports relativos de recursos estáticos existentes (CSS, SVG, imágenes y fuentes admitidas), sin permitir rutas fuera del proyecto o archivos faltantes. Los imports de código mantienen sus controles normales.

Al añadir otro lenguaje, fuentes fuera de src, paquetes/workspaces, configuración de resolución diferente o proveedores con secretos, adaptar el analizador y sus pruebas antes de asumir cobertura. La detección de servidor no identifica por sí sola todos los SDK privados de terceros: añadir reglas específicas al elegir stack/proveedores.

## Cambios y revisión de especificaciones

Un cambio de implementación en un módulo exige diferencia de contenido en su SPEC.md; espacios o saltos de línea solos no cuentan. Cambios solo de pruebas no fuerzan editar la spec. Modificar contratos públicos exige revisar también consumidores reales, incluidos los transitivos detectados.

Un refactor sin cambio funcional puede conservar su spec mediante un registro vinculado a hashes:

```sh
npm run spec:review -- payments --reason "Refactor interno que conserva entradas, resultados e invariantes existentes" --verification "npm test: casos existentes ejecutados y revisados"
```

Si se revisa contra otra base, pasar el mismo `--base` a `spec:review` y `check`. Se genera `src/features/payments/SPEC_REVIEW.json` con motivo, verificación declarada y hashes de fuentes, spec y contexto de cambios. Incluirlo en el cambio. Si código, spec o contexto cambian después, regenerar la revisión tras verificar nuevamente. Un registro de un commit anterior no aprueba cambios futuros.

El registro es una declaración revisable del autor, no una prueba de ejecución de los comandos escritos. No usarlo para cambios funcionales: en ese caso actualizar spec y pruebas. Una spec de submódulo existente también debe actualizarse si cambia implementación de su subárbol, incluso al eliminar archivos; por ahora no tiene excepción de revisión no funcional separada.

Retirar implementación de un módulo exige registrar la decisión, actualizar configuración/consumidores y conservar/resolver datos según su política. El validador no retira módulos ni verifica una migración real automáticamente.

## CI y repositorio actual

El Git raíz detectado es `ppp`; el proyecto está en `pey/peysec`. La definición se conserva en [plantilla de workflow](ci/github-actions.yml). Para este repositorio debe instalarse en `.github/workflows/peysec-vsa.yml` de la raíz Git, no dentro de la carpeta del proyecto. Usa PR/push, historial completo, npm ci, pruebas y revisión contra la base del evento.

Si se crea un repositorio independiente con peysec como raíz, adaptar rutas/filtros del workflow y working-directory a esa ubicación. No inicializar otro repositorio o cambiar hooks globales como efecto de instalar estos controles.

El archivo local no activa GitHub hasta incorporarlo y subirlo al repositorio correspondiente. Para impedir merges, un administrador debe marcar el check **VSA and specs** como obligatorio en la protección de rama/ruleset y controlar cambios a las herramientas de validación. No se ha configurado protección remota desde esta tarea. No se bloquean commits locales ni ediciones manuales.

En esta instalación se colocó una copia del workflow en `ppp/.github/workflows/peysec-vsa.yml`, fuera de la carpeta del proyecto y con autorización del usuario. Mantenerla sincronizada con la plantilla si cambian rutas o pasos. Aún requiere commit/push para que GitHub la ejecute; la protección de rama no está activada automáticamente.

## Límites de la garantía

Una spec puede cambiar de texto y seguir siendo incorrecta. Los controles comprueban estructura, dependencias y evidencia de revisión, no equivalencia semántica con el negocio. No comprueban autorización real, SQL/RLS, propiedad efectiva de tablas, corrección fiscal, contratos externos ni cumplimiento funcional. Esas garantías necesitan compilación, pruebas de comportamiento/contrato/integración y revisión cuando exista aplicación.

No exigir extracción universal: pruebas de ausencia solo para capacidades diseñadas como opcionales; esenciales deben fallar explícitamente en el flujo afectado. El validador no implementa ni certifica plugins.
