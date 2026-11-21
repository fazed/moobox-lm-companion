/**
 * Library/queue status for model pages and model cards, with small TTL
 * caches so scrolling a feed does not hammer the backend.
 *
 * The remote version list is the slow part: the backend asks Civitai (the
 * fork caches it, but a cold or refreshed entry still waits for Civitai). It
 * is cached stale-while-revalidate in browser.storage.session (so a
 * service-worker restart does not empty it), fetched once per model at a time,
 * and never blocks the fast library/queue part of a model status.
 */
import { browser } from 'wxt/browser';
import { LmApiError } from '@/lib/api';
import type { CardStatus, ModelStatus } from '@/lib/messages';
import { SwrCache, withRetry, type CacheEntry, type CacheStore } from '@/lib/swr-cache';
import type { LibraryState, ModelExistResult, ModelVersionsStatus, QueueItem } from '@/lib/types';
import { withTimeout } from '@/lib/with-timeout';
import { backend } from './backend';
import { getCachedQueue, onQueueChange, setVersionLookup } from './queue';

const REMOTE_TTL_MS = 5 * 60_000; // Civitai version list (proxied by backend)
/** How long a queue request without thumbnail waits for an uncached version list. */
const VERSION_FILL_WAIT_MS = 6_000;
const REMOTE_ERROR_RETRY_MS = 30_000;
const LOCAL_TTL_MS = 60_000; // library + download-history lookups
const QUEUE_MAX_AGE_MS = 3_000;
const BATCH = 50;
const STORE_PREFIX = 'lm-versions:';

interface Entry<T> {
  at: number;
  value: T;
}

/** Persistent store for the version list; memory only where storage.session is missing. */
const sessionStore: CacheStore<ModelVersionsStatus> | undefined = (() => {
  const area = (browser.storage as { session?: typeof browser.storage.local } | undefined)?.session;
  if (!area) return undefined;
  return {
    async load(key) {
      const k = STORE_PREFIX + key;
      return ((await area.get(k)) as Record<string, CacheEntry<ModelVersionsStatus> | undefined>)[k];
    },
    async save(key, entry) {
      await area.set({ [STORE_PREFIX + key]: entry });
    },
  };
})();

/**
 * Timeouts and 5xx are worth another try; 404 & co. are not. Neither is a
 * 429: Civitai rate-limits the backend, so an immediate retry only extends
 * the cooldown; the cache waits for the answer's `retryAfter` instead.
 */
export const transient = (err: unknown) =>
  !(err instanceof LmApiError) || err.status === 0 || err.status >= 500;

const remoteCache = new SwrCache<ModelVersionsStatus>({
  fetch: (modelId) =>
    withRetry(
      async () => {
        const res = await (await backend()).modelVersionsStatus(modelId);
        if (!Array.isArray(res?.versions)) {
          throw new Error((res as { error?: string } | undefined)?.error || 'Unexpected version list response');
        }
        return res;
      },
      { retries: 2, baseMs: 1500, shouldRetry: transient },
    ),
  freshMs: REMOTE_TTL_MS,
  errorRetryMs: REMOTE_ERROR_RETRY_MS,
  store: sessionStore,
});
const localCache = new Map<number, Entry<ModelExistResult>>();

// When a row leaves the queue (finished/failed/removed) its model's library
// state may have changed: drop cached lookups for it.
onQueueChange((queue, previous) => {
  const still = new Set(queue.map((q) => q.download_id));
  for (const row of previous) {
    if (!still.has(row.download_id) && row.model_id != null) invalidate(row.model_id);
  }
});

/**
 * Version list of a model for filling queue requests: the cached list (even
 * stale), else one shared fetch, given up after `waitMs` (undefined then).
 */
export async function versionList(modelId: number, waitMs = VERSION_FILL_WAIT_MS): Promise<ModelVersionsStatus | undefined> {
  const cached = await remoteCache.get(modelId, false);
  if (cached.value) return cached.value;
  if (cached.error !== undefined && !cached.pending) return undefined;
  const r = await withTimeout(remoteCache.get(modelId, true), waitMs, 'version list').catch(() => undefined);
  return r?.value;
}

setVersionLookup((modelId) => versionList(modelId));

/**
 * Forget the library lookup of a model. Its version list is only marked
 * stale: a download does not change it (library flags come from the local
 * lookup), so it is refreshed in the background.
 */
export function invalidate(modelId: number): void {
  localCache.delete(modelId);
  remoteCache.markStale(modelId);
}

function fresh<T>(entry: Entry<T> | undefined, ttl: number): entry is Entry<T> {
  return !!entry && Date.now() - entry.at < ttl;
}

async function localStatus(modelIds: number[]): Promise<Map<number, ModelExistResult>> {
  const out = new Map<number, ModelExistResult>();
  const missing: number[] = [];
  for (const id of modelIds) {
    const hit = localCache.get(id);
    if (fresh(hit, LOCAL_TTL_MS)) out.set(id, hit.value);
    else missing.push(id);
  }
  if (missing.length) {
    const api = await backend();
    for (let i = 0; i < missing.length; i += BATCH) {
      const chunk = missing.slice(i, i + BATCH);
      const res = await api.checkModelsExist(chunk);
      for (const r of res.results ?? []) {
        localCache.set(r.modelId, { at: Date.now(), value: r });
        out.set(r.modelId, r);
      }
    }
  }
  return out;
}

/** Library lookup of one model (cached like the card/panel lookups). */
export async function libraryInfo(modelId: number): Promise<ModelExistResult | undefined> {
  return (await localStatus([modelId])).get(modelId);
}

function queueRowsFor(queue: QueueItem[], modelId: number): QueueItem[] {
  return queue.filter((q) => q.model_id === modelId);
}

function stateFromQueue(rows: QueueItem[]): LibraryState | null {
  if (rows.some((r) => r.status === 'downloading' || r.status === 'waiting')) return 'downloading';
  if (rows.some((r) => r.status === 'paused')) return 'paused';
  if (rows.length) return 'queued';
  return null;
}

const validIds = (ids: number[] | undefined) =>
  [...new Set(ids ?? [])].filter((n) => Number.isSafeInteger(n) && n > 0);

/**
 * Card states for `modelIds`, from the queue and one batched library lookup.
 * The batch endpoint also reports the download history of models without
 * local files (`downloadedVersionIds`, backend fix; older backends send []).
 */
export async function cardsStatus(modelIds: number[]): Promise<Record<number, CardStatus>> {
  const ids = validIds(modelIds);
  const [local, queue] = await Promise.all([localStatus(ids), getCachedQueue(QUEUE_MAX_AGE_MS)]);
  const out: Record<number, CardStatus> = {};
  for (const id of ids) {
    const fromQueue = stateFromQueue(queueRowsFor(queue, id));
    const lib = local.get(id);
    const downloaded = lib?.downloadedVersionIds ?? [];
    if (fromQueue) out[id] = { state: fromQueue };
    else if (lib?.versions.length) out[id] = { state: 'in-library' };
    else if (downloaded.length) out[id] = { state: 'downloaded-before', downloadedVersionIds: downloaded };
    else out[id] = { state: 'none' };
  }
  return out;
}

/**
 * Status of one model page. Library and queue are always fresh-ish and fast;
 * the version list comes from the cache (stale-while-revalidate). With
 * `wait`, a model without any cached list waits for the backend; otherwise
 * the answer has `versionsPending` and no versions.
 */
export async function modelStatus(
  modelId: number,
  opts: { force?: boolean; wait?: boolean } = {},
): Promise<ModelStatus> {
  if (opts.force) localCache.delete(modelId);
  const api = await backend();

  const [remote, local, queue] = await Promise.all([
    remoteCache.get(modelId, opts.wait ?? true),
    localStatus([modelId]),
    getCachedQueue(QUEUE_MAX_AGE_MS),
  ]);
  const lib = local.get(modelId);
  const libraryVersionIds = (lib?.versions ?? [])
    .map((v) => Number(v.versionId))
    .filter((n) => Number.isFinite(n) && n > 0);

  const queueMap: ModelStatus['queue'] = {};
  for (const row of queueRowsFor(queue, modelId)) {
    queueMap[row.model_version_id ?? 0] = { status: row.status, progress: 0, downloadId: row.download_id };
  }
  // Live progress for active rows of this model.
  await Promise.all(
    Object.values(queueMap)
      .filter((q) => q.status === 'downloading' || q.status === 'paused')
      .map(async (q) => {
        const p = await api.progress(q.downloadId).catch(() => null);
        if (p?.success) q.progress = Math.round(p.progress ?? 0);
      }),
  );

  const r = remote.value;
  if (!r) {
    return {
      modelId,
      modelName: '',
      supported: true,
      versions: [],
      libraryVersionIds,
      downloadedVersionIds: lib?.downloadedVersionIds ?? [],
      queue: queueMap,
      error: remote.pending ? undefined : (remote.error ?? 'no data'),
      versionsPending: remote.pending || undefined,
    };
  }
  return {
    modelId,
    modelName: r.modelName,
    modelType: r.modelType,
    supported: r.supported,
    reason: r.reason,
    versions: r.versions.map((v) => ({
      ...v,
      // The local lookup is fresher than the (cached) remote list.
      inLibrary: lib ? libraryVersionIds.includes(v.id) : v.inLibrary,
      hasBeenDownloaded: v.hasBeenDownloaded || (lib?.downloadedVersionIds ?? []).includes(v.id),
    })),
    libraryVersionIds,
    downloadedVersionIds: lib?.downloadedVersionIds ?? [],
    queue: queueMap,
  };
}
