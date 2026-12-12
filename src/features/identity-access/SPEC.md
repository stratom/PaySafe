# Identidad y acceso

## Integración y disponibilidad

Base obligatoria para áreas privadas. Servidor Node 24 con PostgreSQL/Supabase y SQLite local de transición; sesiones verificadas en servidor. app consume ui/index.tsx y server/index.mjs como entradas públicas. La ausencia o fallo de identidad bloquea acceso privado; no habilita una sesión por defecto.

## Ownership y slices

Cuenta personal (ID, nombre, correo normalizado y hash de contraseña), sesión, membresía por comercio, rol e invitación. Casos: registrar, iniciar/cerrar sesión, consultar contexto, editar nombre personal, seleccionar espacio, invitar/aceptar integrante y revocar acceso. merchant posee el perfil del comercio; app coordina creación de comercio y membresía propietaria en una transacción.

Una cuenta tiene espacio personal y cero o más membresías. Un comercio admite varios integrantes. No hay un usuario global de vendedor/comprador: la misma persona puede usar ambos espacios y pertenecer a varios comercios.

## Roles y permisos

| Acción | Propietario | Administrador | Colaborador |
| --- | --- | --- | --- |
| Leer/crear cobros, movimientos y compartir | Sí | Sí | Sí |
| Cancelar cobros sin abonos | Sí | Sí | No |
| Leer/editar configuración bancaria y comercial | Sí | Sí | No |
| Invitar/retirar integrantes | Sí | No | No |

El servidor comprueba sesión y membresía en cada petición privada. El ID seleccionado en el cliente no concede acceso. Solo el propietario invita roles admin/operator; no se concede owner desde el cuerpo de una petición. No se permite retirar al propietario. Una revocación impide nuevas acciones privadas con la sesión existente.

## Registro y sesión

Correo normalizado a minúsculas, único. Nombre de hasta 80 caracteres; contraseña entre 12 y 128. Contraseña derivada con scrypt, sal aleatoria individual y comparación constante. No almacenar contraseñas/tokens en localStorage, sessionStorage o respuestas de perfil. Cookie de sesión opaca HttpOnly, SameSite=Lax, duración fija de 12 horas; Secure en producción HTTPS. Solo el hash del token se persiste. Logout invalida la sesión en servidor; el vencimiento se verifica al acceder. Limitación de intentos y tamaño de cuerpo; mutaciones requieren Origin permitido.

La selección de comercio en sessionStorage es una preferencia visual validada contra membresías del servidor. Cambiar de comercio remonta su espacio, sin conservar datos visibles del anterior. Otras pestañas reciben aviso de cambio de sesión y vuelven a consultar contexto.

## Invitaciones e identidad del comprador

Invitación de un uso con token opaco aleatorio, hash persistido, correo destinatario, rol y vencimiento de 48 horas. Aceptar exige sesión con correo coincidente y posesión del enlace. No se envía correo automáticamente: el propietario comparte el enlace directamente. No confundir este mecanismo con verificación general del correo.

Los pagos/solicitudes personales se vinculan por ID de la sesión, nunca por nombre, teléfono o correo aportado en un formulario. Contactos comerciales no acreditan pertenencia a una cuenta. No reclamar solicitudes antiguas por coincidencia de datos.

## Límites de esta entrega

La verificación de correo, recuperación de contraseña y envío de invitaciones por correo requieren configurar un servicio de correo; no están activos ni se muestran como completados. emailVerified permanece false. Registro y acceso con contraseña sí operan en servidor. Sin SSO/MFA ni despliegue público. No existen cuentas o contraseñas universales precargadas.

## Aceptación

Varias cuentas y comercios; rol por membresía; sesión persistente y logout real; contraseña no expuesta; duplicados de correo normalizados; sesión vencida; Origin incorrecto; aislamiento contra IDs/cuerpos alterados; invitación equivocada/repetida/vencida; bloqueo de escalamiento; revocación con sesión abierta; reinicio conservando datos. Navegador: registro, login, espacios, comercio, perfil personal, colaboración y ocultación de controles no autorizados.

## Navegación y configuración personal

La entrada /spaces presenta primero «Mis comercios» y después «Para ti» tanto visualmente como en el orden de navegación: a partir de 961 px, dos tarjetas comerciales y una tarjeta de cuenta de igual ancho por fila; los comercios adicionales continúan en filas dentro de su sección. En tablet los comercios se muestran en dos columnas y la cuenta como acceso horizontal; en móvil se apilan sin desbordar. Los nombres largos se ajustan y cada comercio mantiene nombre, rol y acción de entrada. El estado vacío permite agregar el primero. Crear/seleccionar comercio y cerrar sesión conservan autorización y persistencia existentes. La identidad visual compartida usa un único escudo PNG transparente, frontal y con relieve suave en todas las pantallas y en el favicon. La entrada conserva esa misma versión sin transformaciones ni sombras que dupliquen su geometría.

BuyerShell presenta Mis solicitudes, Movimientos, WhatsApp y Configuración con navegación adaptable equivalente al comercio. Equipo sigue exclusivo del propietario del comercio. /account/settings reutiliza edición de nombre/consulta de correo; /account/profile redirige conservando compatibilidad. No aparecen datos bancarios, credenciales PEY o permisos de comercio en configuración personal. Mis espacios conserva el cambio de contexto. Las cuatro vistas requieren sesión y se reconstruyen al cambiar la identidad.

## Nuevas capacidades por espacio

Navegación incorpora Calendario, Guardián y Analítica comercial/personal. Propietario/administrador editan reglas Guardián, revisan observaciones y crean recursos/bloqueos; colaborador consulta Guardián sin auditoría y gestiona citas ordinarias. Comprador solo ve datos asociados a su identidad, sin reglas comerciales ni notas internas de citas. El servicio publica consulta interna mínima de nombres por un conjunto de IDs ya autorizado por composición; no hay directorio de usuarios expuesto.


## PostgreSQL y transferencia de datos

Servidor y servicios de persistencia asíncronos. DATABASE_URL selecciona PostgreSQL/Supabase con migraciones previas y esquema privado paysafe; SQLite queda como transición local explícita sin fallback ante fallos remotos. El módulo conserva ownership de sus consultas y publica transfer para inventario, lectura de un respaldo e importación verificada de sus propias tablas. La composición coordina el orden, preservando IDs y relaciones; no se crean endpoints HTTP de carga. El transporte genérico proporciona parámetros y transacciones con una sola conexión. Los documentos existentes se conservan en JSONB y el orden usa record_order. La credencial de ejecución permanece en servidor.

Se conservan scrypt, sales, hashes, sesiones, invitaciones y roles; no se usa Supabase Auth. userById publica solo identidad segura para herramientas administrativas de composición, sin directorio HTTP.

Aceptación: regresión de API, PostgreSQL con importación verificada y repetible, preservación de propietarios/contraseñas/movimientos y separación por usuario/comercio. La validación con PostgreSQL embebido se complementa con TEST_DATABASE_URL para concurrencia entre conexiones externas.


## Exportación para carga SQL directa

El puerto público transfer incorpora exportRows para entregar únicamente las tablas propias al orquestador administrativo. El paquete SQL se genera desde una copia consistente en PostgreSQL aislado, conserva IDs y relaciones e incluye las mismas migraciones e historial. No se añade una ruta HTTP de exportación. Repetir el mismo archivo no modifica datos posteriores; un esquema PaySafe ajeno o una carga distinta se rechazan sin sobrescribir. Los archivos generados son privados y no forman parte de la interfaz ni del arranque.

## Diseño de página

Configuración personal y Equipo: La página usa la cabecera compartida `PageTop` (`src/ui/page-top.tsx`): el título queda solo para lectores de pantalla, sin antetítulo ni descripción; los indicadores compactos (icono, etiqueta y valor en una línea, detalle como título emergente) y las acciones de la página comparten una sola fila. Se retiraron los iconos decorativos de la cabecera.
