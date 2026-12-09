# Cobros y movimientos

## Integración y disponibilidad

Esencial para solicitar cobros, emitir instrumentos bancarios en `pey` (`api.pey.mx`) y consultar sus movimientos. No depende de orders: una solicitud genérica puede existir sin pedido. App consume ui/index.ts y server/index.mjs; whatsapp y reporting consumen contracts/index.ts. Sin `PEY_API_KEY`, el módulo conserva consulta e historial y rechaza explícitamente (`503`) la emisión de instrumentos bancarios sin simular pagos falsos.

## Ownership

Charge, ChargeLine, ReceivedPayment, `payment_instruments`, `payment_webhook_events` y `payment_orphan_events`; creación/cancelación autorizada en servidor, emisión de QR CoDi (`POST /codi/qr`), CoDi Push (`POST /codi/pn`) y Payment Links (`POST /payment-link/create`), recepción de webhooks firmados (Standard Webhooks), conciliación (`GET /transaction/api-key`), consulta de saldo y estado, filtros, tarjeta reversible, historial, CSV y comprobante de operación. Contrato de estado versión 2; persistencia dual en SQLite y PostgreSQL (esquema `paysafe`) con migración versionada `20261205000100_pey_engine.sql` y registro en `moduleTransfer`. Los registros iniciales son soporte de pruebas del dominio; no se cargan en comercios nuevos.

## Reglas

Importes enteros en centavos, positivos y exactos. Un cobro admite varios pagos; se suman por chargeId. Saldo=max(0, solicitado-recibido). Cubierto=Pagado; con abonos=Parcial; sin abonos puede ser Pendiente, Vencido o Cancelado. Un parcial conserva su estado financiero tras vencer y se bloquea la compartición de cobro fuera de vigencia. Pagos cubiertos prevalecen sobre el vencimiento.

Crear valida cliente, concepto, monto, teléfono opcional, canal y vigencia; asigna ID opaco/referencia y selecciona el nuevo registro. Admite `note` opcional (texto libre, recortado, hasta 500 caracteres; vacía no se guarda) como nota interna del comercio: se muestra en la tarjeta y su detalle, y nunca se incluye en la proyección pública /pay/:token ni en las vistas del comprador (/api/account/charges y /api/account/movements). El formulario agrupa importe y cliente, concepto, nota, y teléfono/canal/vigencia en filas para caber sin desplazamiento. Cancelar conserva historial y no se permite con pagos. No hay acción manual para declarar Pagado ni devolución implícita. El historial contiene movimientos individuales, no solicitudes duplicadas.

La página Cobros prioriza el espacio de trabajo: conserva un título accesible no visible («Cobros.»), muestra los indicadores compactos arriba, coloca «Nuevo cobro» en la cabecera del panel de solicitudes junto a Tabla/Tablero (botón flotante en móvil) y el aviso del enlace del negocio al final de la página. Tabla/tablero con filtros de texto, canal, estado y periodo; tabla paginada. Tarjeta frente/reverso, renglones/precios cuando existen, WhatsApp verde y dos acciones secundarias en la misma fila. El frente de la tarjeta muestra únicamente el QR CoDi del instrumento `qr` pendiente y vigente más reciente del cobro (contenido `qrString` emitido por PEY, con indicación de prueba si aplica); sin instrumento vigente muestra un marcador visual no escaneable con la acción «Generar QR CoDi» o el motivo (pagado, cancelado, vencido, CoDi no configurado). La sección «Cobrar ahora» (QR CoDi, a su celular, link de pago) abre un panel sobre el mismo cobro que emite o reutiliza el instrumento, consulta el estado en segundo plano sin pantalla de carga y muestra el pago al confirmarse. Los QR de «Mostrar QR», del negocio y de las vistas personales codifican enlaces web /pay/:token o /business/:slug, nunca instrumentos bancarios. El contador procede del vencimiento almacenado.

Movimientos filtra pagos, totaliza el conjunto filtrado, exporta CSV con escape de fórmulas y genera comprobante imprimible no fiscal. La consulta pública obtiene una proyección limitada del servidor; no acredita una liquidación bancaria.

## Proveedor PEY y modo de prueba controlado

`pey-client.mjs`, `webhook-signature.mjs`, `instruments.mjs` y `reconciliation.mjs` encapsulan la pasarela `pey` dentro de `payments/server/`. Los secretos (`PEY_API_KEY`, `PEY_WEBHOOK_SECRET`) permanecen en servidor. Un mismo `Charge` (`payment_charges`) puede emitir múltiples `payment_instruments` (`qr`, `push`, `link`) conservando su ID, referencia y enlace `/pay/:token`, con `num_ref` atómico (secuencia `payment_numref_seq` / `payment_counters`) y concepto sanitizado a 40 caracteres.

`POST /api/webhooks/pey` responde 503 sin procesar nada si `PEY_WEBHOOK_SECRET` no está configurado (los ids de instrumento son públicos; un evento sin firma no prueba nada) y, con secreto, verifica `webhook-id`, `webhook-timestamp` y `webhook-signature` (Standard Webhooks) sobre el cuerpo crudo, serializa con `db.lock(...)`, aplica doble deduplicación (`event_key` e índice único parcial sobre `(provider, provider_tx_id)`) y asocia únicamente por identificadores inequívocos (`instrumentId`, `chargeId`, `clientReferenceId`, `paymentLinkId`, `codiQrId`, `payableId`, `transactionId` o `num_ref`+importe), sin emparejar únicamente por monto. Pagos no reconocidos o tardíos sobre cobros cancelados/saldados se conservan en `payment_orphan_events`. La conciliación periódica (cada 15 s) y manual consulta `GET /transaction/api-key` ignorando transacciones ajenas.

Con `PEY_TEST_AMOUNT` (ej. `0.01`), Guardián sigue evaluando el importe real del cobro y cada instrumento separa `requested_amount_cents` de `charged_amount_cents`. `PEY_TEST_CREDIT_MODE` (`requested` | `actual`) controla si al confirmarse el cobro de prueba se liquida el importe solicitado marcando el movimiento (`isTestPayment: true`, `providerChargedCents`) y su etiqueta en recibos/UI, o solo los centavos reales cobrados. En producción (`NODE_ENV=production`) el arranque falla si `PEY_TEST_AMOUNT` está definido sin `PEY_ALLOW_TEST_AMOUNT=1`.

## Verificación de QR emitidos (Guardián, fase 1)

Cada instrumento `qr` guarda `qr_hash` (SHA-256 del contenido exacto emitido por PEY, sin espacios externos; índice único) y `verify_code` (6 caracteres aleatorios en Base32 de Crockford, sin I/L/O/U). Ambos se calculan al emitir; los QR anteriores se completan al arrancar de forma idempotente. Push y Link no los llevan. El código se muestra junto al QR CoDi dentro del sello «Protegido por Guardián» (`src/ui/qr-seal.tsx`, compartido y presentacional) como «{referencia} · {código en dos grupos}», con enlace a `/verificar?ref=…&code=…`: versión compacta en la tarjeta y el panel Cobrar, versión con instrucción en /pay/:token. La huella nunca sale del servidor.

`lookupQr` reconoce un QR propio por contenido exacto o por referencia + código (normaliza mayúsculas, espacios, guiones, O→0 e I/L→1) y devuelve solo: método, comercio, instrumento, referencia, importe, saldo, importe cobrado al proveedor, marca de prueba, estado del instrumento (un `pending` vencido se reporta `expired`), estado del cobro y vigencia. Sin coincidencia única devuelve null; nunca aproxima por monto ni texto. No incluye cliente, teléfono, nota, token público ni IDs de PEY, y no modifica datos. La decisión mostrada al cliente pertenece a Guardián (docs/guardian.md).

## Aceptación

Pruebas de centavos, validación de creación, múltiples pagos/parcial, cancelación con y sin abonos, filtros, zona horaria, validación de estado, referencias duplicadas, firma Standard Webhooks, idempotencia por `webhook-id` y `provider_tx_id`, aislamiento multi-comercio con `PEY_TEST_AMOUNT=0.01`, conciliación `GET /transaction/api-key`, cobros cancelados con pago tardío y pagos huérfanos en SQLite y PostgreSQL (PGlite). Navegador: crear/persistir, detalle reversible, QR, cancelación, historial sin pagos inventados.

## Persistencia y acceso por comercio

La implementación activa usa payment_charges/payment_movements en SQLite mediante server/index.mjs; ya no lee paysafe:v2:payments ni carga registros iniciales al crear comercio. Los datos iniciales del módulo se conservan para pruebas puras de dominio, sin atribuirlos a cuentas nuevas.

API autoriza sesión y membresía en todos los recursos privados, con merchantId resuelto desde la ruta autorizada. Cliente no escribe movimientos ni buyerUserId. Crear admite roles del comercio; cancelar solo owner/admin y sin abonos. Los formularios esperan respuesta del servidor antes de anunciar éxito.

QR de consulta usa publicToken aleatorio, no el ID/folio. Proyección pública muestra solo datos de esa solicitud y sus totales, sin configuración/miembros/otros cobros. /business/:slug crea en servidor con canal y vigencia fijados por comercio. buyerUserId se fija exclusivamente desde la sesión actual; solicitud anónima no se vincula por coincidencias. /account solo consulta solicitudes propias. No se registra ningún pago real en estas operaciones.

Aceptación ampliada: aislamiento por comercio/usuario frente a IDs alterados, rechazo de cancelación por colaborador, solicitud visible entre navegadores, token público de alcance limitado, asociación al comprador autenticado y persistencia tras reinicio.

## Vistas personales de solicitudes y movimientos

El comprador dispone de /account (Mis solicitudes) y /account/movements, usando PersonalCharge y PersonalMovement como contratos públicos. Mis solicitudes incorpora indicadores por composición, filtros de texto/estado/periodo, tabla paginada o tablero, tarjeta de detalle, QR de consulta y compartición manual mediante callback. Sin registros conserva estructura, indicadores en cero y orientación útil. No permite crear/cancelar cobros administrativos ni escribir movimientos.

GET /api/account/charges conserva compatibilidad y añade timeZone del comercio. GET /api/account/movements devuelve únicamente movimientos de solicitudes cuyo buyer_user_id coincide con la sesión, comprobando además coincidencia de merchant_id entre solicitud y movimiento. Parámetros de usuario/comercio del cliente no amplían acceso. La composición añade nombre y zona horaria del comercio, sin configuración bancaria o miembros.

Movimientos personales permite buscar/filtrar, exportar solo las filas filtradas y consultar/imprimir el comprobante no fiscal de un movimiento propio. Los importes corresponden a pagos registrados en solicitudes vinculadas; no se afirma identidad del ordenante bancario. Los controles de exportación se deshabilitan sin datos. No se crean tablas ni se alteran registros existentes.

Aceptación: cuenta vacía con estructura completa, filtros y selección coherentes, navegación desde movimiento a solicitud, CSV y comprobante propios, separación de compradores incluso dentro del mismo comercio y exclusión de movimientos con contexto de comercio inconsistente. El proveedor bancario continúa pendiente; las pruebas de movimientos usan exclusivamente bases aisladas.

## Integración de Guardián y citas

Ambas rutas HTTP de creación de solicitudes pasan por Guardián en composición. El contrato NewChargeInput admite guardianToken opcional para una confirmación de revisión; no altera la validación de centavos. REVIEW no crea el cobro hasta confirmación válida; DENY lo detiene. No se vincula un cobro comercial al vendedor como comprador por ser su actor: ambas identidades se distinguen.

El servidor publica validación de borrador e IDs de compradores asociados para que app coordine citas, sin imports privados desde scheduling. Una cita solo referencia un cobro existente del mismo comercio; reprogramar/atender/cancelar no escribe movimientos. Consulta pública conserva su contrato y dispone de una comprobación Guardián limitada por token.


## PostgreSQL y transferencia de datos

Servidor y servicios de persistencia asíncronos. DATABASE_URL selecciona PostgreSQL/Supabase con migraciones previas y esquema privado paysafe; SQLite queda como transición local explícita sin fallback ante fallos remotos. El módulo conserva ownership de sus consultas y publica transfer para inventario, lectura de un respaldo e importación verificada de sus propias tablas. La composición coordina el orden, preservando IDs y relaciones; no se crean endpoints HTTP de carga. El transporte genérico proporciona parámetros y transacciones con una sola conexión. Los documentos existentes se conservan en JSONB y el orden usa record_order. La credencial de ejecución permanece en servidor.

La carga inicial usa los servicios públicos y permisos del propietario; no se ejecuta al iniciar ni sobrescribe ediciones.

Aceptación: regresión de API, PostgreSQL con importación verificada y repetible, preservación de propietarios/contraseñas/movimientos y separación por usuario/comercio. La validación con PostgreSQL embebido se complementa con TEST_DATABASE_URL para concurrencia entre conexiones externas.


## Exportación para carga SQL directa

El puerto público transfer incorpora exportRows para entregar únicamente las tablas propias al orquestador administrativo. El paquete SQL se genera desde una copia consistente en PostgreSQL aislado, conserva IDs y relaciones e incluye las mismas migraciones e historial. No se añade una ruta HTTP de exportación. Repetir el mismo archivo no modifica datos posteriores; un esquema PaySafe ajeno o una carga distinta se rechazan sin sobrescribir. Los archivos generados son privados y no forman parte de la interfaz ni del arranque.

## Diseño de página

Movimientos (comercio y personal): La página usa la cabecera compartida `PageTop` (`src/ui/page-top.tsx`): el título queda solo para lectores de pantalla, sin antetítulo ni descripción; los indicadores compactos (icono, etiqueta y valor en una línea, detalle como título emergente) y las acciones de la página comparten una sola fila. Exportar CSV queda en esa fila. Mis solicitudes sigue el patrón de Cobros: indicadores arriba, Actualizar como botón de icono junto a Tabla/Tablero y el aviso «Tu próxima solicitud empieza con un enlace» al final de la página.

## Pedidos por chat

Canal `chat` («Chat WhatsApp») para cobros enviados al chat interno (al aprobar un pedido o como cobro directo) (src/features/orders/SPEC.md). `payments.onPaid(listener)` avisa a los suscriptores cuando un webhook verificado o la conciliación registran un pago; un error del suscriptor se registra y no afecta el pago.

`ChargeForm` acepta `defaults` (cliente, concepto, nota) y, con `fixedChannel="chat"`, muestra el canal «Chat WhatsApp»; la app lo reutiliza junto con `ChargeCard` en el panel del chat.
