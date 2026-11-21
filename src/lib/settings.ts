import { browser } from 'wxt/browser';
import { DEFAULT_BACKEND } from './address';
import { AUTO_LINK_ORIGIN, sanitizeLinkOrigin } from './civitai-origin';
import { sanitizeInterfacePref, type LmInterfacePref } from './lm-links';

export interface Settings {
  /** Normalised base URL, e.g. http://127.0.0.1:8188 */
  backendUrl: string;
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
  /**
   * Which LoRA Manager web UI the links open: 'auto' (the modern UI when the
   * backend serves /lm-ui/, else the classic one), 'modern' or 'classic'.
   */
  lmInterface: LmInterfacePref;
}

export const DEFAULT_SETTINGS: Settings = {
  backendUrl: DEFAULT_BACKEND,
  showModelPanel: true,
  showCardBadges: true,
  hideInLibrary: false,
  hideCreateButton: false,
  linkOrigin: AUTO_LINK_ORIGIN,
  lmInterface: 'auto',
};

const KEY = 'settings';

/** Merge stored values over the defaults and validate the link origin and interface. */
export function normalizeSettings(raw: unknown): Settings {
  const stored = raw && typeof raw === 'object' ? (raw as Partial<Settings>) : {};
  const merged: Settings = { ...DEFAULT_SETTINGS, ...stored };
  merged.linkOrigin = sanitizeLinkOrigin(merged.linkOrigin);
  merged.lmInterface = sanitizeInterfacePref(merged.lmInterface);
  return merged;
}

export async function getSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(KEY);
  return normalizeSettings(stored[KEY]);
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  next.linkOrigin = sanitizeLinkOrigin(next.linkOrigin);
  next.lmInterface = sanitizeInterfacePref(next.lmInterface);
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
