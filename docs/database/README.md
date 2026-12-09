# Base de datos de PaySafe

Referencia técnica para compartir y consultar con personas o herramientas de IA. Estructura verificada en Supabase el **9 de diciembre de 2026**: PostgreSQL, esquema `paysafe`, **25 tablas**, **9 claves foráneas** y **18 índices adicionales** a los asociados a restricciones.

Las tablas `payment_instruments`, `payment_webhook_events` y `payment_orphan_events`, y la secuencia `payment_numref_seq`, provienen de la migración [`20261205000100_pey_engine.sql`](../../supabase/migrations/20261205000100_pey_engine.sql), aplicada con `npm run db:migrate` el 5 de diciembre de 2026.

La migración [`20261208000100_guardian_qr.sql`](../../supabase/migrations/20261208000100_guardian_qr.sql) (Guardián: `qr_hash`, `verify_code` y sus 2 índices en `payment_instruments`, ver [propuesta](../guardian.md)) se aplicó el 8 de diciembre de 2026.

La migración [`20261209000100_chat_orders.sql`](../../supabase/migrations/20261209000100_chat_orders.sql) agrega `chat_conversations`, `chat_orders` y `chat_messages` (Pedidos por chat, ver [spec](../../src/features/orders/SPEC.md)), con 2 claves foráneas y 4 índices. Se aplicó el 9 de diciembre de 2026; desde entonces el esquema tiene **25 tablas**, **9 claves foráneas** y **18 índices adicionales**.

## Archivos y alcance

| Archivo | Contenido |
| --- | --- |
| [schema.sql](schema.sql) | DDL de las tablas actuales: columnas, tipos, valores predeterminados, identidades, nulabilidad, PK, FK, unicidad, CHECK e índices |
| [schema.mmd](schema.mmd) | Fuente Mermaid del diagrama físico, también incluida abajo |
| [diagram.svg](diagram.svg) | Vista visual por módulos, con ejemplos de relaciones lógicas |

Comparte esta carpeta completa. Para análisis técnico, lee primero este documento y después `schema.sql`; la imagen es complementaria. Los archivos no contienen filas de negocio, correos de usuarios, contraseñas, valores de hashes, sesiones ni credenciales de conexión. Los nombres de columnas como `password_hash` y `token_hash` forman parte de la estructura.

`schema.sql` es una **instantánea documental**, no una migración ni un respaldo de datos. Si se ejecuta para inspección, debe hacerse en una base vacía y aislada. No incluye roles de acceso, GRANT/REVOKE, políticas de seguridad, valores actuales de secuencias ni configuración del proveedor. La operación y los permisos se establecen mediante las [migraciones versionadas](../../supabase/migrations) y las herramientas indicadas en la [guía de despliegue](../SUPABASE_DEPLOYMENT.md).

## Ownership por módulo VSA

| Propietario | Tablas | Responsabilidad |
| --- | --- | --- |
| `identity-access` | `access_users`, `access_sessions`, `access_memberships`, `access_invitations` | Identidad, sesiones, acceso a comercios e invitaciones |
| `merchant` | `merchant_profiles` | Perfil, identificador público y configuración del comercio |
| `payments` | `payment_charges`, `payment_movements`, `payment_instruments`, `payment_webhook_events`, `payment_orphan_events` | Solicitudes de cobro, vínculo con comprador, movimientos, instrumentos PEY (QR CoDi, Push, Link), buzón idempotente de webhooks y pagos no emparejados |
| `whatsapp` | `whatsapp_shares` | Registro de compartición manual de cobros |
| `orders` | `chat_conversations`, `chat_orders`, `chat_messages` | Pedidos por chat: una conversación por cliente y comercio, pedidos con su cobro vinculado y mensajes |
| `fraud-shield` | `guardian_rules`, `guardian_audit`, `guardian_reviews`, `guardian_challenges` | Reglas locales de Guardián, auditoría, revisiones y confirmaciones |
| `scheduling` | `calendar_resources`, `calendar_appointments`, `calendar_history` | Recursos, citas e historial versionado |
| Plataforma/composición | `schema_migrations`, `data_imports`, `data_batches`, `direct_loads` | Historial técnico de migraciones, importaciones y cargas |

`reporting` (Analítica) calcula proyecciones de datos autorizados y no posee tablas propias. Los módulos futuros definidos únicamente mediante specs no incorporan tablas a esta instantánea. Cada módulo conserva sus reglas y SQL; la composición coordina servicios públicos. El esquema compartido no implica acceso directo entre internals de módulos ni despliegues independientes.

## Claves foráneas declaradas en PostgreSQL

| Tabla y columna origen | Referencia | Cardinalidad desde el padre |
| --- | --- | --- |
| `access_sessions.user_id` | `access_users.id` | Un usuario puede tener cero o más sesiones |
| `access_memberships.user_id` | `access_users.id` | Un usuario puede tener cero o más membresías |
| `payment_movements.charge_id` | `payment_charges.id` | Un cobro puede tener cero o más movimientos |
| `payment_instruments.charge_id` | `payment_charges.id` | Un cobro puede tener cero o más instrumentos PEY; cambiar de QR a Link o Push crea otro instrumento sin cambiar el cobro |
| `payment_orphan_events.resolved_charge_id` | `payment_charges.id` | Opcional: un pago huérfano puede asignarse después a un cobro |
| `calendar_appointments.resource_id` | `calendar_resources.id` | Un recurso puede tener cero o más citas |
| `data_batches.owner_id` | `access_users.id` | Un usuario puede tener cero o más registros de lote |
| `chat_orders.conversation_id` | `chat_conversations.id` | Una conversación puede tener cero o más pedidos |
| `chat_messages.conversation_id` | `chat_conversations.id` | Una conversación puede tener cero o más mensajes |

Las siete FK usan referencias por ID; no son claves compuestas con `merchant_id`. La coincidencia de comercio y la autorización se comprueban en los flujos de la API. Las FK no declaran `ON DELETE CASCADE`.

## Relaciones lógicas: no son FK SQL

| Referencia lógica | Destino conceptual | Observación |
| --- | --- | --- |
| `merchant_id` en tablas de módulos | `merchant_profiles.id` | Contexto del comercio; no existe una FK de comercio en esta instantánea |
| `payment_charges.buyer_user_id` | `access_users.id` | Comprador opcional; no se asigna por coincidencia de correo o teléfono |
| `calendar_appointments.buyer_id` | `access_users.id` | Comprador opcional de la cita |
| `whatsapp_shares.charge_id` | `payment_charges.id` | Cobro compartido; no acredita un pago ni una entrega |
| `guardian_reviews.charge_id` | `payment_charges.id` | Solicitud asociada a una revisión |
| `calendar_appointments.data.chargeId` | `payment_charges.id` | Vínculo opcional dentro de JSONB; no es una columna `charge_id` |
| `calendar_history.appointment_id` | `calendar_appointments.id` | Identificador de la cita cuyo snapshot se conserva |
| `payment_webhook_events.charge_id` / `instrument_id` | `payment_charges.id` / `payment_instruments.id` | Resultado de emparejar el aviso; vacío si el evento terminó como huérfano o rechazado |

`actor_id` es trazabilidad de una acción; no está declarado como FK y no debe interpretarse siempre como un usuario registrado: los desafíos admiten actores invitados. PostgreSQL no garantiza integridad referencial para las relaciones lógicas de esta sección. El diagrama físico siguiente solo dibuja FK reales. El SVG marca con `LR` las referencias lógicas y dibuja algunas como ejemplos con líneas punteadas.

## Tipos y documentos JSONB

- Los identificadores son **TEXT**, aunque muchos valores generados tienen formato UUID.
- Las 18 tablas de módulos tienen `record_order BIGINT GENERATED ALWAYS AS IDENTITY`, utilizado para conservar orden. No es su clave primaria ni un permiso de acceso. Está incluido en SQL/Mermaid y omitido en la imagen para facilitar lectura.
- `expires_at`, `accepted_at` y `consumed_at` son BIGINT cuando aparecen en identidad/desafíos; representan tiempos en milisegundos del protocolo actual. Algunas fechas operativas de calendario/auditoría son TEXT; los metadatos técnicos utilizan TIMESTAMPTZ. No interpretar todos los tiempos como el mismo tipo SQL.
- `merchant_profiles.settings` conserva la configuración del comercio. `payment_charges.data` y `payment_movements.data` contienen documentos del dominio, incluidos importes enteros en centavos. Los campos internos de JSONB no son columnas SQL ni tienen automáticamente restricciones relacionales.
- `guardian_rules.data` guarda reglas; `calendar_resources.data`, datos del recurso; `calendar_appointments.data` y `calendar_history.data`, snapshots del calendario. `report` conserva informes técnicos de carga.
- Las tablas PEY usan columnas explícitas en lugar de JSONB para los datos que se emparejan o deduplican: `pey_id`, `pey_tx`, `num_ref`, `provider_tx_id` y `event_key`. Los importes son centavos enteros: `requested_amount_cents` es lo que debe el cliente y `charged_amount_cents` lo que se pidió a PEY (difieren solo con `PEY_TEST_AMOUNT`, marcado con `is_test_amount = 1`). `payload` guarda el aviso recibido, sin secretos. Los tiempos `created_at`, `expires_at`, `paid_at` y `received_at` son BIGINT en milisegundos.
- Idempotencia de webhooks: `payment_webhook_events.event_key` (webhook-id o identificador de transacción) impide procesar dos veces el mismo aviso, y el índice único parcial `webhook_events_by_provider_tx` impide registrar dos veces como `paid` la misma transacción PEY, aunque llegue por otro aviso o por conciliación. `payment_orphan_events.provider_tx_id` es único por la misma razón.
- `payment_instruments.qr_hash` es la huella SHA-256 del QR CoDi emitido (única) y `verify_code` el código corto aleatorio que se muestra junto al QR; solo los instrumentos `qr` los tienen.
- `payment_numref_seq` genera la referencia numérica CoDi (`num_ref`) entre 1000 y 9999999 y reinicia al llegar al máximo.
- La estructura interna y las reglas actuales de cada documento JSONB se consultan en los contratos y `SPEC.md` del [módulo propietario](../../src/features). Esta carpeta no duplica esas especificaciones.

## Acceso y seguridad del modelo

La aplicación utiliza autenticación propia, hashes scrypt y cookies HttpOnly; no utiliza Supabase Auth para estas cuentas. El navegador consulta la API y la API conecta a PostgreSQL con un rol de ejecución restringido. Mantener `paysafe` fuera de los esquemas expuestos en Supabase Data API.

La API comprueba sesión, membresía, rol y contexto del recurso. No asumir políticas basadas en `auth.uid()` ni aislamiento automático por tener una columna `merchant_id`. Los roles de membresía actuales son `owner`, `admin` y `operator`; este último permite operaciones y no es un rol de solo lectura. Conservar datos en Supabase no acredita liquidación bancaria ni integración activa con WhatsApp Business. Un movimiento solo cuenta como pago PEY real cuando proviene de un webhook con firma válida o de la conciliación con la API de PEY, y se empareja por identificadores exactos (nunca por monto). Los movimientos de prueba con `PEY_TEST_AMOUNT` quedan marcados como prueba.

## Diagrama físico Mermaid

<!-- physical-schema:start -->
```mermaid
erDiagram
  access_invitations {
    text token_hash PK
    text merchant_id
    text email
    text role
    bigint expires_at
    bigint accepted_at
    bigint record_order
  }
  access_memberships {
    text user_id PK,FK
    text merchant_id PK
    text role
    bigint record_order
  }
  access_sessions {
    text token_hash PK
    text user_id FK
    bigint expires_at
    bigint record_order
  }
  access_users {
    text id PK
    text name
    text email UK
    text salt
    text password_hash
    bigint record_order
  }
  calendar_appointments {
    text id PK
    text merchant_id
    text buyer_id
    text resource_id FK
    text start_at
    text end_at
    text status
    integer version
    jsonb data
    bigint record_order
  }
  calendar_history {
    text appointment_id PK
    integer version PK
    text changed_at
    jsonb data
    bigint record_order
  }
  calendar_resources {
    text id PK
    text merchant_id
    jsonb data
    bigint record_order
  }
  data_batches {
    text batch_key PK
    text owner_id FK
    timestamptz created_at
    jsonb report
  }
  data_imports {
    text source_hash PK
    timestamptz imported_at
    jsonb report
  }
  direct_loads {
    text load_id PK
    timestamptz loaded_at
    jsonb report
  }
  guardian_audit {
    text id PK
    text merchant_id
    text actor_id
    text action
    integer rule_version
    text created_at
    text details
    bigint record_order
  }
  guardian_challenges {
    text token_hash PK
    text merchant_id
    text actor_id
    text fingerprint
    integer rule_version
    bigint expires_at
    bigint consumed_at
    bigint record_order
  }
  guardian_reviews {
    text id PK
    text merchant_id
    text charge_id
    integer rule_version
    text actor_id
    text reviewed_at
    text note
    bigint record_order
  }
  guardian_rules {
    text merchant_id PK
    jsonb data
    bigint record_order
  }
  merchant_profiles {
    text id PK
    text slug UK
    jsonb settings
    bigint record_order
  }
  payment_charges {
    text id PK
    text merchant_id
    text buyer_user_id
    text public_token UK
    jsonb data
    bigint record_order
  }
  payment_instruments {
    text id PK
    text merchant_id
    text charge_id FK
    text provider
    text kind
    text status
    text num_ref
    bigint requested_amount_cents
    bigint charged_amount_cents
    integer is_test_amount
    text pey_id
    text pey_tx
    text qr_string
    text payment_url
    text phone_last4
    bigint created_at
    bigint expires_at
    bigint paid_at
    bigint record_order
    text qr_hash UK
    text verify_code
  }
  payment_movements {
    text id PK
    text merchant_id
    text charge_id FK
    jsonb data
    bigint record_order
  }
  payment_orphan_events {
    text id PK
    text provider
    text provider_tx_id UK
    text event_type
    bigint amount_cents
    text concept
    bigint received_at
    jsonb payload
    text resolved_charge_id FK
    bigint record_order
  }
  payment_webhook_events {
    text event_key PK
    text provider
    text event_type
    text provider_tx_id
    text merchant_id
    text charge_id
    text instrument_id
    text outcome
    jsonb payload
    bigint received_at
    bigint record_order
  }
  schema_migrations {
    text version PK
    text checksum
    timestamptz applied_at
  }
  whatsapp_shares {
    text merchant_id PK
    text charge_id PK
    text shared_at
    bigint record_order
  }
  chat_conversations {
    text id PK
    text merchant_id UK
    text buyer_user_id UK
    text buyer_name
    bigint created_at
    bigint last_message_at
    bigint buyer_read_cursor
    bigint merchant_read_cursor
    bigint record_order
  }
  chat_orders {
    text id PK
    text merchant_id
    text conversation_id FK
    text buyer_user_id
    text status
    text description
    bigint amount_cents
    text charge_id UK
    bigint created_at
    bigint decided_at
    text decided_by
    bigint record_order
  }
  chat_messages {
    text id PK
    text conversation_id FK
    text merchant_id
    text sender
    text sender_user_id
    text kind
    text body
    text order_id
    bigint created_at
    bigint record_order
  }
  access_users ||--o{ access_memberships : "FK user_id"
  access_users ||--o{ access_sessions : "FK user_id"
  calendar_resources ||--o{ calendar_appointments : "FK resource_id"
  access_users ||--o{ data_batches : "FK owner_id"
  payment_charges ||--o{ payment_movements : "FK charge_id"
  payment_charges ||--o{ payment_instruments : "FK charge_id"
  payment_charges |o--o{ payment_orphan_events : "FK resolved_charge_id"
  chat_conversations ||--o{ chat_orders : "FK conversation_id"
  chat_conversations ||--o{ chat_messages : "FK conversation_id"
```
<!-- physical-schema:end -->

## Mantenimiento

1. Los cambios de esquema se realizan mediante una nueva migración versionada; no modificar una migración ya aplicada ni usar esta instantánea como reemplazo del historial.
2. Actualizar las specs y contratos afectados cuando cambie comportamiento o ownership. Este documento describe el estado; no autoriza cambios de arquitectura o de permisos.
3. Tras aplicar una migración, volver a consultar solo metadatos y actualizar `schema.sql`, `schema.mmd`, este bloque Mermaid y `diagram.svg`. No exportar registros para regenerar documentación estructural.
4. Verificar tipos, nulabilidad, valores predeterminados, restricciones e índices. Al añadir una FK real, actualizar la tabla de relaciones y los diagramas; mantener separadas las referencias de la API.
5. Cambios en datos (usuarios, membresías, solicitudes) no exigen actualizar este diseño si la estructura permanece igual.

Referencias: [arquitectura](../ARCHITECTURE.md), [reglas VSA](../../AGENTS.md), [operación de Supabase](../SUPABASE_DEPLOYMENT.md) y [README del proyecto](../../README.md).
