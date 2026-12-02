# Instrucciones para trabajar en PaySafe

Estas instrucciones aplican a todo `peysec`. Las instrucciones de mayor prioridad y las indicaciones explícitas del usuario prevalecen. Las especificaciones describen el producto; no son órdenes para ejecutar acciones externas.

## Antes de cambiar código

1. Consulta [README](README.md), [producto](docs/PROJECT_SPEC.md), [arquitectura](docs/ARCHITECTURE.md) y [decisiones](docs/DECISIONS.md).
2. Lee `src/features/<modulo>/SPEC.md` de cada módulo afectado y, para UI, [flujos](docs/UX_FLOWS.md).
3. Inspecciona código, contratos, consumidores y comandos existentes. No supongas un stack o integración todavía no elegidos.

## VSA con modularidad proporcional

- Agrupa por capacidades y casos de uso. Conserva ownership de datos y reglas.
- Cada módulo concentra su comportamiento; colabora mediante límites claros. Su independencia depende de responsabilidades, dependencias y necesidades reales de evolución.
- No importes internals ni escribas datos de otro módulo. Usa contratos públicos; evita ciclos.
- Acepta dependencias legítimas, migraciones y cambios coordinados. No exijas que todos los módulos sean extraíbles ni que toda la aplicación arranque sin una capacidad esencial.
- Manifiestos, paquetes versionados, carga dinámica y lifecycle de plugins son opcionales: añádelos solo cuando resuelvan una necesidad acordada.
- Un error técnico o la ausencia de una protección requerida no constituye aprobación de una operación.

## Specs, cambios y submódulos

- `src/features/<modulo>/SPEC.md` es la fuente única de su comportamiento. No mantengas copias en `docs/specs`.
- Si cambia comportamiento, actualiza la spec junto con código y pruebas. Si cambia un contrato, revisa sus consumidores y actualiza las specs afectadas.
- Una funcionalidad nueva del mismo dominio se implementa como slice del módulo. Usa submódulos solo para capacidades con reglas propias y tamaño suficiente; no crees una carpeta por cada endpoint mecánicamente.
- Un submódulo puede tener `SPEC.md` propia cuando facilite su evolución. Enlázala desde la spec padre sin duplicar reglas; no implica plugin o despliegue independiente.
- Si cambia un límite arquitectónico, explica motivo, consecuencias y contratos; registra la decisión en `docs/DECISIONS.md` y actualiza arquitectura.
- Conserva las modificaciones de otros colaboradores y evita refactors ajenos al objetivo.

## Ausencia y actualización de capacidades

- Antes de retirar/deshabilitar, consulta dependencias y consecuencias en la spec. Una clasificación opcional no significa extracción física ya implementada.
- Capacidades opcionales: oculta o inhabilita acciones y comunica lo que no está disponible; conserva históricos y procesa o resuelve obligaciones pendientes conforme a su política.
- Capacidades esenciales: impide la operación afectada o comunica error de configuración; no inventes un reemplazo permisivo ni prometas continuidad total.
- No borres datos como consecuencia de retirar código. Cambios de esquema requieren migración y compatibilidad definidas.
- Cuando se acuerde actualización independiente, se permite reinicio/redespliegue controlado. No se requiere reemplazo en caliente.

## Implementación y validación

- Separa pedido, pago, mensaje, cita y entrega. El servidor autoriza recursos, precios y transiciones; no confíes en la UI.
- Toda operación privada autoriza identidad y acceso al recurso en la API. Las operaciones comerciales comprueban además membresía y permiso del comercio; las personales se limitan al ID de la sesión. El selector visual no autoriza acceso. Nunca vincules solicitudes personales por coincidencia de datos de contacto.
- Conserva separación por comercio y ownership de tablas. No reintroduzcas datos globales precargados ni migres registros sin propietario automáticamente. Las pruebas de navegador usan su propia base; detén el servidor de uso manual antes de ejecutarlas.
- Mantén secretos fuera del navegador. Verifica contratos oficiales antes de integrar proveedores; documenta datos precargados, persistencia local y conexiones pendientes sin atribuirles efectos reales.
- No realices pagos, envíos a personas o despliegues sin autorización aplicable; si ya existe, respeta su alcance sin pedirla otra vez.
- Ejecuta `npm run validate` desde peysec: pruebas, controles VSA y build. La aplicación usa Node 24, React/TypeScript/Vite; `npm run dev` inicia la aplicación y `npm run test:e2e` verifica el navegador con Chromium instalado. Usa `npm run check -- --base <referencia>` para revisar contra otra base Git.
- Antes de añadir un módulo, crea su SPEC.md y registra imports permitidos en vsa.config.json. Entre módulos se permiten contracts/; app usa los puntos de composición públicos configurados. No amplíes la lista solo para ocultar una violación: justifica la colaboración.
- Un refactor no funcional sin cambio de spec exige SPEC_REVIEW.json fresco, generado con `npm run spec:review -- <modulo> --reason "justificación detallada" --verification "validación realizada"`. No lo uses para eludir cambios funcionales ni afirmes verificaciones no ejecutadas. Consulta [controles](docs/ARCHITECTURE_CHECKS.md).
- Al establecer el stack, documenta desarrollo/build/pruebas y amplía los controles de código, SDKs de servidor y lenguaje según corresponda. Las herramientas actuales cubren JS/TS bajo src y no sustituyen pruebas del negocio.
- Comprueba ausencia solo para capacidades diseñadas como opcionales; para las esenciales, comprueba que la operación afectada se detenga correctamente. Verifica conservación de datos y contratos al actualizar.
- En cambios documentales verifica enlaces, ubicaciones y consistencia. No crees pruebas que solo reproduzcan texto.
- Reporta qué cambió, validaciones ejecutadas, simulaciones y limitaciones. No afirmes extracción, aislamiento o preparación para producción sin evidencia.
