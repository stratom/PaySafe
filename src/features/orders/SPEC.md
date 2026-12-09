# Pedidos por chat

## Integración y disponibilidad

Chat propio de PaySafe entre un cliente (espacio personal) y un comercio, donde el cliente pide, el comercio aprueba con un importe y el cobro con QR CoDi llega dentro de la conversación. Sustituye en la navegación a la sección «WhatsApp» (las rutas `/merchant/whatsapp` y `/account/whatsapp` siguen disponibles para el seguimiento de enlaces compartidos). No es WhatsApp de Meta ni se conecta a él.

`app` compone el módulo (`src/app/server/chat.mjs`) con identity (sesión y membresías), merchant (nombre, slug y vigencia), payments (cobro, QR y aviso de pago) y Guardián (reglas al crear el cobro). orders no importa servidores de otros módulos; publica `ordersService`, `createChatBus`, `transfer` y contratos en `contracts/`.

## Ownership

`chat_conversations` (una por comprador y comercio, con cursores de lectura de cada lado), `chat_orders` (`requested → approved | rejected | cancelled`, importe y cobro vinculado) y `chat_messages` (`text`, `order`, `charge`, `paid`, `rejected`, `cancelled`). El cobro, su QR y los pagos pertenecen a payments; un pedido solo guarda el id del cobro. Un pago no acredita entrega: no hay estados de preparación ni entrega.

## Flujo

1. El cliente abre `/business/:slug` y toca «Hacer pedido por chat» (sin sesión, inicia sesión y vuelve), o en Pedidos toca «Nuevo chat»: ve sus propios comercios y aquellos donde ya tiene solicitudes o chat, y puede buscar cualquier comercio por nombre (mínimo 2 caracteres, máximo 20 resultados, solo nombre y enlace, igual que la página pública). Se abre o retoma su conversación con ese comercio. Un miembro puede abrir un chat con su propio comercio para probarlo como cliente; en ese caso aparece en ambos espacios.
2. El cliente escribe mensajes o envía un texto como **pedido** (hasta 500 caracteres; máximo 5 pedidos esperando respuesta por conversación).
3. Cualquier miembro del comercio aprueba con un importe (1 a 99,999,999 centavos) o rechaza. Aprobar crea un cobro con canal `chat` («Chat WhatsApp»), cliente = nombre del comprador, concepto = primera línea del pedido, nota interna con el pedido completo y comprador vinculado, así que aparece en «Mis solicitudes». Pasa por Guardián: si pide confirmación de importe, la UI muestra «Confirmar importe y aprobar» y reenvía con el token. Un pedido solo se aprueba una vez; si dos aprobaciones compiten, la perdedora cancela su cobro.
4. Con PEY activo se emite el QR CoDi de inmediato y la tarjeta del cobro lo muestra con el sello de Guardián; si no se pudo emitir, el cliente lo genera desde el enlace del cobro.
5. Cuando payments confirma el pago (webhook firmado o conciliación) se agrega el mensaje «Pago recibido» y la tarjeta pasa a «Pagado».
6. El cliente puede cancelar un pedido que aún no se atiende.
7. El comercio también puede enviar un **cobro directo** sin pedido previo (importe y concepto obligatorios, nota opcional): queda registrado como pedido ya aprobado con ese concepto y su cobro, con las mismas reglas de Guardián, canal y emisión de QR. Al aprobar un pedido también puede sustituir el concepto (por defecto la primera línea) y añadir una nota.

## Reglas

- Solo el comprador de la conversación y los miembros de su comercio la leen o escriben; cualquier otro recibe `404`/`403`.
- En el chat **no se envían imágenes ni QR**: el único QR es el que genera PaySafe al aprobar. Los mensajes son texto plano de hasta 1,000 caracteres, sin caracteres de control ni de control bidireccional; React los muestra escapados.
- Límite de 40 envíos por minuto por usuario (mensajes y pedidos).
- Tiempo real con Server-Sent Events (`GET /api/chat/stream`): el servidor solo avisa «cambió la conversación X» a quien participa en ella; el contenido se pide con la sesión. Respaldo: sondeo cada 15 s.
- Abrir una conversación la marca leída para ese lado; la lista muestra no leídos y, al comercio, pedidos por atender.

## Rutas

| Método y ruta | Quién | Uso |
|---|---|---|
| `POST /api/account/conversations` `{ slug }` | Cliente | Abre o retoma la conversación |
| `GET /api/account/conversations` | Cliente | Lista con comercio, último mensaje y no leídos |
| `GET /api/account/merchants[?q=]` | Con sesión | Directorio para iniciar chat: propios, con historial o chat, o búsqueda por nombre |
| `GET /api/account/conversations/:id[?after=cursor]` | Cliente | Hilo, pedidos y cobros; marca leído |
| `POST /api/account/conversations/:id/messages` `{ text }` | Cliente | Mensaje |
| `POST /api/account/conversations/:id/orders` `{ text }` | Cliente | Pedido |
| `POST /api/account/conversations/:id/orders/:orderId/cancel` | Cliente | Cancela un pedido pendiente |
| `GET /api/merchants/:m/conversations[/:id]` | Miembros | Bandeja e hilo |
| `POST /api/merchants/:m/conversations/:id/messages` | Miembros | Mensaje |
| `POST /api/merchants/:m/conversations/:id/charges` `{ amountCents, concept, customer?, phone?, expiresInMinutes?, note?, guardianToken? }` | Miembros | Cobro directo al chat |
| `POST /api/merchants/:m/orders/:orderId/approve` `{ amountCents, concept?, customer?, phone?, expiresInMinutes?, note?, guardianToken? }` | Miembros | Aprueba y cobra |
| `POST /api/merchants/:m/orders/:orderId/reject` `{ reason? }` | Miembros | Rechaza |
| `GET /api/chat/stream` | Con sesión | Avisos en tiempo real |

## Interfaz

Sección «WhatsApp» (ruta `pedidos`) en ambos espacios, con colores de WhatsApp (encabezado verde, fondo café claro, mensajes propios en verde claro): indicadores compactos (conversaciones, por atender/esperando respuesta, sin leer), lista de conversaciones y el hilo. El cliente tiene «Pedir» además de enviar; el comercio ve en cada pedido el importe, «Aprobar y cobrar» y «Rechazar». El chat tiene altura acotada (máximo 620 px) para que el cuadro de mensaje quede junto a la conversación. Con una conversación abierta, el comercio ve a la derecha un panel que compone la app con los componentes de Cobros (payments): el formulario «Nuevo cobro» (`ChargeForm`, canal fijo «Chat WhatsApp», cliente y concepto prellenados) cuando hay un pedido por atender —con «Rechazar pedido»— o aún no hay cobros en el chat; y, si no, la misma tarjeta de cobro de Cobros (`ChargeCard`) del último cobro del chat, con sus acciones (ver detalle, cobrar con QR/celular/link, compartir por WhatsApp, mostrar QR, crear otro cobro, copiar enlace, cancelar). «Crear otro cobro» vuelve al formulario y el cobro se envía al chat. El módulo orders solo expone el contexto del panel (`ChatChargePanelContext`); no importa la UI de payments. Bajo 1,100 px el panel pasa debajo del chat. En móvil se muestra la lista o el hilo (con volver) y se ocultan los indicadores.

## Persistencia

SQLite crea las tablas al iniciar. PostgreSQL usa la migración `20261209000100_chat_orders.sql` con permisos para `paysafe_api`. `transfer` exporta e importa las tres tablas.

## Aceptación

Flujo completo con QR y pago por webhook, cobro directo y aprobación con concepto/nota propios, una conversación por par, aislamiento, aprobación única, rechazo, cancelación, no leídos, cursor incremental, PostgreSQL (PGlite) y navegador con dos sesiones en tiempo real y diseño móvil.
