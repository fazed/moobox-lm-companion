/**
 * Compatibility with the current LoRA Manager fork (queue worker, pause-all,
 * destination column, version-list cache, 429 with retryAfter). Payloads are
 * copied from the live backend's read-only GETs and from the handlers in
 * py/routes/handlers/{model,misc}_handlers.py and
 * py/services/download_queue_worker.py.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { LmApi, LmApiError, retryAfterMsOf } from '@/lib/api';
import { classifyError, kindForStatus } from '@/lib/error-kind';
import { connectionStatusLine, describeFailure, queueStatsLine, rateLimitSeconds, statusIndicator, workerNotices } from '@/lib/popup-state';
import { SwrCache } from '@/lib/swr-cache';
import type { QueueItem, QueueWorkerState } from '@/lib/types';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Live /api/lm/downloads/queue payload (empty queue, worker idle). */
const LIVE_QUEUE = {
  success: true,
  queue: [],
  stats: { queued: 0, downloading: 0, paused: 0, completed: 0, failed: 0, canceled: 0 },
  queue_worker: true,
  worker: {
    loop_running: true,
    paused: false,
    max_concurrent: 4,
    active: 0,
    rate_limited: false,
    rate_limited_until: null,
    retry_after: 0,
    rate_limit_error: null,
  },
};

const worker = (patch: Partial<QueueWorkerState> = {}): QueueWorkerState => ({ ...LIVE_QUEUE.worker, ...patch });

describe('error classification of HTTP 429', () => {
  it('is its own kind, not a server error', () => {
    expect(kindForStatus(429)).toBe('rate-limited');
    expect(classifyError(new LmApiError('HTTP 429: Rate limited', 429)).kind).toBe('rate-limited');
    expect(classifyError({ error: 'x', status: 429 }).kind).toBe('rate-limited');
  });

  it('reads as "connected, but rate limited" in the popup and options page', () => {
    const failure = classifyError(new LmApiError('HTTP 429: Rate limited by Civitai', 429));
    expect(statusIndicator({ phase: 'failed', backendUrl: 'u', failure, healthOk: true }).cls).toBe('warn');
    const view = describeFailure(failure, 'http://127.0.0.1:8188');
    expect(view.tone).toBe('warn');
    expect(view.heading).toMatch(/rate limiting/);
    expect(view.detail).toBe('Rate limited by Civitai');
    const line = connectionStatusLine(
      { ok: true, value: { ok: false, backendUrl: 'http://x', error: 'HTTP 429: x', errorKind: 'rate-limited', status: 429 } },
      'http://x',
    );
    expect(line.cls).toBe('warn');
  });
});

describe('model-versions-status against the fork', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('keeps retryAfter of a 429 on the error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false, error: 'Rate limited', cached: false, retryAfter: 42.5 }, 429)));
    const err = await new LmApi('http://127.0.0.1:8188').modelVersionsStatus(1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LmApiError);
    expect(err).toMatchObject({ status: 429, kind: 'rate-limited', retryAfterMs: 42_500 });
  });

  it('parses retryAfter defensively', () => {
    expect(retryAfterMsOf({ retryAfter: 3 })).toBe(3000);
    expect(retryAfterMsOf({ retryAfter: '2' })).toBe(2000);
    expect(retryAfterMsOf({ retryAfter: -1 })).toBeUndefined();
    expect(retryAfterMsOf({})).toBeUndefined();
    expect(retryAfterMsOf(null)).toBeUndefined();
  });

  it('sends refresh=1 only when asked', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (urls.push(String(u)), json({ success: true, versions: [] }))));
    const api = new LmApi('http://127.0.0.1:8188');
    await api.modelVersionsStatus(5);
    await api.modelVersionsStatus(5, { refresh: true });
    expect(new URL(urls[0]!).searchParams.has('refresh')).toBe(false);
    expect(new URL(urls[1]!).searchParams.get('refresh')).toBe('1');
  });

  it('accepts the cache fields of the fork (cached/stale/source)', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/model-versions-status')) {
          return json({
            success: true,
            modelId: 2670968,
            modelName: '2.5D anime aesthetic',
            modelType: 'lora',
            supported: true,
            cached: true,
            stale: true,
            source: 'cache',
            versions: [{ id: 2999153, name: 'v1.0', thumbnailUrl: null, inLibrary: true, hasBeenDownloaded: true }],
          });
        }
        if (path.endsWith('/check-models-exist')) {
          return json({
            success: true,
            results: [
              {
                modelId: 2670968,
                modelType: 'lora',
                versions: [{ versionId: 2999153, name: 'v1.0', fileName: 'x', hasBeenDownloaded: true }],
                downloadedVersionIds: [],
              },
            ],
          });
        }
        return json(LIVE_QUEUE);
      }),
    );
    await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188' } });
    const cache = await import('@/background/status-cache');
    const st = await cache.modelStatus(2670968, { wait: true });
    expect(st.versions).toEqual([{ id: 2999153, name: 'v1.0', thumbnailUrl: null, inLibrary: true, hasBeenDownloaded: true }]);
    expect(st.libraryVersionIds).toEqual([2999153]);
  });

  it('does not retry a 429 at once and waits for retryAfter before asking again', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/model-versions-status')) {
          calls++;
          return json({ success: false, error: 'Rate limited', cached: false, retryAfter: 120 }, 429);
        }
        if (path.endsWith('/check-models-exist')) return json({ success: true, results: [] });
        return json(LIVE_QUEUE);
      }),
    );
    await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188' } });
    const cache = await import('@/background/status-cache');
    const first = await cache.modelStatus(9, { wait: true });
    expect(first.error).toMatch(/429/);
    expect(calls).toBe(1);
    const stored = await fakeBrowser.storage.session.get('lm-versions:9');
    expect(stored['lm-versions:9']).toMatchObject({ retryMs: 120_000 });
    await cache.modelStatus(9, { wait: true });
    expect(calls).toBe(1);
    // Same module instance as status-cache (vi.resetModules above).
    const { LmApiError: Err } = await import('@/lib/api');
    expect(cache.transient(new Err('x', 429))).toBe(false);
    expect(cache.transient(new Err('x', 503))).toBe(true);
    expect(cache.transient(new Err('x', 0))).toBe(true);
  });
});

describe('SwrCache error back-off', () => {
  it('honours a longer retryAfterMs than errorRetryMs', async () => {
    let now = 0;
    let n = 0;
    const cache = new SwrCache<number>({
      fetch: async () => {
        n++;
        throw Object.assign(new Error('rate limited'), { retryAfterMs: 60_000 });
      },
      freshMs: 1000,
      errorRetryMs: 1000,
      now: () => now,
    });
    await cache.get(1, true);
    now = 30_000;
    await cache.get(1, true);
    expect(n).toBe(1);
    now = 61_000;
    await cache.get(1, true);
    expect(n).toBe(2);
  });
});

describe('queue worker state', () => {
  beforeEach(() => vi.restoreAllMocks());

  async function load(body: unknown) {
    fakeBrowser.reset();
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async () => json(body)));
    await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188' } });
    return import('@/background/queue');
  }

  it('reads the live payload as is', async () => {
    const mod = await load(LIVE_QUEUE);
    expect((await mod.refresh()).worker).toEqual(LIVE_QUEUE.worker);
  });

  it('fills missing or mistyped worker fields and drops unknown ones', async () => {
    const mod = await load({ ...LIVE_QUEUE, worker: { paused: true, max_concurrent: '3', future_field: 1 } });
    const w = (await mod.refresh()).worker!;
    expect(w.paused).toBe(true);
    expect(w.max_concurrent).toBe(0);
    expect(w.loop_running).toBe(true);
    expect(w).not.toHaveProperty('future_field');
  });

  it('treats queue_worker without a worker object as an idle worker', async () => {
    const { worker: _omit, ...rest } = LIVE_QUEUE;
    const mod = await load(rest);
    expect((await mod.refresh()).worker).toMatchObject({ paused: false, rate_limited: false });
  });

  it('tolerates queue/history rows with destination and other new columns', async () => {
    const row = {
      download_id: 'd1',
      model_id: 1,
      model_version_id: 2,
      model_name: 'M',
      version_name: 'v',
      thumbnail_url: '',
      source: null,
      file_params: null,
      destination: '{"model_root": "G:/loras", "relative_path": "x", "use_default_paths": false}',
      status: 'queued',
      priority: 0,
      progress: 0,
      bytes_downloaded: 0,
      total_bytes: null,
      bytes_per_second: 0,
      error: null,
      file_path: null,
      added_at: 1,
      started_at: null,
      completed_at: null,
    };
    const mod = await load({ ...LIVE_QUEUE, queue: [row] });
    const res = await mod.refresh();
    expect(res.queue[0]!.destination).toContain('model_root');
  });
});

describe('worker notices in the popup', () => {
  const NOW = 1_700_000_000_000;

  it('shows nothing for an idle worker', () => {
    expect(workerNotices(worker(), 0, NOW)).toEqual([]);
  });

  it('explains a missing worker, a stopped loop and a global pause', () => {
    expect(workerNotices(null, 0, NOW)[0]!.tone).toBe('err');
    expect(workerNotices(worker({ loop_running: false }), 0, NOW)[0]!.text).toMatch(/not running/);
    const paused = workerNotices(worker({ paused: true }), 3, NOW);
    expect(paused).toEqual([{ tone: 'info', text: expect.stringMatching(/3 waiting downloads/) }]);
  });

  it('prefers retry_after (no clock skew) and falls back to rate_limited_until', () => {
    const limited = worker({ rate_limited: true, retry_after: 42, rate_limited_until: NOW / 1000 + 9999, rate_limit_error: '429 Too Many Requests' });
    expect(rateLimitSeconds(limited, NOW)).toBe(42);
    expect(workerNotices(limited, 0, NOW)[0]!.text).toBe(
      'Civitai rate limit (429 Too Many Requests): LoRA Manager starts the next download in about 42 s.',
    );
    expect(rateLimitSeconds(worker({ rate_limited: true, retry_after: 0, rate_limited_until: NOW / 1000 + 10 }), NOW)).toBe(10);
    expect(rateLimitSeconds(worker({ rate_limited: false, retry_after: 0, rate_limited_until: null }), NOW)).toBe(0);
  });

  it('counts active rows from the queue (waiting rows too) and shows the limit', () => {
    const rows = [{ status: 'downloading' }, { status: 'waiting' }, { status: 'queued' }] as QueueItem[];
    const stats = { queued: 1, downloading: 1, paused: 0, completed: 5, failed: 1, canceled: 0 };
    expect(queueStatsLine({ queue: rows, stats, worker: worker() })).toBe('2 of 4 active · 1 waiting · 5 done · 1 failed');
    expect(queueStatsLine({ queue: rows, stats, worker: null })).toBe('2 active · 1 waiting · 5 done · 1 failed');
  });
});

describe('request guard of the fork (HTTP 403 csrf_blocked on state-changing GETs)', () => {
  beforeEach(() => vi.restoreAllMocks());

  /** Guarded routes the extension calls (GUARDED_GET_ROUTES in py/utils/request_guard.py). */
  const GUARDED = new Set([
    '/api/lm/downloads/queue/add',
    '/api/lm/downloads/queue/remove',
    '/api/lm/downloads/queue/move-to-top',
    '/api/lm/downloads/queue/move-to-end',
    '/api/lm/downloads/queue/clear',
    '/api/lm/downloads/queue/pause-all',
    '/api/lm/downloads/queue/resume-all',
    '/api/lm/downloads/queue/complete',
    '/api/lm/downloads/queue/status',
    '/api/lm/downloads/history/clear',
    '/api/lm/downloads/history/delete',
    '/api/lm/downloads/history/retry',
    '/api/lm/downloads/history/retry-all',
    '/api/lm/pause-download',
    '/api/lm/resume-download',
    '/api/lm/cancel-download-get',
  ]);
  const CSRF = {
    success: false,
    error: 'Cross-site request blocked: this endpoint changes state. Same-origin pages and LoRA Manager clients must send the X-LM-Client header.',
    code: 'csrf_blocked',
  };

  /** A fork whose guard rejects every guarded route; reads answer normally. */
  async function guardedBackend() {
    fakeBrowser.reset();
    vi.resetModules();
    const paths: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const path = new URL(String(input)).pathname;
        paths.push(path);
        if (GUARDED.has(path)) return json(CSRF, 403);
        if (path === '/api/lm/downloads/history') return json({ success: true, items: [], total: 0 });
        if (path.startsWith('/api/lm/download-progress/')) return json({ success: true, progress: 5 });
        if (path === '/api/lm/health-check') return json({ status: 'ok' });
        return json({ ...LIVE_QUEUE, queue: [{ download_id: 'd1', model_id: 1, status: 'downloading' }] });
      }),
    );
    await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188' } });
    const mod = await import('@/background/queue');
    const guardedCalls = () => paths.filter((p) => GUARDED.has(p));
    return { mod, paths, guardedCalls };
  }

  it('polling (badge alarm, popup snapshot) only uses unguarded reads', async () => {
    const { mod, guardedCalls, paths } = await guardedBackend();
    await mod.refresh();
    await mod.snapshot();
    expect(paths.length).toBeGreaterThan(0);
    expect(guardedCalls()).toEqual([]);
  });

  it('a blocked queue action fails once with csrf-blocked, without fallback calls', async () => {
    for (const action of ['pause', 'resume', 'cancel', 'remove', 'top', 'end', 'retry', 'delete-history'] as const) {
      const { mod, guardedCalls } = await guardedBackend();
      const err = await mod.queueAction(action, 'd1', 1).catch((e: unknown) => e);
      expect(err, action).toMatchObject({ kind: 'csrf-blocked', status: 403 });
      expect(classifyError(err).kind, action).toBe('csrf-blocked');
      // One request to the guard, no "complete"/"status" fallback afterwards.
      expect(guardedCalls(), action).toHaveLength(1);
    }
  });

  it('pause-all / resume-all surface csrf-blocked', async () => {
    const { mod, guardedCalls } = await guardedBackend();
    await expect(mod.setQueuePaused(true)).rejects.toMatchObject({ kind: 'csrf-blocked' });
    await expect(mod.setQueuePaused(false)).rejects.toMatchObject({ kind: 'csrf-blocked' });
    expect(guardedCalls()).toEqual(['/api/lm/downloads/queue/pause-all', '/api/lm/downloads/queue/resume-all']);
  });

  it('a blocked enqueue does not move to top or retry', async () => {
    const { mod, guardedCalls } = await guardedBackend();
    const err = await mod.enqueue({ modelId: 1, versionId: 2, modelName: 'M', versionName: 'v', thumbnailUrl: 't', startNow: true }).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: 'csrf-blocked' });
    expect(guardedCalls()).toEqual(['/api/lm/downloads/queue/add']);
  });

  it('a blocked batch stops after the first wave and reports every item', async () => {
    const { mod, guardedCalls } = await guardedBackend();
    const items = Array.from({ length: 10 }, (_, i) => ({
      modelId: 1,
      versionId: 100 + i,
      modelName: 'M',
      versionName: `v${i}`,
      thumbnailUrl: 't',
      startNow: false,
    }));
    const results = await mod.enqueueMany(items);
    expect(results).toHaveLength(10);
    for (const r of results) expect(r.error).toMatch(/blocked .*cross-site/i);
    // At most one wave of concurrent requests (3), not one per item.
    expect(guardedCalls().length).toBeLessThanOrEqual(3);
  });

  it('is not retried by the version-list cache', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    const cache = await import('@/background/status-cache');
    const { LmApiError: Err } = await import('@/lib/api');
    expect(cache.transient(new Err('HTTP 403: x', 403, { kind: 'csrf-blocked' }))).toBe(false);
    expect(cache.transient(new Err('HTTP 403: x', 403))).toBe(false);
  });
});
