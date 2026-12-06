export class PeyError extends Error {
  constructor(status, body, message) {
    super(message || body?.message || `PEY respondió HTTP ${status}.`);
    this.status = status;
    this.body = body;
  }
}

const cleanObject = (object) =>
  Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''));

export function sanitizeConcept(value) {
  const cleaned = String(value || 'Pago').replace(/[^\p{L}\p{N} .,#\-]/gu, '').trim().slice(0, 40);
  return cleaned || 'Pago';
}

export function normalizePhone10(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? digits : null;
}

export function centsToPesos(cents) {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('Importe en centavos inválido.');
  return Number((cents / 100).toFixed(2));
}

export function pesosToCents(amount) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const cents = Math.round((numeric + Number.EPSILON) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function createPeyClient({
  baseUrl = process.env.PEY_BASE_URL || 'https://api.pey.mx',
  apiKey = process.env.PEY_API_KEY || '',
  bankAccountId = process.env.PEY_BANK_ACCOUNT_ID || '',
  fetchImpl = globalThis.fetch,
  timeoutMs = 20_000,
} = {}) {
  const base = String(baseUrl || 'https://api.pey.mx').replace(/\/$/, '');
  const key = String(apiKey || '').trim();
  const accountId = String(bankAccountId || '').trim() || undefined;
  const enabled = () => Boolean(key);

  async function call(method, path, payload) {
    if (!enabled()) throw new PeyError(503, { code: 'PEY_NOT_CONFIGURED' }, 'La pasarela PEY no está configurada en el servidor.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await response.text();
      let data = {};
      if (text) {
        try { data = JSON.parse(text); }
        catch { data = { message: text }; }
      }
      if (!response.ok) throw new PeyError(response.status, data);
      return data;
    } catch (error) {
      if (error instanceof PeyError) throw error;
      if (error?.name === 'AbortError') throw new PeyError(504, { code: 'PEY_TIMEOUT' }, 'Tiempo de espera agotado al conectar con PEY.');
      throw new PeyError(502, { code: 'PEY_UNREACHABLE' }, 'No fue posible conectar con PEY.');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    peyEnabled: enabled,
    async createQr({ amountCents, concept, numRef, expirationSeconds = 3600, metadata }) {
      const expiration = expirationSeconds === 0 ? 0 : Math.max(360, Math.floor(expirationSeconds));
      return call('POST', '/codi/qr', cleanObject({
        amount: centsToPesos(amountCents),
        concept: sanitizeConcept(concept),
        numRef: String(numRef),
        expiration,
        bankAccountId: accountId,
        metadata,
      }));
    },
    async createPush({ amountCents, phone, concept, numRef, expirationSeconds = 3600, metadata }) {
      const phoneNumber = normalizePhone10(phone);
      if (!phoneNumber) throw new PeyError(400, { code: 'INVALID_PHONE' }, 'Se requiere un celular de 10 dígitos ligado a CoDi.');
      return call('POST', '/codi/pn', cleanObject({
        amount: centsToPesos(amountCents),
        phoneNumber,
        concept: sanitizeConcept(concept),
        numRef: String(numRef),
        expiration: Math.max(360, Math.floor(expirationSeconds)),
        bankAccountId: accountId,
        metadata,
      }));
    },
    async createPaymentLink({ amountCents, successUrl, backUrl, clientReferenceId, metadata }) {
      if (!String(successUrl || '').startsWith('https://') || !String(backUrl || '').startsWith('https://')) {
        throw new PeyError(400, { code: 'HTTPS_REQUIRED' }, 'Los enlaces de pago de PEY requieren APP_ORIGIN con HTTPS.');
      }
      return call('POST', '/payment-link/create', cleanObject({
        amount: centsToPesos(amountCents),
        successUrl,
        backUrl,
        clientReferenceId,
        metadata,
        hasTip: false,
      }));
    },
    async listTransactions(nextToken) {
      if (!enabled()) return { items: [], nextToken: null };
      const query = nextToken ? `?nextToken=${encodeURIComponent(nextToken)}` : '';
      const data = await call('GET', `/transaction/api-key${query}`);
      const items = Array.isArray(data) ? data : data.items || data.transactions || data.data || [];
      return { items, nextToken: data.nextToken ?? null };
    },
  };
}
