/**
 * Queue client against an in-memory fake of the LoRA Manager endpoints it
 * uses. Response shapes follow the real handlers in comfyui-lora-manager
 * (py/routes/handlers/model_handlers.py, fork with the queue worker).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { lmPageUrl } from '@/lib/lm-links';

type Row = Record<string, unknown> & { download_id: string; status: string; model_id: number | null };

function fakeBackend(opts: { worker: boolean }) {
  const queue: Row[] = [];
  const calls: Array<{ path: string; params: Record<string, string> }> = [];
  let paused = false;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const workerState = () => ({
    loop_running: true,
    paused,
    max_concurrent: 2,
    active: 0,
    rate_limited: false,
    rate_limited_until: null,
    retry_after: 0,
    rate_limit_error: null,
  });

  const fetchImpl = async (input: string | URL) => {
    const url = new URL(String(input));
    const params = Object.fromEntries(url.searchParams);
    const path = url.pathname.replace('/api/lm', '');
    calls.push({ path, params });
    const row = queue.find((r) => r.download_id === params.download_id);

    switch (path) {
      case '/downloads/queue':
        return json({
          success: true,
          queue,
          stats: { queued: queue.length, downloading: 0, paused: 0, completed: 0, failed: 0, canceled: 0 },
          ...(opts.worker ? { queue_worker: true, worker: workerState() } : {}),
        });
      case '/downloads/history':
        return json({ success: true, items: [], total: 0 });
      case '/downloads/queue/add': {
        if (params.model_id === '999') return json({ success: false, queued: false, duplicate: false, item: {} });
        const item: Row = {
          model_name: params.model_name,
          version_name: params.version_name,
          thumbnail_url: params.thumbnail_url,
          download_id: params.download_id ?? 'generated',
          model_id: Number(params.model_id),
          model_version_id: params.model_version_id ? Number(params.model_version_id) : null,
          status: 'queued',
          priority: 0,
        };
        queue.push(item);
        return json({ success: true, queued: true, duplicate: false, reason: null, item });
      }
      case '/downloads/queue/move-to-top':
        return json({ success: !!row });
      case '/downloads/queue/pause-all':
        if (!opts.worker) break;
        paused = true;
        return json({ success: true, worker: workerState() });
      case '/downloads/queue/resume-all':
        if (!opts.worker) break;
        paused = false;
        return json({ success: true, worker: workerState() });
      case '/resume-download':
        return json({ success: false, error: 'Download task not found' }, 400);
      case '/downloads/queue/status':
        if (!row) return json({ success: false, error: 'Download not found in queue' });
        row.status = params.status!;
        return json({ success: true });
    }
    return json({ success: false, error: `unexpected ${path}` }, 404);
  };

  return { queue, calls, fetchImpl };
}

async function setup(worker = true) {
  fakeBrowser.reset();
  vi.resetModules();
  const backend = fakeBackend({ worker });
  vi.stubGlobal('fetch', vi.fn(backend.fetchImpl));
  await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188' } });
  const mod = await import('@/background/queue');
  return { ...backend, mod };
}

type Call = { path: string; params: Record<string, string> };
const starts = (calls: Call[]) => calls.filter((c) => c.path === '/download-model-get');

describe('queue client (backend worker)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('never starts downloads itself', async () => {
    const { calls, queue, mod } = await setup();
    queue.push({ download_id: 'd1', model_id: 1, status: 'queued' });
    await mod.refresh();
    await mod.snapshot();
    expect(starts(calls)).toHaveLength(0);
  });

  it('reports the worker state, or null without the capability flag', async () => {
    const withWorker = await setup(true);
    expect((await withWorker.mod.snapshot()).worker?.paused).toBe(false);

    const without = await setup(false);
    expect((await without.mod.snapshot()).worker).toBeNull();
  });

  it('maps pause/resume of the queue to pause-all / resume-all', async () => {
    const { calls, mod } = await setup();
    await mod.setQueuePaused(true);
    expect((await mod.snapshot()).worker?.paused).toBe(true);
    await mod.setQueuePaused(false);
    expect((await mod.snapshot()).worker?.paused).toBe(false);
    expect(calls.map((c) => c.path)).toEqual(
      expect.arrayContaining(['/downloads/queue/pause-all', '/downloads/queue/resume-all']),
    );
  });

  it('fails clearly when pausing against a backend without the worker', async () => {
    const { mod } = await setup(false);
    await expect(mod.setQueuePaused(true)).rejects.toThrow();
  });

  it('enqueue with startNow moves the row to the top instead of starting it', async () => {
    const { calls, mod } = await setup();
    const res = await mod.enqueue({ modelId: 5, versionId: 6, modelName: 'M', startNow: true });
    expect(res.duplicate).toBe(false);
    const top = calls.filter((c) => c.path === '/downloads/queue/move-to-top');
    expect(top).toHaveLength(1);
    expect(top[0]!.params.download_id).toBe(res.downloadId);
    expect(starts(calls)).toHaveLength(0);
  });

  it('enqueueMany adds every item, isolates failures and refreshes the queue once', async () => {
    const { calls, queue, mod } = await setup();
    const results = await mod.enqueueMany([
      { modelId: 1, versionId: 11, thumbnailUrl: 't', modelName: 'M', versionName: 'v', startNow: false },
      { modelId: 999, versionId: 1, thumbnailUrl: 't', modelName: 'M', versionName: 'v', startNow: false },
      { modelId: 1, versionId: 12, thumbnailUrl: 't', modelName: 'M', versionName: 'v', startNow: false },
    ]);
    expect(results[0]).toMatchObject({ duplicate: false });
    expect(results[1]!.error).toMatch(/Could not add/);
    expect(results[2]).toMatchObject({ duplicate: false });
    expect(queue.map((r) => r.model_version_id).sort()).toEqual([11, 12]);
    expect(calls.filter((c) => c.path === '/downloads/queue')).toHaveLength(1);
  });

  it('fills a missing thumbnail and names from the version lookup', async () => {
    const { queue, mod } = await setup();
    mod.setVersionLookup(async () => ({
      modelId: 1,
      modelName: 'Model',
      modelType: 'lora',
      supported: true,
      versions: [{ id: 11, name: 'v11', thumbnailUrl: 'https://image.civitai.com/x/y/z.jpeg', inLibrary: false, hasBeenDownloaded: false }],
    }));
    await mod.enqueue({ modelId: 1, versionId: 11, startNow: false });
    expect(queue[0]).toMatchObject({
      model_name: 'Model',
      version_name: 'v11',
      thumbnail_url: 'https://image.civitai.com/x/y/z.jpeg',
    });
  });

  it('queues without metadata when the version lookup fails', async () => {
    const { queue, mod } = await setup();
    mod.setVersionLookup(async () => {
      throw new Error('slow');
    });
    await mod.enqueue({ modelId: 1, versionId: 11, startNow: false });
    expect(queue).toHaveLength(1);
    expect(queue[0]!.thumbnail_url).toBeUndefined();
  });

  it('rejects a queue response without stats as bad-response', async () => {
    const { mod } = await setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ success: true, queue: 'nope' }), { status: 200 })),
    );
    await expect(mod.snapshot()).rejects.toMatchObject({ kind: 'bad-response', endpoint: '/api/lm/downloads/queue' });
  });

  it('resume of a lost task puts the row back in line for the worker', async () => {
    const { queue, mod } = await setup();
    queue.push({ download_id: 'd1', model_id: 1, status: 'paused' });
    await mod.queueAction('resume', 'd1');
    expect(queue[0]!.status).toBe('queued');
  });
});

describe('LoRA Manager links', () => {
  it('opens the LoRAs page on the configured backend', () => {
    expect(lmPageUrl('http://127.0.0.1:8188')).toBe('http://127.0.0.1:8188/loras');
    expect(lmPageUrl('https://lm.example:9000/')).toBe('https://lm.example:9000/loras');
  });
});
