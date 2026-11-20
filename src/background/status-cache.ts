/**
 * Library/queue status for model pages and model cards, with small TTL
 * caches so scrolling a feed does not hammer the backend.
 */
import type { CardStatus, ModelStatus } from '@/lib/messages';
import type { LibraryState, ModelExistResult, ModelVersionsStatus, QueueItem } from '@/lib/types';
import { backend } from './backend';
import { getCachedQueue, onQueueChange } from './queue-runner';

const REMOTE_TTL_MS = 5 * 60_000; // Civitai version list (proxied by backend)
const LOCAL_TTL_MS = 60_000; // library + download-history lookups
const QUEUE_MAX_AGE_MS = 3_000;
const BATCH = 50;

interface Entry<T> {
  at: number;
  value: T;
}

const remoteCache = new Map<number, Entry<ModelVersionsStatus | { error: string }>>();
const localCache = new Map<number, Entry<ModelExistResult>>();

// When a row leaves the queue (finished/failed/removed) its model's library
// state may have changed: drop cached lookups for it.
onQueueChange((queue, previous) => {
  const still = new Set(queue.map((q) => q.download_id));
  for (const row of previous) {
    if (!still.has(row.download_id) && row.model_id != null) invalidate(row.model_id);
  }
});

export function invalidate(modelId: number): void {
  localCache.delete(modelId);
  remoteCache.delete(modelId);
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

export async function modelStatus(modelId: number, force = false): Promise<ModelStatus> {
  if (force) invalidate(modelId);
  const api = await backend();

  let remote = remoteCache.get(modelId);
  if (!fresh(remote, REMOTE_TTL_MS)) {
    try {
      const res = await api.modelVersionsStatus(modelId);
      remote = { at: Date.now(), value: res };
    } catch (err) {
      // Civitai lookup failed (offline / rate limit): retry sooner.
      remote = { at: Date.now() - REMOTE_TTL_MS + 30_000, value: { error: (err as Error).message } };
    }
    remoteCache.set(modelId, remote);
  }

  const [local, queue] = await Promise.all([localStatus([modelId]), getCachedQueue(QUEUE_MAX_AGE_MS)]);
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
  if ('error' in r) {
    return {
      modelId,
      modelName: '',
      supported: true,
      versions: [],
      libraryVersionIds,
      queue: queueMap,
      error: r.error,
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
      // The local lookup is fresher than the (5 min cached) remote list.
      inLibrary: lib ? libraryVersionIds.includes(v.id) : v.inLibrary,
      hasBeenDownloaded: v.hasBeenDownloaded || (lib?.downloadedVersionIds ?? []).includes(v.id),
    })),
    libraryVersionIds,
    queue: queueMap,
  };
}
