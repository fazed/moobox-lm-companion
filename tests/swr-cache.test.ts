import { describe, expect, it, vi } from 'vitest';
import { SwrCache, withRetry, type CacheEntry, type CacheStore } from '@/lib/swr-cache';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function memoryStore<T>(): CacheStore<T> & { data: Map<number, CacheEntry<T>> } {
  const data = new Map<number, CacheEntry<T>>();
  return {
    data,
    load: async (k) => data.get(k),
    save: async (k, e) => void data.set(k, e),
  };
}

function setup(fetch: (key: number) => Promise<string>, store?: CacheStore<string>) {
  let now = 1_000_000;
  const fetchMock = vi.fn(fetch);
  const cache = new SwrCache<string>({ fetch: fetchMock, freshMs: 1000, errorRetryMs: 100, store, now: () => now });
  return { cache, fetchMock, advance: (ms: number) => (now += ms) };
}

describe('SwrCache', () => {
  it('serves fresh values from memory without refetching', async () => {
    const { cache, fetchMock } = setup(async (k) => `v${k}`);
    expect(await cache.get(1, true)).toEqual({ value: 'v1', error: undefined, stale: false, pending: false });
    expect(await cache.get(1, true)).toMatchObject({ value: 'v1', stale: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not wait for a missing value without `wait`', async () => {
    const d = deferred<string>();
    const { cache, fetchMock } = setup(() => d.promise);
    expect(await cache.get(1, false)).toEqual({ value: undefined, error: undefined, stale: false, pending: true });
    d.resolve('late');
    await vi.waitFor(async () => expect(await cache.get(1, false)).toMatchObject({ value: 'late', pending: false }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('de-duplicates concurrent fetches for the same key', async () => {
    const d = deferred<string>();
    const { cache, fetchMock } = setup(() => d.promise);
    const a = cache.get(7, true);
    const b = cache.get(7, true);
    await cache.get(7, false);
    d.resolve('x');
    expect((await a).value).toBe('x');
    expect((await b).value).toBe('x');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns a stale value at once and revalidates in the background', async () => {
    let n = 0;
    const { cache, fetchMock, advance } = setup(async () => `v${++n}`);
    await cache.get(1, true);
    advance(1500);
    expect(await cache.get(1, true)).toEqual({ value: 'v1', error: undefined, stale: true, pending: true });
    await vi.waitFor(async () => expect((await cache.get(1, true)).value).toBe('v2'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('caches errors briefly and keeps the last good value', async () => {
    let fail = false;
    const { cache, fetchMock, advance } = setup(async () => {
      if (fail) throw new Error('rate limited');
      return 'good';
    });
    await cache.get(1, true);
    fail = true;
    advance(1500);
    await cache.refresh(1);
    // Within the error window: no new request, last value kept.
    expect(await cache.get(1, true)).toMatchObject({ value: 'good', error: 'rate limited', stale: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    advance(150);
    fail = false;
    await cache.get(1, true);
    await vi.waitFor(async () => expect(await cache.get(1, true)).toMatchObject({ value: 'good', error: undefined }));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('waits for a retry after the error window when nothing is cached', async () => {
    let calls = 0;
    const { cache, advance } = setup(async () => {
      if (++calls === 1) throw new Error('down');
      return 'ok';
    });
    expect(await cache.get(1, true)).toMatchObject({ value: undefined, error: 'down', pending: false });
    expect(await cache.get(1, true)).toMatchObject({ error: 'down' });
    advance(150);
    expect(await cache.get(1, true)).toMatchObject({ value: 'ok', error: undefined, pending: false });
  });

  it('reads and writes the persistent store (survives a new instance)', async () => {
    const store = memoryStore<string>();
    const first = setup(async () => 'persisted', store);
    await first.cache.get(3, true);
    expect(store.data.get(3)?.value).toBe('persisted');
    const second = setup(async () => 'refetched', store);
    expect(await second.cache.get(3, true)).toMatchObject({ value: 'persisted', stale: false });
    expect(second.fetchMock).not.toHaveBeenCalled();
  });

  it('markStale keeps the value but refreshes on the next lookup', async () => {
    let n = 0;
    const { cache, fetchMock } = setup(async () => `v${++n}`);
    await cache.get(1, true);
    cache.markStale(1);
    expect(await cache.get(1, true)).toMatchObject({ value: 'v1', stale: true, pending: true });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

describe('withRetry', () => {
  const sleep = vi.fn(async () => undefined);

  it('retries with exponential backoff and returns the first success', async () => {
    sleep.mockClear();
    let n = 0;
    const res = await withRetry(
      async () => {
        if (++n < 3) throw new Error('flaky');
        return n;
      },
      { retries: 2, baseMs: 100, sleep },
    );
    expect(res).toBe(3);
    expect(sleep.mock.calls).toEqual([[100], [300]]);
  });

  it('gives up after the last retry or on a non-retryable error', async () => {
    sleep.mockClear();
    await expect(withRetry(async () => Promise.reject(new Error('x')), { retries: 1, baseMs: 1, sleep })).rejects.toThrow('x');
    expect(sleep).toHaveBeenCalledTimes(1);
    sleep.mockClear();
    const fn = vi.fn(async () => Promise.reject(new Error('404')));
    await expect(withRetry(fn, { retries: 3, baseMs: 1, sleep, shouldRetry: () => false })).rejects.toThrow('404');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
