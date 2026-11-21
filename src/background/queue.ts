/**
 * Download queue client. The queue and its worker live in the LoRA Manager
 * backend (fork branch feat/queue-worker): the backend starts waiting rows on
 * its own, respects the concurrency setting and Civitai rate limits, and moves
 * rows to history. This module only reads the queue (badge, popup snapshot,
 * card status) and forwards user actions as plain API calls.
 */
import { browser } from 'wxt/browser';
import { LmApiError, type LmApi } from '@/lib/api';
import type { QueueAction, QueueSnapshot } from '@/lib/messages';
import { stillThumbnailUrl } from '@/lib/thumbnail';
import type { QueueItem, QueueStats, QueueWorkerState } from '@/lib/types';
import { backend } from './backend';

let lastQueue: QueueItem[] = [];
let lastQueueAt = 0;
const queueListeners = new Set<(queue: QueueItem[], previous: QueueItem[]) => void>();

export function onQueueChange(cb: (queue: QueueItem[], previous: QueueItem[]) => void): void {
  queueListeners.add(cb);
}

export async function getCachedQueue(maxAgeMs: number): Promise<QueueItem[]> {
  if (Date.now() - lastQueueAt > maxAgeMs) await refresh();
  return lastQueue;
}

/**
 * Fetch the queue and update the badge. Throws when the backend is
 * unreachable. `worker` is null when the backend has no queue worker.
 */
export async function refresh(): Promise<{ queue: QueueItem[]; stats: QueueStats; worker: QueueWorkerState | null }> {
  const api = await backend();
  let res: Awaited<ReturnType<LmApi['getQueue']>>;
  try {
    res = await api.getQueue();
  } catch (err) {
    await setBadge(null);
    throw err;
  }
  if ((res.queue !== undefined && !Array.isArray(res.queue)) || !res.stats || typeof res.stats !== 'object') {
    await setBadge(null);
    throw new LmApiError('Unexpected response from /api/lm/downloads/queue (no queue or stats)', 200, {
      kind: 'bad-response',
      endpoint: '/api/lm/downloads/queue',
    });
  }
  const previous = lastQueue;
  lastQueue = res.queue ?? [];
  lastQueueAt = Date.now();
  for (const cb of queueListeners) cb(lastQueue, previous);
  await setBadge(lastQueue);
  return { queue: lastQueue, stats: res.stats, worker: workerState(res) };
}

/** Worker state from a queue response; null when the backend lacks the worker. */
function workerState(res: { queue_worker?: boolean; worker?: QueueWorkerState }): QueueWorkerState | null {
  if (res.queue_worker !== true) return null;
  return (
    res.worker ?? {
      loop_running: true,
      paused: false,
      max_concurrent: 0,
      active: 0,
      rate_limited: false,
      rate_limited_until: null,
      retry_after: 0,
      rate_limit_error: null,
    }
  );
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

export async function snapshot(): Promise<QueueSnapshot> {
  const api = await backend();
  const { queue, stats, worker } = await refresh();
  const [history, live] = await Promise.all([
    api.getHistory(30).then((r) => r.items ?? []),
    Promise.all(
      queue.map((q) =>
        q.status === 'queued' ? undefined : api.progress(q.download_id).then((p) => (p.success ? p : undefined), () => undefined),
      ),
    ),
  ]);
  return {
    queue: queue.map((q, i) => ({ ...q, live: live[i] })),
    stats,
    history,
    worker,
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
        // worker resumes it from the partial file.
        ensure(await api.setQueueStatus(id, 'queued'), 'Resume');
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
    case 'retry':
      ensure(await api.retryFromHistory(downloadId, historyId ?? 0), 'Retry');
      break;
    case 'delete-history':
      ensure(await api.deleteHistoryItem(downloadId, historyId ?? 0), 'Remove');
      break;
  }
  await refresh().catch(() => undefined);
}

/** Global pause/resume of the backend queue worker (running downloads continue). */
export async function setQueuePaused(paused: boolean): Promise<void> {
  const api = await backend();
  ensure(paused ? await api.pauseAll() : await api.resumeAll(), paused ? 'Pause queue' : 'Resume queue');
  await refresh().catch(() => undefined);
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
    // Store a still for video previews so every viewer of the queue can show it.
    thumbnailUrl: stillThumbnailUrl(input.thumbnailUrl) || undefined,
  });
  const item = res.item as Partial<QueueItem>;
  if (!res.success || !item.download_id) {
    throw new Error('Could not add to the queue (already downloaded or completed?)');
  }
  const downloadId = item.download_id;

  // "Download now" = first in line; the backend worker starts it as soon as
  // a slot is free.
  if (input.startNow) await api.moveToTop(downloadId).catch(() => undefined);
  await refresh().catch(() => undefined);
  return { duplicate: res.duplicate, downloadId };
}
