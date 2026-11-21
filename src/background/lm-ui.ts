/**
 * Which LoRA Manager web UI the extension links to, and the "Open in LoRA
 * Manager" action of the model panel.
 *
 * Whether the backend serves the modern UI (/lm-ui/) is probed with one
 * small read-only GET and cached per backend address for a few minutes, so
 * opening the popup or options page does not probe every time.
 */
import { browser } from 'wxt/browser';
import {
  libraryPrefix,
  modelLink,
  pickModelFile,
  resolveInterface,
  type ModelLink,
  type ModernUiAvailability,
} from '@/lib/lm-links';
import type { LmInterfaceInfo } from '@/lib/messages';
import { getSettings } from '@/lib/settings';
import { backend } from './backend';
import { libraryInfo } from './status-cache';

/** A definite answer (served / missing) is kept this long. */
export const PROBE_TTL_MS = 5 * 60_000;
/** "No answer" is asked again sooner. */
export const PROBE_UNKNOWN_TTL_MS = 30_000;

const probes = new Map<string, { at: number; value: ModernUiAvailability }>();
const inflight = new Map<string, Promise<ModernUiAvailability>>();

/** Cached probe of `<backend>/lm-ui/` (one request at a time per address). */
export async function modernUiAvailability(opts: { force?: boolean; now?: number } = {}): Promise<{ backendUrl: string; availability: ModernUiAvailability }> {
  const api = await backend();
  const key = api.baseUrl;
  const now = opts.now ?? Date.now();
  const hit = probes.get(key);
  const ttl = hit?.value === 'unknown' ? PROBE_UNKNOWN_TTL_MS : PROBE_TTL_MS;
  if (!opts.force && hit && now - hit.at < ttl) return { backendUrl: key, availability: hit.value };
  let p = inflight.get(key);
  if (!p) {
    p = api
      .probeModernUi()
      .then((value) => {
        probes.set(key, { at: Date.now(), value });
        return value;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return { backendUrl: key, availability: await p };
}

export async function lmInterfaceInfo(opts: { force?: boolean } = {}): Promise<LmInterfaceInfo> {
  const { lmInterface: pref } = await getSettings();
  const { backendUrl, availability } = await modernUiAvailability(opts);
  return { backendUrl, pref, availability, ui: resolveInterface(pref, availability) };
}

/**
 * Link to a model in LoRA Manager. The modern UI's detail drawer needs the
 * local file path: it comes from the library list endpoint filtered by the
 * Civitai model id (read-only). Without it, the link searches for the name.
 */
export async function modelLinkFor(modelId: number, versionId: number | null, modelName: string): Promise<ModelLink> {
  const info = await lmInterfaceInfo();
  const lib = await libraryInfo(modelId).catch(() => undefined);
  const prefix = libraryPrefix(lib?.modelType);
  let filePath: string | null = null;
  if (info.ui === 'modern' && prefix) {
    const api = await backend();
    const res = await api.libraryFilesOfModel(prefix, modelId).catch(() => undefined);
    filePath = pickModelFile(Array.isArray(res?.items) ? res.items : [], modelId, versionId);
  }
  return modelLink(info.backendUrl, info.ui, { prefix, filePath, modelName });
}

/** Resolve the model link and open it in a new tab (no extra permission needed). */
export async function openModelInLm(modelId: number, versionId: number | null, modelName: string): Promise<ModelLink> {
  const link = await modelLinkFor(modelId, versionId, modelName);
  await browser.tabs.create({ url: link.url, active: true });
  return link;
}

/** Test hook: forget cached probes. */
export function resetProbeCache(): void {
  probes.clear();
  inflight.clear();
}
