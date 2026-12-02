export const money = (cents: number) => new Intl.NumberFormat('es-MX', {
  style: 'currency', currency: 'MXN', minimumFractionDigits: 2,
}).format(cents / 100);

export const formatDate = (value: string, timeZone = 'America/Mexico_City') => new Intl.DateTimeFormat('es-MX', { timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
