/**
 * Queue runner against an in-memory fake of the LoRA Manager endpoints it
 * uses. Response shapes and status codes follow the real handlers in
 * comfyui-lora-manager (py/routes/handlers/model_handlers.py,
 * py/services/download_queue_service.py).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

type Row = Record<string, unknown> & { download_id: string; status: string; model_id: number | null };
type StartMode = 'hang' | 'text500' | 'validation400' | 'rate_limited';

function fakeBackend(startMode: StartMode) {
  const queue: Row[] = [];
  const calls: Array<{ path: string; params: Record<string, string> }> = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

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
        });
      case '/downloads/queue/add': {
        const modelId = Number(params.model_id);
        const versionId = params.model_version_id ? Number(params.model_version_id) : null;
        const dup = queue.find((r) => r.model_id === modelId && (versionId === null || r.model_version_id === versionId));
        if (dup) return json({ success: true, queued: false, duplicate: true, reason: 'already_queued', item: dup });
        const item: Row = {
          download_id: params.download_id ?? 'generated',
          model_id: modelId,
          model_version_id: versionId,
          model_name: params.model_name ?? '',
          version_name: params.version_name ?? '',
          thumbnail_url: '',
          source: null,
          file_params: null,
          status: 'queued',
          priority: 0,
          error: null,
          added_at: Date.now() / 1000,
        };
        queue.push(item);
        return json({ success: true, queued: true, duplicate: false, reason: null, item });
      }
      case '/downloads/queue/move-to-top':
      case '/downloads/queue/move-to-end':
        return json({ success: !!row });
      case '/downloads/queue/complete':
        if (!row) return json({ success: false, error: 'not found' }, 404);
        queue.splice(queue.indexOf(row), 1);
        return json({ success: true, item: row });
      case '/download-model-get':
        if (!params.model_id) return new Response("Missing required parameter: Please provide 'model_id'", { status: 400 });
        switch (startMode) {
          case 'hang':
            if (row) row.status = 'downloading';
            return new Promise<Response>(() => undefined);
          case 'text500':
            return new Response('boom', { status: 500 });
          case 'validation400':
            return json({ success: false, error: 'Invalid model version' }, 400);
          case 'rate_limited':
            if (row) row.error = 'Download rate limited, retry after 120s';
            return json({ success: false, reason: 'rate_limited', retry_after: 120, error: 'rate limited' }, 429);
        }
    }
    return json({ success: false, error: `unexpected ${path}` }, 404);
  };

  const addQueued = (n: number) => {
    for (let i = 1; i <= n; i++) {
      queue.push({ download_id: `d${i}`, model_id: 100 + i, model_version_id: 200 + i, status: 'queued', error: null, source: null, file_params: null });
    }
  };

  return { queue, calls, fetchImpl, addQueued };
}

async function setup(startMode: StartMode, settings: Record<string, unknown> = {}) {
  fakeBrowser.reset();
  vi.resetModules();
  const backend = fakeBackend(startMode);
  vi.stubGlobal('fetch', vi.fn(backend.fetchImpl));
  await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188', maxConcurrent: 2, ...settings } });
  const runner = await import('@/background/queue-runner');
  return { ...backend, runner };
}

type Call = { path: string; params: Record<string, string> };
const starts = (calls: Call[]) => calls.filter((c) => c.path === '/download-model-get');
const completes = (calls: Call[]) => calls.filter((c) => c.path === '/downloads/queue/complete');

describe('queue runner', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('starts queued rows up to maxConcurrent, with the row download_id and default paths', async () => {
    const { calls, addQueued, runner } = await setup('hang');
    addQueued(3);
    await runner.refresh();
    await vi.waitFor(() => expect(starts(calls)).toHaveLength(2));
    expect(starts(calls)[0]!.params).toMatchObject({ download_id: 'd1', model_id: '101', model_version_id: '201', use_default_paths: 'true' });

    // A second tick must not start the same rows again.
    await runner.refresh();
    await new Promise((r) => setTimeout(r, 20));
    expect(starts(calls)).toHaveLength(2);
  });

  it('does not start anything while the queue is paused', async () => {
    const { calls, addQueued, runner } = await setup('hang', { queuePaused: true });
    addQueued(1);
    await runner.refresh();
    await new Promise((r) => setTimeout(r, 20));
    expect(starts(calls)).toHaveLength(0);
  });

  it('enqueue with startNow adds the row and starts it immediately', async () => {
    const { calls, runner } = await setup('hang');
    const res = await runner.enqueue({ modelId: 5, versionId: 6, modelName: 'M', startNow: true });
    expect(res.duplicate).toBe(false);
    await vi.waitFor(() => expect(starts(calls)).toHaveLength(1));
    expect(starts(calls)[0]!.params.download_id).toBe(res.downloadId);
  });

  it('closes the row when the start fails with a JSON validation error', async () => {
    const { calls, queue, addQueued, runner } = await setup('validation400');
    addQueued(1);
    await runner.refresh();
    await vi.waitFor(() => expect(completes(calls)).toHaveLength(1));
    expect(completes(calls)[0]!.params).toMatchObject({ download_id: 'd1', status: 'failed', error: 'Invalid model version' });
    expect(queue).toHaveLength(0);
  });

  it('closes the row when the start fails with a plain-text HTTP error', async () => {
    const { calls, queue, addQueued, runner } = await setup('text500');
    addQueued(1);
    await runner.refresh();
    await vi.waitFor(() => expect(completes(calls)).toHaveLength(1));
    expect(completes(calls)[0]!.params).toMatchObject({ download_id: 'd1', status: 'failed' });
    expect(queue).toHaveLength(0);
  });

  it('backs off on rate_limited without failing the row', async () => {
    const { calls, queue, addQueued, runner } = await setup('rate_limited');
    addQueued(1);
    await runner.refresh();
    await vi.waitFor(async () => {
      const v = await fakeBrowser.storage.session.get('rateLimitedUntil');
      expect(v.rateLimitedUntil).toBeGreaterThan(Date.now());
    });
    expect(completes(calls)).toHaveLength(0);
    expect(queue).toHaveLength(1);

    await runner.refresh();
    await new Promise((r) => setTimeout(r, 20));
    expect(starts(calls)).toHaveLength(1);
  });
});
