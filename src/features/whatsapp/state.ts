import { api, useResource } from '../../platform/api';
import type { SharingState } from './contracts';
export function useSharing(merchantId: string) {
  const resource = useResource<SharingState>(`/api/merchants/${merchantId}/sharing`, { version: 2, shares: [] });
  return { shares: resource.value.shares, loading: resource.loading, notice: resource.error, reload: resource.reload,
    markShared: async (chargeId: string) => resource.setValue(await api<SharingState>(`/api/merchants/${merchantId}/sharing`, 'POST', { chargeId })),
  };
}
