import { useState } from 'react';
import { api, useResource } from '../../platform/api';
import type { PaymentsState, Charge, NewChargeInput } from './contracts';
export function usePayments(merchantId: string) {
  const resource = useResource<PaymentsState>(`/api/merchants/${merchantId}/payments`, { version: 2, charges: [], movements: [], selectedId: null });
  const [selectedId, select] = useState<string | null>(null);
  return { state: { ...resource.value, selectedId }, loading: resource.loading, notice: resource.error, reload: resource.reload, select,
    create: async (input: NewChargeInput) => { const result = await api<{ charge: Charge; state: PaymentsState }>(`/api/merchants/${merchantId}/charges`, 'POST', input); resource.setValue(result.state); select(result.charge.id); return result.charge.id; },
    cancel: async (id: string) => resource.setValue(await api<PaymentsState>(`/api/merchants/${merchantId}/charges/${id}/cancel`, 'POST', {})),
  };
}
