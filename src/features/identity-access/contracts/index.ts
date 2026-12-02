export type MerchantRole = 'owner' | 'admin' | 'operator';
export interface AccountUser { id: string; name: string; email: string; emailVerified: boolean }
export interface MerchantMembership { merchantId: string; name: string; role: MerchantRole }
export interface AccountSession { user: AccountUser; merchants: MerchantMembership[] }
export const roleLabels: Record<MerchantRole, string> = { owner: 'Propietario', admin: 'Administrador', operator: 'Colaborador' };
export const canConfigure = (role: MerchantRole) => role === 'owner' || role === 'admin';
export const canManageMembers = (role: MerchantRole) => role === 'owner';
export function registrationError(value: { name: string; email: string; password: string }) {
  if (!value.name.trim() || value.name.trim().length > 80) return 'Escribe tu nombre (hasta 80 caracteres).';
  if (value.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email.trim())) return 'Escribe un correo válido.';
  if (value.password.length < 12 || value.password.length > 128) return 'La contraseña debe tener entre 12 y 128 caracteres.';
  return '';
}
