import { addDateDays, wallTimeToUtc } from '../../../platform/time.ts';
export { addDateDays, wallTimeToUtc };
export type AppointmentStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';
export const appointmentStatuses: Record<AppointmentStatus, string> = { pending: 'Pendiente', confirmed: 'Confirmada', in_progress: 'En atención', completed: 'Completada', cancelled: 'Cancelada', no_show: 'No asistió' };
export interface CalendarResource { id: string; merchantId: string; name: string; capacity: number }
export interface Appointment { id: string; merchantId: string; merchantName?: string; buyerId: string | null; resourceId: string; title: string; customer: string; startAt: string; endAt: string; timeZone: string; status: AppointmentStatus; kind: 'appointment' | 'block'; notes: string; version: number; seriesId: string | null; chargeId: string | null; chargeSummary?: { reference: string; amountCents: number; balanceCents: number; status: string } | null }
export interface CalendarMerchant { id: string; name: string; timeZone: string; resources: CalendarResource[] }
export interface CalendarData { appointments: Appointment[]; merchants: CalendarMerchant[]; buyers: { id: string; name: string }[]; charges: { id: string; reference: string; customer: string; merchantId?: string }[] }
export interface AppointmentInput { merchantId: string; resourceId: string; title: string; customer: string; startLocal: string; durationMinutes: number; status: AppointmentStatus; kind: 'appointment' | 'block'; notes: string; buyerId: string | null; chargeId: string | null; repeatCount: number; version?: number }
export const transitions: Record<AppointmentStatus, AppointmentStatus[]> = { pending: ['confirmed', 'cancelled'], confirmed: ['in_progress', 'cancelled', 'no_show'], in_progress: ['completed', 'cancelled'], completed: [], cancelled: [], no_show: [] };
export function hasCapacity(events: Appointment[], startAt: string, endAt: string, capacity: number, blocking = false) {
  const start = Date.parse(startAt); const end = Date.parse(endAt);
  const overlap = events.filter((event) => !['cancelled', 'no_show'].includes(event.status) && Date.parse(event.startAt) < end && Date.parse(event.endAt) > start);
  if (overlap.some((event) => event.kind === 'block') || (blocking && overlap.length)) return false;
  const points = overlap.flatMap((event) => [[Math.max(start, Date.parse(event.startAt)), 1], [Math.min(end, Date.parse(event.endAt)), -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 1; for (const [, delta] of points) { active += delta; if (active > capacity) return false; } return true;
}
export function appointmentIcs(events: Appointment[]): string {
  const escape = (text: string) => text.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;').replaceAll('\r', '');
  const at = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PaySafe//Calendario//ES', ...events.flatMap((event) => ['BEGIN:VEVENT', `UID:${event.id}@paysafe.local`, `DTSTAMP:${at(new Date().toISOString())}`, `DTSTART:${at(event.startAt)}`, `DTEND:${at(event.endAt)}`, `SUMMARY:${escape(event.title)}`, `DESCRIPTION:${escape(event.customer + (event.notes ? '\n' + event.notes : ''))}`, `STATUS:${event.status === 'cancelled' ? 'CANCELLED' : event.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');
}
