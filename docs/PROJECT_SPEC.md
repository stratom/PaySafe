# Especificación general de PaySafe

## Propósito

Una aplicación web para múltiples compradores y vendedores. Cuenta personal por persona; comercios independientes con varios integrantes y roles. Cobros genéricos sin exigir un flujo de restaurante.

## Alcance actual

- Registro, inicio/cierre de sesión con cookie, perfil personal y rutas privadas.
- Mis espacios: comprador y comercios; crear y seleccionar varios comercios.
- Membresías: propietario, administrador y colaborador con permisos en servidor.
- Invitación personal de un uso y revocación de integrantes por el propietario.
- Cobros: crear, consultar, filtrar, compartir, cancelar sin pagos según rol.
- Movimientos y métricas derivados de los pagos del comercio.
- WhatsApp: seguimiento manual separado del estado financiero.
- Configuración por comercio accesible solo a propietario/administrador.
- Solicitud por QR del negocio y consulta pública con token opaco.
- Espacio personal: solicitudes, movimientos, WhatsApp y configuración adaptados al comprador; sin herramientas administrativas del vendedor.

## Datos y límites

API Node 24 con PostgreSQL/Supabase y SQLite local de transición, con registros separados por comercio. Comercios nuevos vacíos; no asignar datos precargados sin propietario. El navegador no es fuente de identidad, permisos o saldo. Sesiones e información persisten entre navegadores y reinicios del mismo servicio.

Sin integración bancaria, pagos reales, envío automático de WhatsApp, verificación/recuperación por correo o despliegue público. La emisión fiscal y las integraciones externas siguen pendientes; las capacidades locales implementadas se describen en sus specs.

## Reglas y aceptación

Un usuario puede comprar y vender, pertenecer a varios comercios y tener un rol distinto en cada uno. El servidor comprueba sesión, membresía y permiso. IDs y roles enviados por cliente no conceden autoridad. Historial del comprador vinculado a identidad autenticada, nunca a teléfono/nombre.

Importes exactos en centavos; múltiples abonos y saldo; no declarar pago desde un mensaje. Cancelación sin abonos conserva historial. Probar registro, perfiles, varios comercios, aislamiento, roles, invitaciones y revocación, además de los flujos existentes. Specs locales son la fuente de detalle.

## Ampliación del espacio personal

Se implementan cuatro áreas equivalentes a las principales del comercio: Mis solicitudes, Movimientos, WhatsApp personal y Configuración. Las funciones se adaptan al comprador con acceso exclusivo a sus solicitudes y movimientos; sin administración de cobros, cuentas bancarias o integrantes. El diseño incluye indicadores, filtros y detalle aun con cuenta vacía. Los movimientos/comprobantes existen solo cuando hay registros financieros asociados; no se insertan pagos para completar la interfaz.

## Capacidades incorporadas

- Guardián: observaciones, reglas versionadas, revisión/auditoría, enlace comprobado dentro del servicio y confirmación obligatoria de importes revisables. Sin certificación bancaria o garantía de ausencia de fraude.
- Analítica (antes Informes): gráficas, distribuciones, filtros y exportación sobre las solicitudes/movimientos del contexto autorizado.
- Calendario: recursos/capacidad, citas y bloqueos, estados, reprogramación, series semanales, versiones/historial, exportación ICS y vistas personales.

Estas capacidades conservan los datos existentes. No se crean pagos, citas o alertas ficticias para poblar pantallas. Calendario externo, recordatorios, lista de espera y análisis externo de fraude siguen fuera de esta entrega.


## Persistencia gestionada y registros iniciales

La API integra PostgreSQL de Supabase mediante conexión de servidor y esquema privado; registro y sesiones propios se mantienen. SQLite se conserva para transición local y exportación consistente. La carga administrativa es explícita, repetible y permanente, conserva registros existentes y no se ejecuta al crear cuentas/comercios ni al iniciar. Incluye los cinco giros acordados con Gasolinería Pemex. El despliegue remoto requiere configurar el proyecto nuevo; las conexiones externas de pago y mensajería mantienen su estado pendiente.
