# Guardián · Verificación de QR CoDi y titular vinculado

Estado: **propuesta**, sin implementar. Cuando se implemente, las reglas de esta propuesta pasan a [fraud-shield/SPEC.md](../src/features/fraud-shield/SPEC.md), [payments/SPEC.md](../src/features/payments/SPEC.md) y [merchant/SPEC.md](../src/features/merchant/SPEC.md), cada una con la parte que le corresponde. Este documento deja de ser la fuente de verdad en ese momento. Antecedentes: [motor de pagos PEY](database/paysafe_motorpago.md).

## 1. Problema

Un cliente que paga con CoDi no sabe si el QR que escanea es del comercio. Hay dos fraudes frecuentes:

1. **QR cambiado:** en el mostrador se pega un QR falso sobre el auténtico, o se envía uno falso por mensaje. El dinero cae en la cuenta del estafador.
2. **Nombre desconocido:** al escanear, la app del banco muestra como beneficiario el **nombre de una persona** (el titular de la cuenta), no el nombre del negocio. Comprobado con el pago de prueba de 1 centavo: el banco mostró el nombre de la persona titular. El cliente no puede relacionar "ALDO MONTES…" con "Tacos El Güero", y un estafador aprovecha esa duda.

## 2. Objetivo

Que el cliente pueda comprobar, **antes de confirmar el pago en su banco**, tres cosas:

- El QR **fue emitido por PaySafe** para **ese comercio** y **ese cobro**: referencia, monto y vigencia.
- El cobro **sigue abierto**: no está pagado, vencido, reemplazado ni cancelado.
- El **nombre que verá en su banco** corresponde al titular que el comercio confirmó.

### Fuera de alcance

- Leer el contenido del QR CoDi. El bloque `ENC` está cifrado y solo los bancos participantes pueden leerlo.
- Confirmar con un banco o con Banxico quién es el titular de una cuenta.
- Hacer que el banco muestre el nombre comercial en lugar del nombre del titular. Eso depende del tipo de cuenta (persona moral o cuenta de negocio), del banco y de PEY.
- Consultar listas externas de reputación o fraude.
- Garantizar la ausencia de fraude. Guardián reduce riesgo y deja evidencia; la interfaz debe decirlo así.

## 3. Hechos del sistema actual que se aprovechan

- `payment_instruments.qr_string` guarda el contenido **exacto** de cada QR CoDi que PEY emitió para un cobro (tipo `qr`), con `merchant_id`, `charge_id`, `status` y `expires_at`.
- Los QR de PaySafe **vencen** (máximo 1 hora) y llevan **monto exacto**. Un QR fijo, impreso o sin monto no proviene de un cobro de PaySafe.
- `merchant_profiles.settings` ya guarda los datos declarados de la cuenta receptora (`bank`, `clabe`, `accountHolder`). Según merchant/SPEC.md, guardarlos **no confirma** titularidad.
- Un pago confirmado por PEY (webhook firmado o conciliación) deja un movimiento con `providerReference` igual al ID de transacción de PEY. Eso sirve de evidencia de que la cuenta recibe dinero real.
- Dependencias VSA vigentes: `payments → fraud-shield`. `fraud-shield` no importa a otros módulos. La composición (`app`) coordina los servicios públicos.

## 4. Capacidades

### 4.1 Huella del QR emitido (payments)

- Al emitir un instrumento `qr`, se calcula `qr_hash = SHA-256(qr_string)` y se guarda junto al instrumento, con un índice único.
- Se genera un **código corto aleatorio** por instrumento con el generador criptográfico del servidor: **6 caracteres** en Base32 de Crockford (30 bits), sin I, L, O ni U. Al escribirlo se acepta O como 0 e I/L como 1. Se guarda junto al instrumento y se muestra como `CB-10063 · 4F7KQ2`.
- No se deriva de ningún secreto, así que no hay configuración que pueda faltar. Adivinarlo exige fuerza bruta, que limitan las reglas 3 y 4. Un mismo código puede repetirse entre comercios; si referencia + código no identifican un único QR, la respuesta es `UNKNOWN`.
- payments publica una consulta mínima por `qr_hash` o por `(reference, code)` que devuelve solo: `merchantId`, referencia, monto en centavos, estado del instrumento, estado del cobro, vigencia y si es monto de prueba. No devuelve la nota, el cliente, el teléfono, los IDs de PEY ni otros cobros.

### 4.2 Titular confirmado (fraud-shield, con datos de merchant)

El nombre que muestra el banco se vincula al comercio mediante una **confirmación del dueño respaldada por un pago real**.

1. En **Configuración › Cuenta receptora**, el dueño ve "Confirmar titular".
2. Requisito: el comercio debe tener **al menos un pago PEY confirmado** (webhook o conciliación) en los últimos 30 días. Puede ser el cobro de prueba de 1 centavo.
3. El dueño escribe **el nombre exactamente como lo mostró su banco** al pagar, y los **últimos 4 dígitos** de la CLABE.
4. Guardián guarda la confirmación con:
   - nombre normalizado: mayúsculas, sin acentos, espacios simples;
   - últimos 4 dígitos;
   - el ID de la transacción PEY usada como evidencia;
   - quién confirmó y cuándo;
   - una **huella** de `bank`, `clabe` y `accountHolder` de la configuración vigente.
5. Si cambian la CLABE, el banco o el titular en Configuración, la huella deja de coincidir y la confirmación pasa a **"requiere reconfirmar"**. Mientras tanto, se deja de mostrar el titular como confirmado.
6. Solo owner y admin pueden confirmar o retirar la confirmación. Cada acción queda en `guardian_audit`.

La confirmación **no** acredita la identidad bancaria. Acredita que el dueño, después de un pago real, declaró qué nombre muestra el banco. La interfaz lo dice: "Titular confirmado por el comercio el 8 dic 2026".

### 4.3 Verificar QR (público)

Una página pública de Guardián, **Verificar QR**, accesible desde la página de pago, el verificador de enlaces y la tarjeta del cobro. Acepta tres entradas:

| Entrada | Cómo | Qué prueba |
|---|---|---|
| Escaneo | Cámara del navegador | Que el cliente tiene el QR exacto |
| Pegar | Texto del QR | Lo mismo que el escaneo |
| Código | Referencia + código corto | Que el código impreso junto al QR es auténtico |

El servidor responde una de estas decisiones (`QrVerification.decision`):

| Decisión | Condición | Mensaje al cliente |
|---|---|---|
| `AUTHENTIC` | Instrumento `pending`, vigente, cobro abierto | ✓ QR auténtico de **{comercio}** · {referencia} · {monto} · vigente hasta {hora} |
| `ALREADY_PAID` | Instrumento `paid` o saldo cubierto | Este cobro ya está pagado. No vuelvas a pagar. |
| `NOT_ACTIVE` | Instrumento `superseded`/`expired`, o cobro vencido o cancelado | Este QR ya no es válido. Pide al comercio uno nuevo. |
| `UNKNOWN` | Huella o código no encontrados | ✗ Este QR no fue emitido por PaySafe. No pagues. |
| `NOT_CODI` | El contenido no tiene formato CoDi (`TYP` 20) | Esto no es un QR de cobro CoDi. |

Junto a `AUTHENTIC`, se muestra el bloque de titular:

- **Titular confirmado:** "Al pagar, tu banco mostrará como beneficiario: **ALDO MONTES DE OCA C…** (cuenta ···5713). Si ves otro nombre, no confirmes el pago."
- **Sin titular confirmado o requiere reconfirmar:** "Este comercio aún no confirma qué nombre muestra su banco. Verifica el nombre con el comercio antes de pagar." La decisión sigue siendo `AUTHENTIC`, pero con severidad de aviso.

**Privacidad del nombre del titular:**

- Con **escaneo o pegado** del QR exacto, que prueba que el cliente tiene el QR, se muestra el nombre completo confirmado. El banco lo mostrará de todos modos al escanear.
- Con **referencia + código**, el nombre se muestra **parcialmente**, por ejemplo "ALDO M… ···5713". Así se evita que alguien obtenga titulares probando combinaciones.
- Nunca se muestran la CLABE completa, el banco, la nota del cobro ni el nombre del cliente.

### 4.3.1 Varios comercios

- Guardián identifica el comercio **por el QR**, no por el nombre del titular: huella → instrumento → cobro → `merchant_id`. Cada QR pertenece a un solo cobro y cada cobro a un solo comercio, así que una persona con varios comercios nunca los confunde.
- El nombre del titular es **información para el cliente** (qué verá en su banco), no un identificador. Las fases 1 y 2 funcionan sin él.
- La confirmación del titular se guarda **por comercio** (`guardian_holder_attestations.merchant_id`). Dos comercios de la misma persona con la misma cuenta muestran el mismo titular, pero cada verificación dice a qué comercio pertenece el QR. Con cuentas distintas, cada comercio confirma la suya.
- La evidencia exigida para confirmar es un pago PEY confirmado **del mismo comercio** (regla 5).

### 4.4 Indicadores en la interfaz existente

- **Tarjeta del cobro (comercio):** debajo del QR CoDi, el código `CB-10063 · 4F7KQ2` y el estado del titular. Por ejemplo: "Titular confirmado", o "Confirma tu titular" con enlace a Configuración.
- **Página de pago `/pay/:token`:** el bloque de titular de 4.3, junto al QR CoDi, y un enlace a "Verificar este QR".
- **Panel Guardián (comercio):** contador de verificaciones de sus QR, por decisión. Los intentos `UNKNOWN` no se atribuyen a ningún comercio.
- **Guardián personal (comprador):** las verificaciones que hizo con sesión iniciada quedan en su historial, igual que las comprobaciones de enlaces.

## 5. Ownership y contratos

| Módulo | Posee | Publica |
|---|---|---|
| payments | `qr_hash` y el código corto en `payment_instruments`; la consulta por huella o código | `lookupQrInstrument(...)`: proyección mínima de 4.1 |
| fraud-shield | Confirmación de titular, decisiones de verificación, auditoría y límites de intentos | `verifyQr(...)`, `holderStatus(merchantId)`, `attestHolder(...)` |
| merchant | Datos declarados de cuenta receptora (sin cambios) | Huella de `bank`/`clabe`/`accountHolder` para invalidar confirmaciones |
| app (composición) | Rutas HTTP y unión de proyecciones | — |

No se agregan dependencias entre módulos. fraud-shield recibe las proyecciones de payments y merchant desde la composición, como ya ocurre con las proyecciones públicas de cobros.

### Datos nuevos (migración aditiva; no edita migraciones aplicadas)

```sql
ALTER TABLE payment_instruments ADD COLUMN qr_hash TEXT;
ALTER TABLE payment_instruments ADD COLUMN verify_code TEXT;
CREATE UNIQUE INDEX instruments_by_qr_hash ON payment_instruments(qr_hash) WHERE qr_hash IS NOT NULL;
CREATE INDEX instruments_by_verify_code ON payment_instruments(verify_code) WHERE verify_code IS NOT NULL;

CREATE TABLE guardian_holder_attestations (
  merchant_id TEXT PRIMARY KEY,
  holder_name TEXT NOT NULL,            -- normalizado
  account_last4 TEXT NOT NULL CHECK (account_last4 ~ '^[0-9]{4}$'),
  settings_fingerprint TEXT NOT NULL,   -- hash de bank/clabe/accountHolder vigentes
  evidence_tx_id TEXT NOT NULL,         -- transacción PEY confirmada usada como evidencia
  attested_by TEXT NOT NULL,
  attested_at BIGINT NOT NULL,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE TABLE guardian_qr_checks (
  id TEXT PRIMARY KEY,
  merchant_id TEXT,                     -- NULL cuando la decisión es UNKNOWN/NOT_CODI
  instrument_id TEXT,
  method TEXT NOT NULL CHECK (method IN ('scan', 'paste', 'code')),
  decision TEXT NOT NULL,
  buyer_user_id TEXT,                   -- solo con sesión iniciada
  checked_at BIGINT NOT NULL,
  record_order BIGINT GENERATED ALWAYS AS IDENTITY
);
```

- Los instrumentos ya emitidos reciben `qr_hash` y `verify_code` mediante un relleno idempotente en la misma migración o en el arranque.
- Las tablas nuevas siguen las convenciones de `docs/database/README.md`: `merchant_id` como referencia lógica, sin `ON DELETE CASCADE`, permisos explícitos para `paysafe_api`, equivalente en SQLite y registro en `moduleTransfer`.
- `guardian_qr_checks` no guarda IP ni el contenido del QR, solo el resultado.

### Rutas propuestas

| Método y ruta | Acceso | Uso |
|---|---|---|
| `POST /api/public/guardian/verify-qr` | Público, con límite | `{ qr }` o `{ reference, code }` → `QrVerification` |
| `GET /api/merchants/:id/guardian/holder` | Miembros | Estado de la confirmación |
| `POST /api/merchants/:id/guardian/holder` | owner/admin | `{ holderName, accountLast4 }` → confirma con evidencia automática |
| `DELETE /api/merchants/:id/guardian/holder` | owner/admin | Retira la confirmación |

## 6. Reglas

1. Las decisiones solo se basan en **coincidencia exacta** de huella o código. Nunca se aproxima por monto, concepto o similitud de texto, igual que la conciliación de pagos.
2. Un QR de **monto de prueba** (`is_test_amount`) se verifica normalmente, pero el mensaje añade "Cobro de prueba ({monto cobrado})".
3. **Límites de intentos:** 30 verificaciones por minuto por IP, y 5 intentos fallidos de código por referencia cada 15 minutos. Al exceder: `429`, sin revelar si la referencia existe.
4. Un código fallido y una referencia inexistente producen **la misma respuesta** `UNKNOWN`, para no revelar qué referencias existen.
5. La confirmación de titular exige evidencia de un pago PEY confirmado del mismo comercio en los últimos 30 días. Sin evidencia: `409` con el mensaje "Recibe primero un pago con PEY (puede ser el de prueba) para confirmar el titular".
6. La confirmación caduca si cambia la huella de la cuenta receptora. **No** caduca por tiempo.
7. Los nombres se comparan y muestran **normalizados**. Hasta 120 caracteres, sin URL y sin caracteres de control.
8. Toda confirmación, retiro e invalidación queda en `guardian_audit`, que es solo de anexado. Las verificaciones van a `guardian_qr_checks`, no a la auditoría.
9. La verificación **no modifica** cobros, instrumentos ni movimientos.
10. Fallar al verificar (base caída, secreto ausente) **nunca** se presenta como `AUTHENTIC`. Se muestra "No se pudo verificar ahora; no pagues hasta confirmarlo con el comercio".

## 7. Contratos públicos (fraud-shield/contracts)

```ts
export type QrDecision = 'AUTHENTIC' | 'ALREADY_PAID' | 'NOT_ACTIVE' | 'UNKNOWN' | 'NOT_CODI';
export interface HolderStatus {
  state: 'confirmed' | 'unconfirmed' | 'needs_reconfirmation';
  displayName?: string;      // completo o parcial según el método de verificación
  accountLast4?: string;
  confirmedAt?: string;
}
export interface QrVerification {
  decision: QrDecision;
  severity: 'ok' | 'warning' | 'danger';
  title: string;
  reasons: string[];
  merchantName?: string;
  reference?: string;
  amountCents?: number;
  expiresAt?: string;
  isTestAmount?: boolean;
  holder?: HolderStatus;
}
```

## 8. Aceptación

- **Auténtico:** un QR emitido y vigente devuelve `AUTHENTIC` con comercio, referencia, monto, vigencia y titular confirmado. Funciona por escaneo, por pegado y por código.
- **Falso:** cualquier contenido no emitido por PaySafe devuelve `UNKNOWN`. Un texto sin formato CoDi devuelve `NOT_CODI`.
- **Estados:** un QR reemplazado, vencido, de un cobro cancelado o ya pagado devuelve `NOT_ACTIVE` o `ALREADY_PAID`, nunca `AUTHENTIC`.
- **Aislamiento:** un QR del comercio A nunca muestra datos del comercio B. La respuesta no contiene nota, cliente, teléfono, CLABE completa ni IDs de PEY.
- **Privacidad:** por código, el titular se muestra parcial; por escaneo o pegado, completo.
- **Fuerza bruta:** al sexto código fallido sobre la misma referencia en 15 minutos responde `429`. Referencia inexistente y código incorrecto son indistinguibles.
- **Titular:** sin pago PEY previo, confirmar devuelve `409`. Con pago, queda confirmado. Si cambia la CLABE, pasa a `needs_reconfirmation` y deja de mostrarse como confirmado. Un operador no puede confirmar (`403`).
- **Fallas:** ante un error de base de datos o una coincidencia ambigua, nunca se responde `AUTHENTIC`.
- **Sin efectos:** después de cualquier verificación, cobros, instrumentos y movimientos quedan idénticos.
- **Navegador:** se ve el código junto al QR en la tarjeta, el bloque de titular en `/pay/:token`, la página Verificar QR con cámara, pegado y código, y el diseño en móvil.
- Probar en SQLite y PostgreSQL (PGlite).

## 9. Fases

1. **Huella y código** ✅ implementada: migración `20261208000100_guardian_qr.sql`, relleno de instrumentos existentes, `lookupQr` en payments, código visible en la tarjeta, el panel Cobrar y `/pay/:token`. Reglas vigentes en [payments/SPEC.md](../src/features/payments/SPEC.md).
2. **Verificar QR** ✅ implementada: `POST /api/public/guardian/verify-qr` con límites, página pública `/verificar` (código y pegado, autoverificación con `?ref=&code=`), sello «Protegido por Guardián» junto a cada QR CoDi y pruebas. Los límites viven en memoria del proceso. Reglas vigentes en [fraud-shield/SPEC.md](../src/features/fraud-shield/SPEC.md).
3. **Titular confirmado:** confirmación con evidencia, invalidación por huella, bloque de titular en `/pay/:token` y en la verificación.
4. **Escaneo con cámara e indicadores:** lector de QR en el navegador y contadores en los paneles de Guardián.
5. **Comprobante firmado post-cuántico:** al confirmarse un pago, Guardián emite un comprobante firmado con ML-DSA-65 (NIST FIPS 204), verificable sin conexión con la llave pública. Detalle en §11.

## 11. Comprobante firmado post-cuántico (fase 5, propuesta)

**Objetivo.** Que cualquiera pueda comprobar, sin confiar en el servidor ni estar en línea, que PaySafe confirmó un pago: «Pago de $150.00 a Tacos El Güero, CB-10066, confirmado el 08/12/2026 14:32».

**Qué ya resiste a un ataque cuántico y qué no.**

| Pieza | Primitiva | Estado |
|---|---|---|
| Huella del QR, firma de webhooks | SHA-256, HMAC-SHA256 | Resiste: Grover deja 128 bits de seguridad. |
| Contraseñas | scrypt | Resiste. |
| Código de verificación | Aleatorio de 30 bits | No aplica: los intentos son en línea y limitados (5 por referencia cada 15 min). |
| Navegador ↔ Cloudflare | TLS con X25519 + ML-KEM-768 (híbrido) | Cloudflare lo negocia por defecto con navegadores actuales; el túnel lo hereda. |
| Servidor ↔ Supabase | TLS con curvas elípticas | Vulnerable a «guardar ahora, descifrar después»; depende de Supabase. |
| Firmas de PaySafe | — | No existen todavía: las introduce esta fase directamente con ML-DSA. |

**Comprobante.**

```json
{
  "v": 1,
  "alg": "ML-DSA-65",
  "kid": "gk_2026_12",
  "merchantName": "Tacos El Güero",
  "reference": "CB-10066",
  "amountCents": 15000,
  "paidCents": 15000,
  "confirmedAt": "2026-12-08T20:32:00Z",
  "receiptId": "rcp_…",
  "sig": "base64url(…)"
}
```

- La firma cubre la serialización canónica (claves ordenadas, sin espacios) de todo excepto `sig`. Incluye solo datos que el comprador ya ve; nunca cliente, teléfono, nota, CLABE ni IDs de PEY.
- Se emite una vez, cuando el webhook verificado o la conciliación marcan el cobro como pagado. Es inmutable: un reembolso futuro emitiría otro documento, no editaría este.
- Se entrega como enlace `/comprobante/:receiptId` y como JSON descargable. La firma (~3.3 KB) no cabe en un QR CoDi, pero sí en un enlace o en un PDF.
- `/verificar` acepta un comprobante pegado o subido y valida la firma en el servidor. La llave pública se publica en `/.well-known/paysafe-guardian-keys.json` para verificación independiente.

**Llaves.**

- `GUARDIAN_SIGNING_KEY`: llave privada ML-DSA-65 en el servidor (PKCS#8 en base64), igual que los demás secretos. Nunca se registra ni se expone.
- Rotación por `kid`: la lista pública conserva las llaves anteriores para seguir validando comprobantes antiguos.
- Node 24 con OpenSSL 3.5 genera y verifica ML-DSA de forma nativa (`crypto.generateKeyPairSync('ml-dsa-65')`, `crypto.sign(null, …)`), sin dependencias nuevas.

**Datos.** Tabla `guardian_receipts` (`id`, `merchant_id`, `charge_id`, `kid`, `payload` JSONB, `signature`, `issued_at`, `record_order`): solo de anexado, migración aditiva, permisos para `paysafe_api`.

**Aceptación.** El comprobante se verifica con la llave pública; alterar un solo campo o la firma lo invalida. Una llave rotada sigue validando sus comprobantes. Ningún comprobante contiene datos del cliente. Emitir dos veces el mismo pago no crea dos comprobantes. Sin `GUARDIAN_SIGNING_KEY`, el pago se confirma igual y el comprobante queda pendiente, nunca sin firma.

**Límites honestos.** El comprobante prueba que PaySafe registró el pago, no que el banco lo liquidó; esa confirmación sigue siendo de PEY y del banco. «Post-cuántico» describe la firma del comprobante, no todo el sistema: el tramo con Supabase sigue usando TLS clásico.

## 10. Decisiones abiertas

- **Lector de QR en el navegador:** la API nativa `BarcodeDetector` no está en todos los navegadores; la alternativa es una librería ligera de lectura (por ejemplo `jsQR`). Agregar una dependencia requiere aprobación.
- **Stack:** si el backend se reescribe en Python sobre Lambda, API Gateway y DynamoDB para el bounty, las reglas de esta spec se mantienen y solo cambia el almacenamiento. `qr_hash` y `verify_code` serían llaves de acceso directo en DynamoDB, y los límites de intentos usarían contadores con expiración (TTL).
- **Una conexión PEY por comercio:** hoy `PEY_API_KEY` es una sola para todo el servidor, así que todos los comercios emiten QR con la misma cuenta PEY y el dinero de todos llega a esa cuenta, con el mismo titular. Sirve para una demo con comercios propios, pero no para una plataforma con varios vendedores. Opciones: llave PEY por comercio guardada cifrada en el servidor (la pestaña "Conexión PEY" de Configuración ya existe como pendiente), o subcuentas si PEY las ofrece para plataformas. Hasta resolverlo, la confirmación de titular por comercio y su evidencia "del mismo comercio" evitan mostrar un titular ajeno sin un pago real.
- **Nombre comercial en el banco:** se puede revisar con PEY si ofrece cuentas a nombre del negocio o un "alias" visible en CoDi. Si lo ofrece, el bloque de titular mostraría directamente el nombre comercial.
