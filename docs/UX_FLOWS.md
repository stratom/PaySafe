# Flujos de PaySafe

## Acceso y espacios

/login y /register: cuenta personal única; nunca elegir un rol con privilegios desde el formulario de registro. Al entrar se muestra /spaces con «Mi cuenta», comercios autorizados y Agregar comercio. La entrada compacta muestra la cuenta y dos comercios del mismo ancho en escritorio; los demás comercios continúan debajo y en móvil las tarjetas se apilan. El mismo escudo transparente y frontal, con relieve suave, identifica acceso, entrada, todas las pestañas personales/comerciales, páginas públicas y pestaña del navegador; no se deforma con rotaciones ni sombras superpuestas. Crear comercio concede propiedad de ese nuevo negocio en servidor. Cambiar espacio remonta el contenido para evitar mezcla de registros.

Cerrar sesión invalida la cookie en servidor y lleva al acceso; rutas privadas requieren sesión válida. Un fallo de conexión no abre una cuenta local por defecto.

## Vendedor

/merchant: Cobros con solicitudes del comercio seleccionado, métricas, tarjeta QR reversible y acciones. /merchant/movements: historial financiero de ese comercio. /merchant/whatsapp: Por enviar → Enviado → Pagado; abrir WhatsApp no confirma envío o pago. Declaración del operador solo cambia seguimiento.

/merchant/settings solo propietario/administrador; perfil/banco/conexiones/preferencias separados por comercio. /merchant/team solo propietario; crear enlace de invitación a correo y rol, compartir manualmente, listar miembros y retirar acceso. Colaborador ve cobros, movimientos y WhatsApp; no configuración, equipo ni cancelación. Las llamadas directas reciben la misma restricción en servidor.

## Comprador

/account presenta solicitudes propias; /account/movements sus movimientos; /account/whatsapp la compartición personal; /account/settings edita nombre y consulta correo. No aparecen clientes del comercio, informes de vendedor o configuración bancaria. No se presentan módulos futuros como disponibles.

## Público e invitación

/business/:slug carga datos públicos mínimos del comercio; el formulario crea un cobro en servidor con canal business-qr y vigencia del comercio. Si hay sesión, se vincula al usuario autenticado; sin sesión, no se atribuye luego por datos de contacto.

/pay/:token muestra únicamente la solicitud asociada al token opaco. No permite explorar otros cobros ni procesar un pago bancario.

/join/:token permite iniciar sesión/registrarse conservando destino. Aceptar comprueba cuenta destinataria, vigencia y uso único. Correo automático, verificación y recuperación pendientes del proveedor de correo; se comunica en perfil.

## Estados

Formularios muestran errores de validación/API y bloquean dobles envíos mientras guardan. Diálogos con Escape y restauración de foco. Pantallas de carga/error no muestran datos de un comercio anterior. Diseño adaptable a móvil/escritorio.

## Cuatro áreas del espacio personal

/account: indicadores, búsqueda por comercio/referencia/concepto, filtros por estado/periodo, tabla paginada o tablero y detalle con enlace/QR. Sin datos se mantienen estructura e indicadores en cero; no aparece un gran panel vacío como única vista.

/account/movements: movimientos de solicitudes propias, filtros, detalle, CSV y comprobante imprimible. Seleccionar Ver solicitud regresa al detalle correspondiente. Exportar se bloquea sin filas.

/account/whatsapp: WhatsApp personal con tarjetas y búsqueda. Compartir abre revisión de destinatario/mensaje y después wa.me. No confirma envío o pago. El número inicial no presupone destinatario.

/account/settings: perfil personal existente, sin cuenta receptora/PEY/equipo. La ruta anterior /account/profile redirige aquí. Navegación móvil con menú y acceso a las cuatro áreas.

## Guardián, Analítica y Calendario

/merchant/guardian: Resumen, Observaciones y, para owner/admin, Reglas/Auditoría. /account/guardian: solo observaciones propias y verificador de enlace. Verificar no visita sitios externos. La tarjeta pública Guardián aparece junto a /pay/:token. Un importe revisable devuelve advertencia y pide Confirmar importe y crear; cambiar datos descarta la confirmación anterior.

/merchant/analytics y /account/analytics: filtros de periodo/canal, gráficas y tabla alternativa, estados, canales, actividad y CSV. Se muestran registros actuales del contexto; sin datos hay ceros. El nombre visible es Analítica, no Informes.

/merchant/calendar y /account/calendar: mes/semana/día/lista, fecha actual, filtros, creación, detalle e historial. El comercio confirma/atiende; comprador solicita/reprograma/cancela sus citas. Recursos/bloqueos solo owner/admin. El servidor resuelve fecha/hora de la zona indicada y rechaza falta de cupo. Serie semanal se guarda completa o no se guarda. ICS es exportación manual; recordatorios y sincronización externa permanecen pendientes.


## Transición a Supabase

Las rutas y pantallas conservan comportamiento; consultan la misma API mientras la persistencia pasa a PostgreSQL. Después de importar, el usuario inicia sesión con su contraseña existente y consulta sus comercios y asociaciones previas. La carga inicial añade cinco giros permanentes, sin duplicar Tacos El Güero ni registrar pagos/envíos confirmados. Repetir la carga no cambia ediciones ni fechas ya cargadas. La cuenta del propietario no se transforma en comprador de las solicitudes nuevas.
