import { LmApi } from '@/lib/api';
import { getSettings } from '@/lib/settings';

let cached: LmApi | null = null;

/** API client for the currently configured backend address. */
export async function backend(): Promise<LmApi> {
  const { backendUrl } = await getSettings();
  if (!cached || cached.baseUrl !== backendUrl) cached = new LmApi(backendUrl);
  return cached;
}
