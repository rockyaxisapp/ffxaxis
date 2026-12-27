import { apiRequest } from './apiClient';
import type { CustomHud } from '../types/customHud';

export async function fetchCustomHuds(): Promise<CustomHud[]> {
  const data = await apiRequest<{ customHuds: CustomHud[] }>('/api/sensi/custom-huds');
  return data.customHuds;
}
