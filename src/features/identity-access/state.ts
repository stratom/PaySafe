import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../../platform/api';
import type { AccountSession } from './contracts';
function storedContext() { try { return sessionStorage.getItem('paysafe:merchant') ?? ''; } catch { return ''; } }
function remember(id: string) { try { if (id) sessionStorage.setItem('paysafe:merchant', id); else sessionStorage.removeItem('paysafe:merchant'); } catch { /* Selection remains available for this page. */ } }
function useSessionState() {
  const [session, setSession] = useState<AccountSession | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [merchantId, setMerchantId] = useState(storedContext);
  function choose(id: string) { setMerchantId(id); remember(id); }
  async function refresh(quiet = false) { if (!quiet) setLoading(true); setError(''); try { const next = await api<AccountSession>('/api/auth/session'); setSession(next.user ? next : null); } catch (caught) { setError((caught as Error).message); setSession(null); } finally { if (!quiet) setLoading(false); } }
  function announce() { if (typeof BroadcastChannel !== 'undefined') { const channel = new BroadcastChannel('paysafe:session'); channel.postMessage('changed'); channel.close(); } }
  useEffect(() => { void refresh(); const expired = () => { setSession(null); choose(''); }; window.addEventListener('paysafe:unauthorized', expired); const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('paysafe:session') : null; if (channel) channel.onmessage = () => { choose(''); void refresh(); }; return () => { window.removeEventListener('paysafe:unauthorized', expired); channel?.close(); }; }, []);
  const selected = session?.merchants.find((merchant) => merchant.merchantId === merchantId) ?? null;
  return { session, loading, error, selected, choose, refresh,
    async authenticate(mode: 'login' | 'register', input: { name?: string; email: string; password: string }) { const next = await api<AccountSession>(`/api/auth/${mode}`, 'POST', input); choose(''); setSession(next); announce(); },
    async logout() { await api('/api/auth/logout', 'POST', {}); setSession(null); choose(''); announce(); },
    async createMerchant(name: string) { const next = await api<{ merchantId: string; session: AccountSession }>('/api/merchants', 'POST', { name }); setSession(next.session); choose(next.merchantId); return next.merchantId; },
    async accept(token: string) { const next = await api<{ merchantId: string; session: AccountSession }>('/api/invitations/accept', 'POST', { token }); setSession(next.session); choose(next.merchantId); },
    async saveProfile(name: string) { setSession(await api<AccountSession>('/api/auth/profile', 'PATCH', { name })); },
  };
}
type Identity = ReturnType<typeof useSessionState>;
export const IdentityContext = createContext<Identity | null>(null);
export function useIdentity() { const value = useContext(IdentityContext); if (!value) throw new Error('Falta el contexto de identidad.'); return value; }
export function useIdentityProvider(): { value: Identity; children?: ReactNode } { return { value: useSessionState() }; }
