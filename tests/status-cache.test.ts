/**
 * Card status against a fake backend. Shapes follow check-models-exist in
 * comfyui-lora-manager (py/routes/handlers/misc_handlers.py): models without
 * local files report their download history in `downloadedVersionIds`
 * (backend branch fix/check-models-exist-downloaded-versions).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { cardState } from '@/lib/state';

interface Options {
  library?: Record<number, number[]>;
  history?: Record<number, number[]>;
}

function fakeBackend(opts: Options) {
  const calls: Array<{ path: string; params: Record<string, string> }> = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchImpl = async (input: string | URL) => {
    const url = new URL(String(input));
    const params = Object.fromEntries(url.searchParams);
    const path = url.pathname.replace('/api/lm', '');
    calls.push({ path, params });
    switch (path) {
      case '/downloads/queue':
        return json({ success: true, queue: [], stats: { queued: 0, downloading: 0, paused: 0, completed: 0, failed: 0, canceled: 0 } });
      case '/check-models-exist':
        return json({
          success: true,
          results: params.modelIds!.split(',').map((raw) => {
            const id = Number(raw);
            const versions = (opts.library?.[id] ?? []).map((versionId) => ({ versionId, hasBeenDownloaded: true }));
            return {
              modelId: id,
              modelType: versions.length ? 'lora' : null,
              versions,
              downloadedVersionIds: versions.length ? [] : (opts.history?.[id] ?? []),
            };
          }),
        });
    }
    return json({ success: false, error: `unexpected ${path}` }, 404);
  };

  return { calls, fetchImpl };
}

async function setup(opts: Options) {
  fakeBrowser.reset();
  vi.resetModules();
  const backend = fakeBackend(opts);
  vi.stubGlobal('fetch', vi.fn(backend.fetchImpl));
  await fakeBrowser.storage.local.set({ settings: { backendUrl: 'http://127.0.0.1:8188' } });
  const cache = await import('@/background/status-cache');
  const batches = () => backend.calls.filter((c) => c.path === '/check-models-exist');
  return { cache, batches };
}

describe('cardsStatus', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('derives in-library and downloaded-before from one batch request', async () => {
    const { cache, batches } = await setup({ library: { 1: [10] }, history: { 2: [20, 21] } });
    const res = await cache.cardsStatus([1, 2, 3]);
    expect(res[1]).toEqual({ state: 'in-library' });
    expect(res[2]).toEqual({ state: 'downloaded-before', downloadedVersionIds: [20, 21] });
    expect(res[3]).toEqual({ state: 'none' });
    expect(batches().map((c) => c.params.modelIds)).toEqual(['1,2,3']);
  });

  it('caches lookups until invalidated', async () => {
    const { cache, batches } = await setup({ history: { 2: [20] } });
    await cache.cardsStatus([2]);
    await cache.cardsStatus([2]);
    expect(batches()).toHaveLength(1);
    cache.invalidate(2);
    await cache.cardsStatus([2]);
    expect(batches()).toHaveLength(2);
  });
});

describe('cardState', () => {
  const before = { state: 'downloaded-before' as const, downloadedVersionIds: [20] };

  it('uses the model-level state for cards without a version', () => {
    expect(cardState(before, null)).toBe('downloaded-before');
    expect(cardState(undefined, null)).toBe('none');
    expect(cardState({ state: 'in-library' }, 5)).toBe('in-library');
  });

  it('only shows downloaded-before for the linked version', () => {
    expect(cardState(before, 20)).toBe('downloaded-before');
    expect(cardState(before, 21)).toBe('none');
  });
});
