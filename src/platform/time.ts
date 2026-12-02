export function localDateTime(value: string | number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((item) => item.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}
export function wallTimeToUtc(value: string, timeZone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Introduce una fecha y hora válidas.');
  const guess = Date.parse(value + ':00Z');
  if (!Number.isFinite(guess) || new Date(guess).toISOString().slice(0, 16) !== value) throw new Error('La fecha no existe.');
  const offsets = new Set([-36, -12, 0, 12, 36].map((hours) => { const at = guess + hours * 3600000; return Date.parse(localDateTime(at, timeZone) + ':00Z') - at; }));
  const candidates = [...offsets].map((offset) => guess - offset).filter((at) => localDateTime(at, timeZone) === value);
  if (candidates.length !== 1) throw new Error('Esta hora es inexistente o ambigua por el cambio de horario. Elige otra hora.');
  return new Date(candidates[0]).toISOString();
}
export function addDateDays(date: string, count: number): string { const value = new Date(date.slice(0, 10) + 'T12:00:00Z'); value.setUTCDate(value.getUTCDate() + count); return value.toISOString().slice(0, 10); }
