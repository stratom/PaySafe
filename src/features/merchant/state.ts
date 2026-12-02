import { api, useResource } from '../../platform/api';
import { initialSettings, type MerchantSettings } from './contracts';
export function useMerchantSettings(merchantId: string, configure: boolean) {
  const resource = useResource<MerchantSettings>(`/api/merchants/${merchantId}/${configure ? 'settings' : 'context'}`, { ...initialSettings, name: '' });
  return { settings: { ...initialSettings, ...resource.value }, loading: resource.loading, notice: resource.error, reload: resource.reload,
    save: async (next: MerchantSettings) => resource.setValue(await api<MerchantSettings>(`/api/merchants/${merchantId}/settings`, 'PUT', next)),
  };
}
