import type { Charge, PaymentsState, ReceivedPayment } from './contracts';

export function initialPayments(now = Date.now()): PaymentsState {
  const at = (minutes: number) => new Date(now + minutes * 60000).toISOString();
  const charges: Charge[] = [
    { id: 'c-10054', reference: 'CB-10054', customer: 'Ana Martínez', phone: '5500001001', concept: 'Servicio de consultoría', amountCents: 125000, channel: 'whatsapp', createdAt: at(-12), expiresAt: at(108), note: 'Enviar comprobante al finalizar.' },
    { id: 'c-10053', reference: 'CB-10053', customer: 'Carlos Ruiz', phone: '5500001002', concept: 'Servicio de instalación', amountCents: 85000, channel: 'counter', createdAt: at(-52), expiresAt: at(68), lines: [{ description: 'Instalación', quantity: 1, unitPriceCents: 65000 }, { description: 'Materiales', quantity: 1, unitPriceCents: 20000 }] },
    { id: 'c-10052', reference: 'CB-10052', customer: 'Estudio Norte', phone: '5500001003', concept: 'Anticipo de proyecto', amountCents: 240000, channel: 'business-qr', createdAt: at(-80), expiresAt: at(240) },
    { id: 'c-10051', reference: 'CB-10051', customer: 'Laura Torres', phone: '5500001004', concept: 'Mensualidad de servicio', amountCents: 48000, channel: 'whatsapp', createdAt: at(-100), expiresAt: at(360) },
    { id: 'c-10050', reference: 'CB-10050', customer: 'Comercial Luna', phone: '5500001005', concept: 'Suministro de oficina', amountCents: 175000, channel: 'counter', createdAt: at(-160), expiresAt: at(360) },
    { id: 'c-10049', reference: 'CB-10049', customer: 'Miguel Ramos', phone: '5500001006', concept: 'Servicio de mantenimiento', amountCents: 32000, channel: 'business-qr', createdAt: at(-2880), expiresAt: at(-1440) },
    { id: 'c-10048', reference: 'CB-10048', customer: 'Sofía Pérez', phone: '5500001007', concept: 'Sesión de asesoría', amountCents: 95000, channel: 'whatsapp', createdAt: at(-1500), expiresAt: at(-1300) },
    { id: 'c-10047', reference: 'CB-10047', customer: 'Diego Soto', phone: '5500001008', concept: 'Reserva de servicio', amountCents: 60000, channel: 'counter', createdAt: at(-180), expiresAt: at(100), cancelledAt: at(-150) },
    { id: 'c-10046', reference: 'CB-10046', customer: 'Paula López', phone: '5500001009', concept: 'Servicio profesional', amountCents: 190000, channel: 'whatsapp', createdAt: at(-3), expiresAt: at(180) },
  ];
  const movements: ReceivedPayment[] = [
    { id: 'm-2005', chargeId: 'c-10052', amountCents: 70000, receivedAt: at(-15), providerReference: 'TXN-005', method: 'Enlace de pago' },
    { id: 'm-2004', chargeId: 'c-10053', amountCents: 85000, receivedAt: at(-35), providerReference: 'TXN-004', method: 'CoDi QR' },
    { id: 'm-2003', chargeId: 'c-10052', amountCents: 50000, receivedAt: at(-55), providerReference: 'TXN-003', method: 'Enlace de pago' },
    { id: 'm-2002', chargeId: 'c-10050', amountCents: 175000, receivedAt: at(-145), providerReference: 'TXN-002', method: 'CoDi QR' },
    { id: 'm-2001', chargeId: 'c-10048', amountCents: 95000, receivedAt: at(-1450), providerReference: 'TXN-001', method: 'CoDi Push' },
  ];
  return { version: 2, charges, movements, selectedId: charges[0].id };
}
