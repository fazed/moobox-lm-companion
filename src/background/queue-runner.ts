/**
 * Queue runner. The queue itself lives in the backend (SQLite); the backend
 * has no executor for it, so this module "drains" it: it starts queued rows
 * via download-model-get (with the row's download_id) up to a concurrency
 * limit. The backend then moves rows to 'downloading' and into history
 * on its own. No queue state is kept here apart from a short-lived record of
 * which rows we already started (to avoid double starts).
 */
import { browser } from 'wxt/browser';
import { LmApiError, type LmApi } from '@/lib/api';
import type { QueueAction, QueueSnapshot } from '@/lib/messages';
import { getSettings } from '@/lib/settings';
import type { QueueItem, QueueStats } from '@/lib/types';
import { backend } from './backend';

const STARTED_KEY = 'startedDownloads';
const RATE_KEY = 'rateLimitedUntil';
/** A started row that is still 'queued' after this long is considered lost. */
const STARTED_TTL_MS = 10 * 60_000;
const ACTIVE = new Set(['downloading', 'waiting']);

type StartedMap = Record<string, number>;

let lastQueue: QueueItem[] = [];
let lastQueueAt = 0;
let lock: Promise<unknown> = Promise.resolve();
const queueListeners = new Set<(queue: QueueItem[], previous: QueueItem[]) => void>();

/** storage.session survives service-worker restarts within a browser session. */
async function loadStarted(): Promise<StartedMap> {
  const v = await browser.storage.session.get(STARTED_KEY);
  return (v[STARTED_KEY] as StartedMap | undefined) ?? {};
}
async function saveStarted(map: StartedMap): Promise<void> {
  await browser.storage.session.set({ [STARTED_KEY]: map });
}
async function getRateLimitedUntil(): Promise<number> {
  const v = await browser.storage.session.get(RATE_KEY);
  return (v[RATE_KEY] as number | undefined) ?? 0;
}

export function onQueueChange(cb: (queue: QueueItem[], previous: QueueItem[]) => void): void {
  queueListeners.add(cb);
}

export async function getCachedQueue(maxAgeMs: number): Promise<QueueItem[]> {
  if (Date.now() - lastQueueAt > maxAgeMs) await refresh();
  return lastQueue;
}

/** Fetch the queue, update badge, drain. Throws when the backend is unreachable. */
export async function refresh(): Promise<{ queue: QueueItem[]; stats: QueueStats }> {
  const api = await backend();
  let res: Awaited<ReturnType<LmApi['getQueue']>>;
  try {
    res = await api.getQueue();
  } catch (err) {
    await setBadge(null);
    throw err;
  }
  const previous = lastQueue;
  lastQueue = res.queue ?? [];
  lastQueueAt = Date.now();
  for (const cb of queueListeners) cb(lastQueue, previous);
  await setBadge(lastQueue);
  void drain(api);
  return { queue: lastQueue, stats: res.stats };
}

async function setBadge(queue: QueueItem[] | null): Promise<void> {
  const action = browser.action;
  if (queue === null) {
    await action.setBadgeText({ text: '' });
    return;
  }
  const count = queue.length;
  const busy = queue.some((q) => q.status === 'downloading');
  await action.setBadgeText({ text: count ? String(count) : '' });
  await action.setBadgeBackgroundColor({ color: busy ? '#1971c2' : '#868e96' });
}

/** Run start decisions one at a time so a row can never be started twice. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.catch(() => undefined);
  return run;
}

function drain(api: LmApi): Promise<void> {
  return serial(() => drainOnce(api)).catch((err) => console.warn('[lm] drain failed', err));
}

/** Start one queued row now, ignoring the concurrency limit and queue pause. */
function forceStart(api: LmApi, downloadId: string): Promise<void> {
  return serial(async () => {
    const { queue } = await api.getQueue();
    const row = queue.find((q) => q.download_id === downloadId);
    if (!row || row.status !== 'queued') throw new Error('Item is no longer in the queue');
    const started = await loadStarted();
    if (started[downloadId]) throw new Error('Download is al gestart');
    await startItem(api, row, started);
  });
}

async function drainOnce(api: LmApi): Promise<void> {
  const settings = await getSettings();
  const started = await loadStarted();
  const now = Date.now();
  const byId = new Map(lastQueue.map((q) => [q.download_id, q]));

  // Forget start records that are resolved (row moved on), expired, or bounced
  // back to 'queued' with an error (rate limit) while we were not watching.
  let changed = false;
  for (const [id, ts] of Object.entries(started)) {
    const row = byId.get(id);
    const bounced = row?.status === 'queued' && !!row.error && now - ts > 60_000;
    if (!row || row.status !== 'queued' || now - ts > STARTED_TTL_MS || bounced) {
      delete started[id];
      changed = true;
    }
  }
  if (changed) await saveStarted(started);

  if (settings.queuePaused) return;
  if ((await getRateLimitedUntil()) > now) return;

  const active =
    lastQueue.filter((q) => ACTIVE.has(q.status)).length +
    lastQueue.filter((q) => q.status === 'queued' && started[q.download_id]).length;
  let slots = settings.maxConcurrent - active;

  // Backend already returns the queue ordered by priority, then added time.
  for (const item of lastQueue) {
    if (slots <= 0) break;
    if (item.status !== 'queued' || started[item.download_id]) continue;
    await startItem(api, item, started);
    slots--;
  }
}

async function startItem(api: LmApi, item: QueueItem, started: StartedMap): Promise<void> {
  started[item.download_id] = Date.now();
  await saveStarted(started);

  // Long-running request: resolves when the download is done. Intentionally
  // not awaited. If the service worker is suspended meanwhile the backend
  // keeps downloading (aiohttp does not cancel handlers on disconnect).
  api
    .startDownload(item)
    .then(async (res) => {
      if (res.success) return;
      if (res.reason === 'rate_limited') {
        const waitMs = Math.max(5, Number(res.retry_after) || 60) * 1000;
        await browser.storage.session.set({ [RATE_KEY]: Date.now() + waitMs });
        browser.alarms.create('lm-ratelimit', { when: Date.now() + waitMs });
      } else {
        // Failures inside the download are moved to history by the backend;
        // early validation errors leave the row 'queued', so close it here.
        await api.completeInQueue(item.download_id, 'failed', res.error || 'Download failed').catch(() => undefined);
      }
      const map = await loadStarted();
      delete map[item.download_id];
      await saveStarted(map);
    })
    .catch(async (err) => {
      console.warn('[lm] download request ended', item.download_id, err);
      // download-model-get answers some errors as plain text (400 missing
      // model_id, 500 on unexpected exceptions). Those leave the row 'queued';
      // close it instead of retrying it every STARTED_TTL_MS forever.
      // Status 0 (connection lost) is left alone: the backend keeps going.
      if (err instanceof LmApiError && err.status >= 400) {
        await api.completeInQueue(item.download_id, 'failed', err.message).catch(() => undefined);
        await forgetStarted(item.download_id);
      }
    })
    .finally(() => void refresh().catch(() => undefined));
}

// --- snapshot & actions -------------------------------------------------------

export async function snapshot(): Promise<QueueSnapshot> {
  const api = await backend();
  const { queue, stats } = await refresh();
  const [history, live] = await Promise.all([
    api.getHistory(30).then((r) => r.items ?? []),
    Promise.all(
      queue.map((q) =>
        q.status === 'queued' ? undefined : api.progress(q.download_id).then((p) => (p.success ? p : undefined), () => undefined),
      ),
    ),
  ]);
  const settings = await getSettings();
  return {
    queue: queue.map((q, i) => ({ ...q, live: live[i] })),
    stats,
    history,
    queuePaused: settings.queuePaused,
    rateLimitedUntil: await getRateLimitedUntil(),
  };
}

function ensure(res: { success: boolean; error?: string }, what: string): void {
  if (!res.success) throw new Error(res.error || `${what} failed`);
}

export async function queueAction(action: QueueAction, downloadId: string | null, historyId?: number): Promise<void> {
  const api = await backend();
  const id = downloadId ?? '';
  switch (action) {
    case 'pause': {
      ensure(await api.pause(id), 'Pause');
      await api.setQueueStatus(id, 'paused').catch(() => undefined);
      break;
    }
    case 'resume': {
      const res = await api.resume(id);
      if (res.success) {
        await api.setQueueStatus(id, 'downloading').catch(() => undefined);
      } else if (/not found/i.test(res.error ?? '')) {
        // Backend lost the task (e.g. restart): put it back in line; the
        // backend resumes from the partial file when it is started again.
        await api.setQueueStatus(id, 'queued');
        await forgetStarted(id);
      } else {
        ensure(res, 'Resume');
      }
      break;
    }
    case 'cancel': {
      const res = await api.cancel(id);
      if (!res.success) ensure(await api.completeInQueue(id, 'canceled', 'Canceled'), 'Cancel');
      break;
    }
    case 'remove':
      ensure(await api.removeFromQueue(id), 'Remove');
      break;
    case 'top':
      ensure(await api.moveToTop(id), 'Move to top');
      break;
    case 'end':
      ensure(await api.moveToEnd(id), 'Move to end');
      break;
    case 'start':
      await forceStart(api, id);
      break;
    case 'retry':
      ensure(await api.retryFromHistory(downloadId, historyId ?? 0), 'Retry');
      break;
    case 'delete-history':
      ensure(await api.deleteHistoryItem(downloadId, historyId ?? 0), 'Remove');
      break;
  }
  await refresh().catch(() => undefined);
}

async function forgetStarted(id: string): Promise<void> {
  const map = await loadStarted();
  if (id in map) {
    delete map[id];
    await saveStarted(map);
  }
}

export async function enqueue(input: {
  modelId: number;
  versionId: number | null;
  modelName?: string;
  versionName?: string;
  thumbnailUrl?: string;
  startNow: boolean;
}): Promise<{ duplicate: boolean; downloadId: string }> {
  const api = await backend();
  const res = await api.addToQueue({
    downloadId: crypto.randomUUID(),
    modelId: input.modelId,
    modelVersionId: input.versionId,
    modelName: input.modelName,
    versionName: input.versionName,
    thumbnailUrl: input.thumbnailUrl,
  });
  const item = res.item as Partial<QueueItem>;
  if (!res.success || !item.download_id) {
    throw new Error('Could not add to the queue (already downloaded or completed?)');
  }
  const downloadId = item.download_id;

  if (input.startNow) {
    await api.moveToTop(downloadId).catch(() => undefined);
    // A duplicate may already be running; only a fresh 'queued' row is started.
    await forceStart(api, downloadId).catch(() => undefined);
  }
  await refresh().catch(() => undefined);
  return { duplicate: res.duplicate, downloadId };
}
