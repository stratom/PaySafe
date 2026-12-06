import { useState } from 'react';
import { api, useResource } from '../../platform/api';
import type { PaymentsState, Charge, NewChargeInput } from './contracts';
import type { InstrumentKind, PaymentInstrumentView, PeyStatus } from './ui/instrument-types';

const defaultPeyStatus: PeyStatus = {
  enabled: false,
  linksEnabled: false,
  webhookVerified: false,
  testAmountCents: null,
  testCreditMode: 'requested',
};

export function usePayments(merchantId: string) {
  const resource = useResource<PaymentsState>(`/api/merchants/${merchantId}/payments`, { version: 2, charges: [], movements: [], selectedId: null });
  const instrumentsResource = useResource<{ instruments: PaymentInstrumentView[]; pey: PeyStatus }>(
    `/api/merchants/${merchantId}/instruments`,
    { instruments: [], pey: defaultPeyStatus },
  );
  const [selectedId, select] = useState<string | null>(null);
  return {
    state: { ...resource.value, selectedId },
    instruments: instrumentsResource.value.instruments,
    peyStatus: instrumentsResource.value.pey,
    loading: resource.loading,
    notice: resource.error,
    reload: () => { resource.reload(); instrumentsResource.reload(); },
    refresh: () => { resource.refresh(); instrumentsResource.refresh(); },
    select,
    create: async (input: NewChargeInput) => {
      const result = await api<{ charge: Charge; state: PaymentsState }>(`/api/merchants/${merchantId}/charges`, 'POST', input);
      resource.setValue(result.state);
      select(result.charge.id);
      return result.charge.id;
    },
    cancel: async (id: string) => {
      resource.setValue(await api<PaymentsState>(`/api/merchants/${merchantId}/charges/${id}/cancel`, 'POST', {}));
      instrumentsResource.refresh();
    },
    issueInstrument: async (chargeId: string, input: { kind: InstrumentKind; phone?: string; amountCents?: number }) => {
      const result = await api<{ instrument: PaymentInstrumentView; pey: PeyStatus }>(
        `/api/merchants/${merchantId}/charges/${chargeId}/instruments`,
        'POST',
        input,
      );
      instrumentsResource.setValue((current) => ({
        pey: result.pey,
        instruments: [
          result.instrument,
          ...current.instruments
            .filter((item) => item.id !== result.instrument.id)
            .map((item) => (item.chargeId === chargeId && item.status === 'pending' ? { ...item, status: 'superseded' as const } : item)),
        ],
      }));
      return result.instrument;
    },
    reconcileCharge: async (chargeId: string) => {
      const result = await api<{ checked: number; matched: number; state: PaymentsState; instruments: PaymentInstrumentView[]; pey: PeyStatus }>(
        `/api/merchants/${merchantId}/charges/${chargeId}/reconcile`,
        'POST',
        {},
      );
      resource.setValue(result.state);
      instrumentsResource.refresh();
      return result;
    },
  };
}
