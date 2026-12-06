export function fail(status, message) { throw Object.assign(new Error(message), { status }); }
export function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify(value));
}
export async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Se requiere contenido JSON.');
  const chunks = []; let bytes = 0;
  for await (const chunk of req) { bytes += chunk.length; if (bytes > 32768) fail(413, 'Solicitud demasiado grande.'); chunks.push(chunk); }
  const text = Buffer.concat(chunks).toString('utf8');
  try { const value = JSON.parse(text); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { fail(400, 'Contenido inválido.'); }
}
export function rawBody(req, limit = 1_048_576) {
  const chunks = [];
  let bytes = 0;
  return (async () => {
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > limit) fail(413, 'Solicitud demasiado grande.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  })();
}
export function limiter(limit = 60, interval = 60000) {
  const buckets = new Map();
  return (key) => {
    const now = Date.now();
    if (buckets.size > 1000) for (const [id, value] of buckets) if (value.until <= now) buckets.delete(id);
    const previous = buckets.get(key); const current = previous && previous.until > now ? previous : { count: 0, until: now + interval };
    current.count++; buckets.set(key, current); if (current.count > limit) fail(429, 'Demasiados intentos. Intenta de nuevo más tarde.');
  };
}
