export interface ShareRecord { chargeId: string; sharedAt: string; method: 'operator' }
export interface SharingState { version: 2; shares: ShareRecord[] }
export function isSharingState(value: unknown): value is SharingState {
  if (!value || typeof value !== 'object') return false;
  const state = value as SharingState;
  return state.version === 2 && Array.isArray(state.shares) && state.shares.every((share) => share && typeof share.chargeId === 'string' && typeof share.sharedAt === 'string' && Number.isFinite(Date.parse(share.sharedAt)) && share.method === 'operator') && new Set(state.shares.map((share) => share.chargeId)).size === state.shares.length;
}
export function whatsappLink(phone: string, message: string): string | null {
  const clean = phone.replace(/[\s()+-]/g, '');
  if (!/^\d{10,15}$/.test(clean)) return null;
  return `https://wa.me/${clean.length === 10 ? `52${clean}` : clean}?text=${encodeURIComponent(message)}`;
}
export function composeMessage(template: string, fields: { cliente: string; referencia: string; monto: string; enlace: string }): string {
  return template.replace(/\{(cliente|referencia|monto|enlace)\}/g, (_match, key: keyof typeof fields) => fields[key]);
}
