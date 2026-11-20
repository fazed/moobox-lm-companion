import { browser } from 'wxt/browser';
import { DEFAULT_BACKEND } from './address';
import { AUTO_LINK_ORIGIN, sanitizeLinkOrigin } from './civitai-origin';

export interface Settings {
  /** Normalised base URL, e.g. http://127.0.0.1:8188 */
  backendUrl: string;
  /** Max downloads this extension starts in parallel (backend caps at 5). */
  maxConcurrent: number;
  /** When true the extension does not start new queued downloads. */
  queuePaused: boolean;
  showModelPanel: boolean;
  showCardBadges: boolean;
  hideInLibrary: boolean;
  /** Hide Civitai's own "Create" (generate) button on model pages. */
  hideCreateButton: boolean;
  /**
   * Civitai origin for model links in the popup, or 'auto' to link to the
   * site each model was downloaded from.
   */
  linkOrigin: string;
}

export const DEFAULT_SETTINGS: Settings = {
  backendUrl: DEFAULT_BACKEND,
  maxConcurrent: 2,
  queuePaused: false,
  showModelPanel: true,
  showCardBadges: true,
  hideInLibrary: false,
  hideCreateButton: false,
  linkOrigin: AUTO_LINK_ORIGIN,
};

const KEY = 'settings';

/** Merge stored values over the defaults and validate the link origin. */
export function normalizeSettings(raw: unknown): Settings {
  const stored = raw && typeof raw === 'object' ? (raw as Partial<Settings>) : {};
  const merged: Settings = { ...DEFAULT_SETTINGS, ...stored };
  merged.linkOrigin = sanitizeLinkOrigin(merged.linkOrigin);
  return merged;
}

export async function getSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(KEY);
  return normalizeSettings(stored[KEY]);
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  next.maxConcurrent = Math.min(5, Math.max(1, Math.round(next.maxConcurrent) || 1));
  next.linkOrigin = sanitizeLinkOrigin(next.linkOrigin);
  await browser.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes[KEY]) {
      cb(normalizeSettings(changes[KEY].newValue));
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
