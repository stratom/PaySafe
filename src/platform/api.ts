import { useCallback, useEffect, useState } from 'react';
export class ApiError extends Error { constructor(message: string, public status: number, public details?: Record<string, unknown>) { super(message); } }
export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { method, credentials: 'same-origin', headers: data !== undefined ? { 'Content-Type': 'application/json' } : undefined, body: data !== undefined ? JSON.stringify(data) : undefined, signal }); }
  catch (error) { if ((error as Error).name === 'AbortError') throw error; throw new ApiError('No se pudo conectar con el servicio. Intenta de nuevo.', 0); }
  const value = await response.json().catch(() => null);
  if (!response.ok) { if (response.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('paysafe:unauthorized')); throw new ApiError(value?.error ?? 'No fue posible completar la operación.', response.status, value ?? undefined); }
  return value as T;
}
export function useResource<T>(path: string, initial: T) {
  const [value, setValue] = useState(initial); const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [attempt, setAttempt] = useState(0);
  useEffect(() => { const controller = new AbortController(); setLoading(true); setError(''); api<T>(path, 'GET', undefined, controller.signal).then((result) => { setValue(result); setLoading(false); }).catch((caught: Error) => { if (caught.name !== 'AbortError') { setError(caught.message); setLoading(false); } }); return () => controller.abort(); }, [path, attempt]);
  // refresh: vuelve a consultar sin pasar por "cargando" ni borrar lo que ya se muestra (sondeo en segundo plano).
  const refresh = useCallback(() => { api<T>(path, 'GET').then(setValue).catch(() => {}); }, [path]);
  return { value, setValue, loading, error, reload: () => setAttempt((current) => current + 1), refresh };
}
