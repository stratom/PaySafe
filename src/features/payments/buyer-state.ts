import { useResource } from '../../platform/api';
import type { PersonalCharge } from './contracts';
export function useBuyerRequests() { return useResource<PersonalCharge[]>('/api/account/charges', []); }
