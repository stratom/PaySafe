import type { ReceivedPayment } from '../contracts';

export type InstrumentKind = 'qr' | 'push' | 'link';
export type InstrumentStatus = 'pending' | 'paid' | 'superseded' | 'expired' | 'failed';

export interface PeyStatus {
  enabled: boolean;
  linksEnabled: boolean;
  webhookVerified: boolean;
  testAmountCents: number | null;
  testCreditMode: 'requested' | 'actual';
}

export interface PaymentInstrumentView {
  id: string;
  chargeId: string;
  kind: InstrumentKind;
  status: InstrumentStatus;
  requestedAmountCents: number;
  chargedAmountCents: number;
  isTestAmount: boolean;
  qrString: string | null;
  paymentUrl: string | null;
  phoneLast4: string | null;
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
  /** Código corto para verificar el QR en Guardián (solo instrumentos qr). */
  verifyCode: string | null;
}

export type TestAwareMovement = ReceivedPayment & {
  isTestPayment?: boolean;
  providerChargedCents?: number;
  requestedAmountCents?: number;
};
