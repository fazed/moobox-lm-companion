/** Storage for remembered Civitai origins (see civitai-origin.ts). */
import { browser } from 'wxt/browser';
import { civitaiOriginOf, keysFor, rememberOrigin, sanitizeEntries, type OriginEntries } from './civitai-origin';

const MAP_KEY = 'civitaiOrigins';
const LAST_KEY = 'lastCivitaiOrigin';

export interface OriginState {
  entries: OriginEntries;
  lastOrigin: string | null;
}

export async function loadOrigins(): Promise<OriginState> {
  const stored = await browser.storage.local.get([MAP_KEY, LAST_KEY]);
  return {
    entries: sanitizeEntries(stored[MAP_KEY]),
    lastOrigin: civitaiOriginOf(stored[LAST_KEY] as string | undefined),
  };
}

/** Remember where a download was enqueued from (`pageUrl` is the sender's URL). */
export async function recordDownloadOrigin(pageUrl: string | undefined, modelId: number, versionId: number | null): Promise<void> {
  const origin = civitaiOriginOf(pageUrl);
  if (!origin) return;
  const { entries } = await loadOrigins();
  await browser.storage.local.set({
    [MAP_KEY]: rememberOrigin(entries, keysFor(modelId, versionId), origin),
    [LAST_KEY]: origin,
  });
}

let lastSeen: string | null = null;

/** Remember the most recently used Civitai origin (written only on change). */
export async function recordLastOrigin(pageUrl: string | undefined): Promise<void> {
  const origin = civitaiOriginOf(pageUrl);
  if (!origin || origin === lastSeen) return;
  lastSeen = origin;
  await browser.storage.local.set({ [LAST_KEY]: origin });
}
