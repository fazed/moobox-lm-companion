/**
 * Card status against a fake backend. Shapes follow check-models-exist in
 * comfyui-lora-manager (py/routes/handlers/misc_handlers.py): models without
 * local files report their download history in `downloadedVersionIds`
 * (backend branch fix/check-models-exist-downloaded-versions).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ModelStatus } from '@/lib/messages';
import { cardState } from '@/lib/state';

interface Options {
  library?: Record<number, number[]>;
  history?: Record<number, number[]>;
  /** Gate for model-versions-status responses (simulates a slow Civitai). */
  versionsGate?: Promise<void>;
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
      case '/model-versions-status': {
        await opts.versionsGate;
        const id = Number(params.modelId);
        return json({
          success: true,
          modelId: id,
          modelName: `Model ${id}`,
          modelType: 'lora',
          supported: true,
          versions: [{ id: id * 10, name: 'v1', thumbnailUrl: null, inLibrary: false, hasBeenDownloaded: false }],
        });
      }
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
  const versionCalls = () => backend.calls.filter((c) => c.path === '/model-versions-status');
  return { cache, batches, versionCalls };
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

describe('modelStatus', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('answers without the version list while it loads, then shares one request', async () => {
    let open!: () => void;
    const versionsGate = new Promise<void>((r) => (open = r));
    const { cache, versionCalls } = await setup({ library: { 5: [50] }, versionsGate });

    const fast = await cache.modelStatus(5, { wait: false });
    expect(fast).toMatchObject({ versions: [], versionsPending: true, libraryVersionIds: [50] });
    expect(fast.error).toBeUndefined();

    const waiting = [cache.modelStatus(5, { wait: true }), cache.modelStatus(5, { wait: true })];
    open();
    const [a, b] = (await Promise.all(waiting)) as [ModelStatus, ModelStatus];
    expect(a.versions.map((v) => v.id)).toEqual([50]);
    expect(a.versions[0]!.inLibrary).toBe(true);
    expect(b.versionsPending).toBeUndefined();
    expect(versionCalls()).toHaveLength(1);
  });

  it('persists the version list in session storage across worker restarts', async () => {
    const { cache } = await setup({});
    await cache.modelStatus(6, { wait: true });
    const stored = await fakeBrowser.storage.session.get('lm-versions:6');
    expect(stored['lm-versions:6']).toMatchObject({ value: { modelId: 6 } });

    // New module instance = restarted service worker; storage is kept.
    vi.resetModules();
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      calls.push(new URL(String(input)).pathname);
      return new Response(JSON.stringify({ success: true, results: [], queue: [], stats: {} }), { status: 200 });
    }));
    const restarted = await import('@/background/status-cache');
    const res = await restarted.modelStatus(6, { wait: false });
    expect(res.versions.map((v) => v.id)).toEqual([60]);
    expect(calls).not.toContain('/api/lm/model-versions-status');
  });
});

describe('versionList (queue metadata fill)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('returns the list, sharing the fetch with model-status', async () => {
    const { cache, versionCalls } = await setup({});
    const [list] = await Promise.all([cache.versionList(7), cache.modelStatus(7, { wait: true })]);
    expect(list).toMatchObject({ modelId: 7, modelName: 'Model 7', versions: [{ id: 70 }] });
    expect(versionCalls()).toHaveLength(1);
  });

  it('gives up after the wait time while the list is still loading', async () => {
    const { cache } = await setup({ versionsGate: new Promise<void>(() => undefined) });
    expect(await cache.versionList(8, 20)).toBeUndefined();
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
