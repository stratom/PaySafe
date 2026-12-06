# Propuesta Técnica: Motor de Pagos `pey` (CoDi + Payment Links) para PaySafe

Propuesta de arquitectura e implementación para integrar el motor de pagos real de **pey (`api.pey.mx`)** —tomando como referencia funcional lo comprobado en [`cobrale-mcp`](file:///home/moca/Descargas/paysafe/pey/cobrale-mcp/src/pey/payments.js)— dentro de **PaySafe (`peysec`)**, adaptado a su stack actual (**Node 24**, **SQLite / PostgreSQL**, **multi-comercio**, **centavos**, **Guardián**, **arquitectura VSA** y pruebas **`PEY_TEST_AMOUNT=0.01`**).

---

## 1. Diagnóstico del punto de partida (qué tiene hoy `peysafe` vs `cobrale-mcp`)

Tras revisar [`AGENTS.md`](file:///home/moca/Descargas/paysafe/peysafe/AGENTS.md), [`docs/ARCHITECTURE.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/ARCHITECTURE.md), [`vsa.config.json`](file:///home/moca/Descargas/paysafe/peysafe/vsa.config.json) y [`src/features/payments/`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/SPEC.md):

| Aspecto | `cobrale-mcp` (referencia) | `peysafe` (sistema destino) | Adaptación requerida |
|---|---|---|---|
| **Tenancy** | 1 sola tienda (`data/db.json`) | Multi-comercio (`merchant_id`) + compradores (`buyer_user_id`) | Aislamiento estricto por `merchant_id`, enrutando webhooks únicos por instrumento |
| **Moneda / Precisión** | Pesos decimales (`amount: 149.5`) | Enteros en centavos (`amountCents: 14950`) | Conversión exacta en la frontera del adaptador `pey` (`cents / 100` ↔ `Math.round(amount * 100)`) |
| **Pagos parciales** | 1 cobro = 1 pago total | Múltiples `ReceivedPayment` sumados por `chargeId` (`partial` / `paid`) | Los webhooks registran movimientos individuales en `payment_movements`, sin asumir liquidación automática si es parcial |
| **Persistencia** | Archivo JSON (`db.json`) con debounce | Dual: SQLite local + PostgreSQL/Supabase (`schema paysafe`) vía `openDatabase` | Tablas SQL propias de `payments` + migración versionada + `moduleTransfer` |
| **Seguridad HTTP** | Express + `express.raw` | `node:http` nativo con bloqueo CSRF por `Origin` en todo `POST` | Exentar exclusivamente el endpoint de webhook y validar firma HMAC (`Standard Webhooks`) sobre el `rawBody` |
| **Antifraude** | No tiene | `fraud-shield` (Guardián) bloquea/revisa antes de crear el cobro | Mantener creación transaccional con Guardián; emitir instrumento `pey` después (o como paso explícito) sobre el `amountCents` real |
| **Modo sin API Key** | Simula todo automáticamente (`demo: true`) | `AGENTS.md` prohíbe inventar reemplazos permisivos o evidencia bancaria falsa | Si no hay `PEY_API_KEY`, fallar explícitamente (`503`) al intentar emitir instrumento bancario; simulación solo bajo flag explícito fuera de producción |

---

## 2. Cumplimiento estricto de VSA (`AGENTS.md` y `vsa.config.json`)

De acuerdo con [`vsa.config.json`](file:///home/moca/Descargas/paysafe/peysafe/vsa.config.json) y [`docs/ARCHITECTURE_CHECKS.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/ARCHITECTURE_CHECKS.md):

1. **Dependencias permitidas:** `"payments": ["fraud-shield"]`.
   - `payments` **no** debe importar `merchant`, `identity-access`, `whatsapp`, `orders` ni `app`.
   - El cliente HTTP de `pey` y la verificación de webhooks viven **dentro de `src/features/payments/server/`**, no en `platform/` (porque son reglas e integración de dominio de pagos, no transporte genérico).
   - `ui/` jamás puede importar archivos de `server/` ni módulos nativos de Node (`node:*`).
2. **Composición en `src/app/server/`:**
   - `app/server/index.mjs` sigue siendo el único borde HTTP que recibe `POST /api/webhooks/pey`, verifica tamaño/raw body, llama al puerto público `payments.handlePeyWebhook(...)` y coordina el broadcast en tiempo real si se añade SSE.
   - Si una operación cruza `payments` con `merchant` (por ejemplo obtener contexto del comercio para la vista `/pay/:token`), la orquestación sigue ocurriendo en `app/server/index.mjs` o `app/server/capabilities.mjs`.
3. **Documentación viva y controles:**
   - Todo cambio en `src/features/payments/` exige actualizar [`src/features/payments/SPEC.md`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/SPEC.md).
   - El cambio de arquitectura (exención de `Origin` en webhooks, nuevas tablas y conexión PEY activa) se registra en [`docs/DECISIONS.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/DECISIONS.md) y [`docs/ARCHITECTURE.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/ARCHITECTURE.md).
   - Todo debe pasar `npm run validate` (`npm test && npm run check && npm run build`).

### Estructura de archivos propuesta (VSA proporcional)

No hace falta crear un módulo nuevo ni romper contratos existentes; se organiza como slices coherentes dentro de `src/features/payments/`:

```text
src/features/payments/
  SPEC.md                         # Actualizar con proveedor PEY, instrumentos, inbox y PEY_TEST_AMOUNT
  contracts/
    index.ts                      # Agregar tipos públicos (PaymentInstrumentView, PaymentStatusEvent, etc.)
  server/
    index.mjs                     # Fachada pública del módulo (paymentsService + transfer ampliado)
    pey-client.mjs                # Cliente HTTP puro hacia api.pey.mx (QR, Push, Link, Transactions)
    webhook-signature.mjs         # Verificación Standard Webhooks (HMAC-SHA256 con node:crypto o standardwebhooks)
    instruments.mjs               # Emisión de instrumentos CoDi / Link, numRef atómico y cálculo PEY_TEST_AMOUNT
    reconciliation.mjs            # Lógica pura txToEvent + matching estricto + registro atómico de movimiento
  ui/
    BuyerPages.tsx                # Renderizar QR CoDi real / Link de pago en /pay/:token + polling/SSE
    ChargesPage.tsx               # Botones/modal para emitir QR CoDi, Push a celular o Link + estado en vivo
    components.tsx                # Badge de modo prueba (PEY_TEST_AMOUNT) y vista del QR CoDi con qrcode.react

supabase/migrations/
  20261205000100_pey_engine.sql   # Migración aditiva: payment_instruments, payment_webhook_events, payment_orphan_events, secuencia numRef
```

> **Ventaja de dependencias en `peysafe`:** `qrcode.react` (`^4.2.0`) ya está instalado para dibujar el QR CoDi en React desde `qrString`, y `node:crypto` nativo de Node 24 permite verificar la firma de Standard Webhooks sin agregar dependencias obligatorias (o usando `standardwebhooks` si prefieres el paquete oficial).

---

## 3. Diseño de Base de Datos (SQLite local + PostgreSQL/Supabase)

De acuerdo con la instantánea verificada en [`docs/database/README.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/README.md) y [`schema.sql`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/schema.sql), Supabase cuenta actualmente con **19 tablas** en el esquema `paysafe`, donde `payments` posee `payment_charges` y `payment_movements`.

**Reglas obligatorias para modificar esta base sin romper Supabase:**
- **No alterar** las tablas existentes (`payment_charges`, `payment_movements`) ni editar [`20261202000100_paysafe.sql`](file:///home/moca/Descargas/paysafe/peysafe/supabase/migrations/20261202000100_paysafe.sql), ya que [`migrations.mjs`](file:///home/moca/Descargas/paysafe/peysafe/src/platform/server/migrations.mjs#L16) valida su checksum SHA-256 en `schema_migrations`.
- **Ampliación 100% aditiva:** se agrega una **nueva migración versionada** (`supabase/migrations/20261205000100_pey_engine.sql`) con **3 tablas y 1 secuencia**, pasando el catálogo de 19 a **22 tablas**, conservando IDs `TEXT`, `merchant_id` como referencia lógica (sin FK a `merchant_profiles`), `record_order BIGINT GENERATED ALWAYS AS IDENTITY` y sin `ON DELETE CASCADE`.
- **Compatibilidad con `migrations.mjs` y `paysafe_api`:** la migración inicia con `SET LOCAL search_path TO paysafe, pg_catalog;`, evita usar la palabra literal `paysafe` en nombres de columnas/objetos internos (porque [`migrations.mjs`](file:///home/moca/Descargas/paysafe/peysafe/src/platform/server/migrations.mjs#L18) sustituye `\bpaysafe\b` por `db.schema` en pruebas aisladas `test_...`) y otorga permisos DML al rol `paysafe_api`.
- **Doble motor (SQLite local):** en [`src/features/payments/server/index.mjs`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/server/index.mjs), cuando `db.dialect === 'sqlite'`, se inicializan las mismas tablas con tipos compatibles (`TEXT` en lugar de `JSONB`, sin `GENERATED ALWAYS AS IDENTITY` porque [`database.mjs`](file:///home/moca/Descargas/paysafe/peysafe/src/platform/server/database.mjs#L19) mapea `record_order` a `rowid`) y se actualiza [`moduleTransfer`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/server/index.mjs#L62-L63).

### 3.1. `payment_instruments` (instrumentos emitidos ante `pey`)
Un `Charge` en PaySafe es la obligación financiera (`$150.00 MXN`). Un instrumento es la orden concreta enviada a `pey` (QR, Push o Link). Separarlos permite reintentar un QR expirado, cambiar de canal (de QR a Push) o cobrar un saldo parcial pendiente sin duplicar la solicitud comercial.

```sql
CREATE TABLE IF NOT EXISTS payment_instruments (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  charge_id TEXT NOT NULL REFERENCES payment_charges(id),
  provider TEXT NOT NULL DEFAULT 'pey',
  kind TEXT NOT NULL CHECK (kind IN ('qr', 'push', 'link')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'superseded', 'expired', 'failed')),
  num_ref TEXT NOT NULL,
  requested_amount_cents BIGINT NOT NULL CHECK (requested_amount_cents > 0),
  charged_amount_cents BIGINT NOT NULL CHECK (charged_amount_cents > 0),
  is_test_amount BOOLEAN NOT NULL DEFAULT FALSE,
  pey_id TEXT,
  pey_tx TEXT,
  qr_string TEXT,
  payment_url TEXT,
  phone_last4 TEXT,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  paid_at BIGINT,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE INDEX IF NOT EXISTS instruments_by_charge
  ON payment_instruments(merchant_id, charge_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_pey_id
  ON payment_instruments(provider, pey_id) WHERE pey_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS instruments_by_pey_tx
  ON payment_instruments(provider, pey_tx) WHERE pey_tx IS NOT NULL;
```

**Por qué esto resuelve el mayor reto de `pey`:**
- `pey` permite **un solo webhook por API Key**, y los webhooks `codi.qr.payment_received` suelen llegar **sin `metadata`**, trayendo únicamente `codiQrId`.
- Al tener índice único global `(provider, pey_id)`, cuando llega el webhook de un QR el motor identifica de forma inequívoca el `merchant_id` y el `charge_id` dueños de ese QR, sin cruzar datos entre comercios.

### 3.2. `payment_webhook_events` (Inbox durable + idempotencia)
Reemplaza al array en memoria `seenWebhooks` (de máx. 500 elementos en `cobrale-mcp`) por persistencia durable y atómica:

```sql
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_key TEXT PRIMARY KEY,          -- header 'webhook-id' o 'tx_<provider_tx_id>' en conciliación
  provider TEXT NOT NULL DEFAULT 'pey',
  event_type TEXT NOT NULL,
  provider_tx_id TEXT,
  merchant_id TEXT,
  charge_id TEXT,
  instrument_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('paid', 'ignored', 'duplicate', 'already_paid', 'orphan', 'rejected')),
  payload JSONB NOT NULL,              -- cuerpo sanitizado (nunca guardar headers de firma ni secretos)
  received_at BIGINT NOT NULL,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE UNIQUE INDEX IF NOT EXISTS webhook_events_by_provider_tx
  ON payment_webhook_events(provider, provider_tx_id)
  WHERE provider_tx_id IS NOT NULL AND outcome = 'paid';
```

**Doble barrera de idempotencia:**
1. Si llega el mismo `webhook-id`, el `INSERT INTO payment_webhook_events ... ON CONFLICT(event_key) DO NOTHING` lo frena atómicamente antes de tocar dinero.
2. Si llega el mismo pago con otro `webhook-id` o ya entró primero por conciliación (`GET /transaction/api-key`), el índice único parcial sobre `(provider, provider_tx_id)` impide registrar dos movimientos por la misma transacción bancaria.

### 3.3. `payment_orphan_events` (pagos recibidos no asignados)
```sql
CREATE TABLE IF NOT EXISTS payment_orphan_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'pey',
  provider_tx_id TEXT UNIQUE,
  event_type TEXT NOT NULL,
  amount_cents BIGINT NOT NULL,
  concept TEXT,
  received_at BIGINT NOT NULL,
  payload JSONB NOT NULL,
  resolved_charge_id TEXT REFERENCES payment_charges(id),
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);
```
Ningún dinero recibido de `pey` se descarta silenciosamente si no casó con un instrumento conocido.

### 3.4. Secuencia atómica para `num_ref` (1–7 dígitos) y permisos en migración
CoDi/Banxico exige `numRef` numérico de 1 a 7 dígitos (`1000`–`9999999`). En lugar de un contador en JSON:
- **PostgreSQL (`20261205000100_pey_engine.sql`):**
  ```sql
  SET LOCAL search_path TO paysafe, pg_catalog;

  -- ... CREATE TABLE payment_instruments, payment_webhook_events, payment_orphan_events ...

  CREATE SEQUENCE IF NOT EXISTS payment_numref_seq
    MINVALUE 1000 MAXVALUE 9999999 CYCLE;

  GRANT SELECT, INSERT, UPDATE, DELETE ON
    payment_instruments, payment_webhook_events, payment_orphan_events
    TO paysafe_api;
  GRANT USAGE, SELECT ON SEQUENCE payment_numref_seq TO paysafe_api;
  ```
- **SQLite (`payments/server/index.mjs`):** tabla auxiliar `payment_counters(name TEXT PRIMARY KEY, val INTEGER NOT NULL)` incrementada dentro de la transacción (`UPDATE ... RETURNING`).

### 3.5. Despliegue en Supabase y actualización de `docs/database/`
Siguiendo [`SUPABASE_DEPLOYMENT.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/SUPABASE_DEPLOYMENT.md) y la sección *Mantenimiento* de [`docs/database/README.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/README.md#L222-L228):
1. **No usar `supabase db push` ni editar tablas manualmente** en el SQL Editor.
2. Registrar las tablas nuevas en `moduleTransfer` (`["payment_charges", "payment_movements", "payment_instruments", "payment_webhook_events", "payment_orphan_events"]`) para conservar idempotencia histórica y trazabilidad en `data:import` / `data:sql`.
3. Validar con `npm run test:postgres` (PGlite) y aplicar en Supabase con `npm run db:migrate` (usando `MIGRATION_DATABASE_URL`, nunca en el contenedor de ejecución).
4. Una vez aplicada la migración, consultar solo metadatos en Supabase y actualizar [`schema.sql`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/schema.sql), [`schema.mmd`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/schema.mmd), el diagrama Mermaid en [`README.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/README.md) (22 tablas y sus nuevas FKs) y [`diagram.svg`](file:///home/moca/Descargas/paysafe/peysafe/docs/database/diagram.svg).

---

## 4. Adaptación de `PEY_TEST_AMOUNT=0.01` en PaySafe (el punto más crítico)

En `cobrale-mcp`, un cobro de prueba es simple porque `1 cobro = 1 pago total` y los montos son informales. En **PaySafe**, hay reglas estrictas:
- `amountCents` es entero exacto.
- Un cobro admite **pagos parciales** (`balanceCents = amountCents - paidAmount`).
- **Guardián (`fraud-shield`)** evalúa el riesgo usando `input.amountCents`.
- La spec prohíbe presentar una operación ficticia o parcial como liquidación bancaria fraudulenta.

### El problema si se adapta mal
1. Si cobras `$150.00` (`15000` centavos) y `pey` solo cobra `0.01` (`1` centavo), ¿cuánto acreditas en `payment_movements`? Si acreditas `1` centavo, el cobro queda atorado en `partial` con saldo de `$149.99`.
2. Si hay 2 cobros pendientes en el sistema al mismo tiempo con `PEY_TEST_AMOUNT=0.01`, ambos enviaron `0.01` a `pey`. Cualquier heurística por monto ("único cobro pendiente de $0.01") provocaría **cruce de pagos entre clientes o comercios**.

### Cómo debe implementarse profesionalmente en PaySafe

1. **Separar el monto del negocio del monto cobrado al proveedor:**
   - Al crear el `Charge` (p. ej. `$150.00` = `15000` centavos), Guardián siempre evalúa `15000` centavos.
   - Al emitir el `payment_instrument` hacia `pey`:
     - `requested_amount_cents` = saldo que el usuario quiere cubrir en este intento (p. ej. `15000` o un abono parcial válido `<= balanceCents`).
     - Si `PEY_TEST_AMOUNT` está configurado (ej. `"0.01"` → `1` centavo):
       - `charged_amount_cents = testAmountCents` (`1`)
       - `is_test_amount = true`
     - A `api.pey.mx` se envía `charged_amount_cents / 100` (`0.01`), e incluimos en `metadata` `{ chargeId, instrumentId, merchantId, testMode: true }`.

2. **Política explícita de acreditación (`PEY_TEST_CREDIT_MODE`):**
   - `PEY_TEST_CREDIT_MODE=requested` *(recomendado para probar flujos completos de liquidación)*:
     Cuando `pey` confirma que pagaron el `charged_amount_cents` (`1` centavo), el sistema verifica `Math.round(evt.amount * 100) === instrument.charged_amount_cents` y registra el `ReceivedPayment` en `payment_movements` por `instrument.requested_amount_cents` (`15000`), pero **marcando el movimiento con**:
     ```json
     {
       "isTestPayment": true,
       "providerChargedCents": 1,
       "requestedAmountCents": 15000
     }
     ```
     Así el cobro sí pasa a `paid` en pruebas E2E, mientras que los reportes, recibos y la UI muestran explícitamente la etiqueta **`"Prueba PEY ($0.01)"`** (cumpliendo la transparencia exigida en [`AGENTS.md`](file:///home/moca/Descargas/paysafe/peysafe/AGENTS.md) y [`SPEC.md`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/SPEC.md)).
   - `PEY_TEST_CREDIT_MODE=actual`: acredita únicamente `1` centavo real (`charged_amount_cents`), útil si quieres probar específicamente el estado `partial`.

3. **Prohibición total de matching por monto único:**
   - A diferencia de `cobrale-mcp` (que tenía `uniquePendingByAmount` como último recurso), en PaySafe **se elimina por completo el matching solo por monto**.
   - Con multi-comercio y `PEY_TEST_AMOUNT=0.01`, un evento **solo** puede asociarse mediante:
     1. `metadata.instrumentId` / `metadata.externalMetadata.instrumentId`
     2. `metadata.chargeId` / `metadata.externalMetadata.chargeId` / `clientReferenceId`
     3. `paymentLinkId` === `instrument.pey_id`
     4. `codiQrId` === `instrument.pey_id`
     5. `payableId` === `instrument.pey_id` o `instrument.pey_tx`
     6. `transactionId` === `instrument.pey_tx`
     7. Solo si el evento NO trae `chargeId`/`instrumentId` propio: `num_ref` coincidente + `charged_amount_cents` coincidente + ventana temporal `paidAt >= instrument.created_at - 120_000`.

4. **Candado de seguridad para producción:**
   - Si `NODE_ENV === 'production'` y `PEY_TEST_AMOUNT` está definido sin un opt-in explícito (`PEY_ALLOW_TEST_AMOUNT=1`), `app/server/index.mjs` **aborta el arranque** (`throw new Error(...)`). Así se evita lanzar a producción real cobrando a `$0.01` por accidente.

---

## 5. Flujo completo adaptado a PaySafe

### 5.1. Creación de solicitud vs Emisión de instrumento `pey`

En PaySafe conviene mantener el flujo en dos pasos limpios (que pueden encadenarse en la UI):
1. **Crear solicitud (`Charge`)**: sigue exactamente el flujo actual (`POST /api/merchants/:merchantId/charges` o `POST /api/public/business/:slug`), pasando por **Guardián (`fraud-shield`)** dentro de una transacción con `db.lock('merchant:' + merchantId)`.
2. **Emitir instrumento de pago (`Instrument`)**:
   - Nuevo endpoint privado: `POST /api/merchants/:merchantId/charges/:chargeId/instruments` con `{ kind: 'qr' | 'push' | 'link', phone?, amountCents? }`.
   - Nuevo endpoint público (para que el cliente en `/pay/:token` pueda generar su propio QR CoDi vigente al abrir la liga): `POST /api/public/charges/:token/instruments` con `{ kind: 'qr' | 'link' }` (nunca expone datos de otros cobros ni del comercio; reutiliza el instrumento `pending` vigente si ya existe uno del mismo tipo y monto para no spammear `pey`).
   - **Mapeo natural con los canales de PaySafe:**
     - `counter` (Mostrador) → emite **CoDi QR** (`POST /codi/qr`) o **CoDi Push** (`POST /codi/pn` si hay celular).
     - `whatsapp` → emite **Link de pago** (`POST /payment-link/create`) con `successUrl = ${origin}/pay/${publicToken}?paid=1` y `backUrl = ${origin}/pay/${publicToken}` (si `origin` es HTTPS), o **CoDi Push** si hay teléfono. Si `origin` es HTTP local, el QR/link de `/pay/:token` sigue sirviendo como respaldo web.
     - `business-qr` → cuando el cliente envía su solicitud desde `/business/:slug` y aterriza en `/pay/:token`, ve inmediatamente el **QR CoDi** (`qrString` dibujado con `qrcode.react`) para pagarlo al instante.

### 5.2. Recepción de Webhooks en `src/app/server/index.mjs`

En [`src/app/server/index.mjs`](file:///home/moca/Descargas/paysafe/peysafe/src/app/server/index.mjs#L33-L38), hoy **todas** las peticiones `POST` pasan por:
```js
if (write) {
  if (req.headers.origin !== origin || req.headers['sec-fetch-site'] === 'cross-site')
    fail(403, 'Origen no permitido.');
  writeLimit(clientAddress(req));
}
```
Eso bloquearía a `pey` con `403`. La adaptación correcta es:

1. **Antes del guard de `Origin` y de `identity.requireUser`**, interceptar `path === '/api/webhooks/pey' && method === 'POST'`.
2. Leer el **`rawBody`** como `Buffer`/`utf8` (límite `1 MiB`, `Content-Type` JSON tolerante, **sin** re-serializar con `JSON.stringify` porque rompería la firma).
3. Aplicar rate limit específico de webhook por IP si es necesario (alto, p. ej. 600/min).
4. Llamar a `payments.handlePeyWebhook(rawBody, req.headers)`:
   - Verifica `PEY_WEBHOOK_SECRET` usando **Standard Webhooks**:
     - Headers requeridos: `webhook-id`, `webhook-timestamp`, `webhook-signature`.
     - Verifica tolerancia de tiempo (`±300 s` respecto a `Date.now()`).
     - Calcula HMAC-SHA256 sobre `${id}.${timestamp}.${rawBody}` usando el secreto Base64 (quitando prefijo `whsec_`), y compara con `crypto.timingSafeEqual`.
     - Si falla → responde `401 { error: 'Firma inválida.' }`.
   - Dentro de `transaction(db, ...)`:
     - Adquiere `db.lock('pey:tx:' + (providerTxId || webhookId))` para serializar concurrencia entre webhook y conciliación.
     - Inserta en `payment_webhook_events`; si ya existía `event_key`, responde `200 { ok: true, result: 'duplicate' }`.
     - Procesa según `evt.type` (`codi.qr.payment_received`, `codi.pn.payment_received`, `payment_link.status_updated`).
     - Verifica que el `Charge` no esté `cancelled` (si el instrumento fue pagado tarde después de cancelar/vencer, decide la política explícita: o se registra como `orphan`/tardío para revisión, o se acredita si el instrumento seguía vigente ante Banxico — recomendando respetar la regla de [`SPEC.md`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/SPEC.md): *no registrar pagos sobre cobros `cancelled` sin dejarlo como evento huérfano/tardío auditable*).
     - Inserta `ReceivedPayment` en `payment_movements` con `providerReference = providerTxId`, marca el `payment_instrument` como `paid`, actualiza `payment_webhook_events.outcome = 'paid'` y responde `200 { ok: true, result: 'paid' }`.

### 5.3. Actualización en tiempo real en UI y `/pay/:token`

- **Opción recomendada (simple, compatible con SQLite y múltiples réplicas en Postgres):**
  - Polling ligero cada `3 s` en `ChargesPage` (cuando hay un instrumento `pending` abierto) y en `PublicChargePage` (`/pay/:token` mientras `status === 'pending' || status === 'partial'`).
  - Opcionalmente, en despliegue de 1 réplica, añadir un endpoint SSE `GET /api/public/charges/:token/events` alimentado por un `EventEmitter` interno tras el `COMMIT` de la transacción (nunca antes del commit, según [`docs/VSA.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/VSA.md#L131)).

### 5.4. Conciliación de respaldo (`GET /transaction/api-key`)

- Extraer `txToEvent(tx)` y el algoritmo paginado de `cobrale-mcp` a `src/features/payments/server/reconciliation.mjs`.
- **Diferencia clave en Postgres multi-réplica:** antes de conciliar en el `setInterval` (cada `12–15 s` solo si hay `payment_instruments` en estado `'pending'` recientes), tomar un advisory lock no bloqueante en Postgres (`SELECT pg_try_advisory_lock(hashtextextended('pey:reconcile', 0))`), ejecutar hasta 3 páginas de `GET /transaction/api-key`, y liberar el lock en `finally`. Así, aunque haya 3 contenedores detrás de Caddy, solo uno consulta a `pey`.
- También exponer un botón/acción manual para dueño/admin/operador: `POST /api/merchants/:merchantId/charges/:id/reconcile`.

---

## 6. Variables de entorno nuevas en `peysafe`

Para añadir en [`.env.example`](file:///home/moca/Descargas/paysafe/peysafe/.env.example) (todas **solo servidor**, nunca expuestas a Vite/navegador con prefijo `VITE_`):

```env
# --- Pasarela PEY (CoDi / Payment Links) ---
PEY_API_KEY=
PEY_WEBHOOK_SECRET=
PEY_BASE_URL=https://api.pey.mx
PEY_BANK_ACCOUNT_ID=
# Prueba con pagos reales de 1 centavo (en producción requiere PEY_ALLOW_TEST_AMOUNT=1)
PEY_TEST_AMOUNT=
PEY_TEST_CREDIT_MODE=requested
PEY_ALLOW_TEST_AMOUNT=0
```

> Nota: `APP_ORIGIN` (ya existente en `peysafe`) cumple el rol de `PUBLIC_URL` de `cobrale-mcp`: en producción ya exige `https://` en [`src/app/server/index.mjs`](file:///home/moca/Descargas/paysafe/peysafe/src/app/server/index.mjs#L164-L165), lo cual coincide con el requisito HTTPS de `pey` para `/payment-link/create` (`successUrl`/`backUrl`) y para registrar `APP_ORIGIN/api/webhooks/pey` en `portal.mipey.mx`.

---

## 7. Checklist de pruebas y validación profesional

Para mantener la calidad de `peysafe` (`npm run validate` + `npm run test:e2e`):

1. **Pruebas unitarias puras (sin red):**
   - `parsePeyAmountToCents` y conversión inversa (`cents / 100`).
   - `concept` sanitizado a `<= 40` caracteres y limpieza de teléfono a `10` dígitos.
   - `verifyStandardWebhook`: firma válida, firma alterada (`401`), timestamp expirado (`401`), `rawBody` con caracteres UTF-8/espacios.
   - `txToEvent` para `API_CODI_QR`, `API_CODI_PN`, `PAYMENT_LINK`.
2. **Pruebas de integración (SQLite y PGlite/Postgres):**
   - Idempotencia: mismo `webhook-id` repetido → `duplicate`, sin segundo movimiento.
   - Doble canal: conciliación liquida el pago (`tx_...`) y después llega webhook (`wh_...`) con mismo `transactionId` → `already_paid`, sin doble movimiento.
   - Aislamiento multi-comercio con `PEY_TEST_AMOUNT=0.01`: 2 comercios con cobros distintos emitidos en `$0.01` al mismo tiempo; webhook QR sin metadata casa únicamente por `codiQrId` con el comercio correcto; webhook con `chargeId` ajeno cae en `payment_orphan_events` sin acreditar al otro comercio.
   - Concurrencia: dos webhooks simultáneos para la misma transacción bajo `transaction(db)` + `db.lock(...)` generan exactamente 1 movimiento.
   - Política de cancelado: cobro cancelado recibe webhook tardío → no altera `payment_movements`, se registra en `payment_orphan_events` para auditoría.
3. **Pruebas de arquitectura y seguridad:**
   - `POST /api/webhooks/pey` sin firma válida siempre responde `401`, y no requiere `Origin` ni sesión de usuario.
   - Ningún secreto (`PEY_API_KEY`, `PEY_WEBHOOK_SECRET`) aparece en respuestas `/api/public/*`, `/api/merchants/*` ni en el bundle de Vite.
   - `npm run validate` pasa en verde tras actualizar [`src/features/payments/SPEC.md`](file:///home/moca/Descargas/paysafe/peysafe/src/features/payments/SPEC.md), [`docs/ARCHITECTURE.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/ARCHITECTURE.md) y [`docs/DECISIONS.md`](file:///home/moca/Descargas/paysafe/peysafe/docs/DECISIONS.md).
4. **Prueba real controlada (manual en staging con túnel HTTPS):**
   - `PEY_TEST_AMOUNT=0.01` + `PEY_TEST_CREDIT_MODE=requested` → crear cobro de `$50.00` → emitir QR CoDi → pagar `$0.01` desde app bancaria → verificar webhook firmado `200`, movimiento registrado con badge de prueba, y cambio automático a `Pagado` en UI y `/pay/:token`.

---

## 8. Orden recomendado de implementación (fases)

1. **Fase 1 — Esquema, migración y contratos:** crear `supabase/migrations/20261205000100_pey_engine.sql` (sin tocar `20261202000100_paysafe.sql`), actualizar SQLite + `moduleTransfer` en `payments/server/index.mjs`, extender `payments/contracts/index.ts` y validar con `npm run test:postgres`.
2. **Fase 2 — Motor servidor aislado:** implementar `pey-client.mjs`, `webhook-signature.mjs`, `instruments.mjs` y `reconciliation.mjs` con pruebas unitarias e integración contra PGlite/SQLite (mockeando `fetch` hacia `pey`).
3. **Fase 3 — Borde HTTP y conciliación:** exentar `/api/webhooks/pey` en `src/app/server/index.mjs`, exponer `POST /api/merchants/:merchantId/charges/:id/instruments` y `POST /api/public/charges/:token/instruments`, y conectar el worker de conciliación.
4. **Fase 4 — UI, Docs VSA y migración Supabase:** conectar `ChargesPage.tsx`, `BuyerPages.tsx` (`/pay/:token` con `QRCodeSVG` y polling), actualizar `payments/SPEC.md`, `DECISIONS.md`, `ARCHITECTURE.md`, correr `npm run validate` + `npm run test:e2e`, aplicar `npm run db:migrate` en Supabase y actualizar la instantánea en `docs/database/`.
