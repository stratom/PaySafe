export interface MerchantSettings {
  version: 2; name: string; businessType: string; email: string; phone: string;
  address: string; city: string; slug: string; bank: string; clabe: string;
  accountHolder: string; expiryMinutes: number; timeZone: string; whatsappPhone: string; messageTemplate: string;
}
export const initialSettings: MerchantSettings = {
  version: 2, name: 'Comercio Central', businessType: 'Servicios profesionales', email: 'contacto@comerciocentral.mx', phone: '', address: '', city: 'Ciudad de México', slug: 'comercio-central', bank: '', clabe: '', accountHolder: '', expiryMinutes: 60, timeZone: 'America/Mexico_City', whatsappPhone: '', messageTemplate: 'Hola {cliente}, te compartimos el cobro {referencia} por {monto}: {enlace}',
};
export function settingsError(settings: MerchantSettings): string {
  if (!settings.name.trim() || settings.name.length > 80) return 'Escribe un nombre comercial de hasta 80 caracteres.';
  if (settings.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.email)) return 'Revisa el correo de contacto.';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(settings.slug)) return 'El enlace debe contener letras minúsculas, números y guiones.';
  if ([settings.phone, settings.whatsappPhone].some((phone) => phone && !/^\+?\d{10,15}$/.test(phone))) return 'El teléfono debe contener entre 10 y 15 dígitos.';
  if (settings.clabe && (!/^\d{18}$/.test(settings.clabe) || !settings.bank.trim() || !settings.accountHolder.trim())) return 'Completa banco, titular y una CLABE de 18 dígitos.';
  if (![6, 15, 30, 60, 1440].includes(settings.expiryMinutes)) return 'Selecciona una vigencia disponible.';
  if (!['America/Mexico_City', 'America/Tijuana', 'America/Monterrey'].includes(settings.timeZone)) return 'Selecciona una zona horaria disponible.';
  if (!settings.messageTemplate.trim() || settings.messageTemplate.length > 1000) return 'La plantilla debe contener entre 1 y 1,000 caracteres.';
  return '';
}
export function isMerchantSettings(value: unknown): value is MerchantSettings {
  if (!value || typeof value !== 'object') return false;
  const settings = value as MerchantSettings;
  const textFields: (keyof MerchantSettings)[] = ['name', 'businessType', 'email', 'phone', 'address', 'city', 'slug', 'bank', 'clabe', 'accountHolder', 'timeZone', 'whatsappPhone', 'messageTemplate'];
  return settings.version === 2 && textFields.every((key) => typeof settings[key] === 'string') && settingsError(settings) === '';
}
