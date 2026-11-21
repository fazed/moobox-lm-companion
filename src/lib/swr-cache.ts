/**
 * Small stale-while-revalidate cache keyed by number (model id), with
 * de-duplicated in-flight fetches, negative caching of errors and an optional
 * persistent store (the background uses browser.storage.session so entries
 * survive service-worker restarts). Pure apart from the injected fetcher,
 * store and clock, so it is unit tested directly.
 */

export interface CacheEntry<T> {
  /** Time of the last fetch attempt that produced this entry. */
  at: number;
  /** Last good value (kept when a later refresh fails). */
  value?: T;
  /** Error of the last refresh, if it failed. */
  error?: string;
  /**
   * The failure asked for a longer pause than errorRetryMs (e.g. a 429 with
   * `retryAfter`): do not refresh again before this many ms.
   */
  retryMs?: number;
}

export interface CacheStore<T> {
  load(key: number): Promise<CacheEntry<T> | undefined>;
  save(key: number, entry: CacheEntry<T>): Promise<void>;
}

export interface Lookup<T> {
  value?: T;
  error?: string;
  /** The value is older than the fresh TTL (a refresh is running). */
  stale: boolean;
  /** A refresh is still running; a later lookup may return newer data. */
  pending: boolean;
}

export interface SwrOptions<T> {
  fetch: (key: number) => Promise<T>;
  /** Values younger than this are served without refreshing. */
  freshMs: number;
  /** A failed refresh is retried after this long at the earliest. */
  errorRetryMs: number;
  store?: CacheStore<T>;
  now?: () => number;
}

export class SwrCache<T> {
  private mem = new Map<number, CacheEntry<T>>();
  private inflight = new Map<number, Promise<CacheEntry<T>>>();
  private readonly now: () => number;

  constructor(private readonly opts: SwrOptions<T>) {
    this.now = opts.now ?? Date.now;
  }

  private async entry(key: number): Promise<CacheEntry<T> | undefined> {
    const hit = this.mem.get(key);
    if (hit) return hit;
    const stored = await this.opts.store?.load(key).catch(() => undefined);
    // A refresh may have finished while the store was read.
    if (stored && !this.mem.has(key)) this.mem.set(key, stored);
    return this.mem.get(key);
  }

  private isFresh(e: CacheEntry<T>): boolean {
    const age = this.now() - e.at;
    return e.error !== undefined ? age < Math.max(this.opts.errorRetryMs, e.retryMs ?? 0) : age < this.opts.freshMs;
  }

  /** Fetch now (joining a running fetch for the same key). Never rejects. */
  refresh(key: number): Promise<CacheEntry<T>> {
    const running = this.inflight.get(key);
    if (running) return running;
    const p = (async () => {
      let next: CacheEntry<T>;
      try {
        next = { at: this.now(), value: await this.opts.fetch(key) };
      } catch (err) {
        const prev = this.mem.get(key);
        next = { at: this.now(), value: prev?.value, error: err instanceof Error ? err.message : String(err) };
        const retryMs = (err as { retryAfterMs?: unknown } | null)?.retryAfterMs;
        if (typeof retryMs === 'number' && retryMs > 0) next.retryMs = retryMs;
      }
      this.mem.set(key, next);
      await this.opts.store?.save(key, next).catch(() => undefined);
      return next;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /**
   * Cached value; refreshes in the background when stale or missing.
   * With `wait`, a missing value (or one whose error window has passed) is
   * awaited instead; a stale value is still returned at once.
   */
  async get(key: number, wait: boolean): Promise<Lookup<T>> {
    const e = await this.entry(key);
    if (e && this.isFresh(e)) return { value: e.value, error: e.error, stale: false, pending: this.inflight.has(key) };
    const p = this.refresh(key);
    if (!wait || e?.value !== undefined) {
      return { value: e?.value, error: e?.error, stale: e?.value !== undefined, pending: true };
    }
    const r = await p;
    return { value: r.value, error: r.error, stale: false, pending: false };
  }

  /** Keep the value but refresh it on the next lookup. */
  markStale(key: number): void {
    const e = this.mem.get(key);
    if (e) this.mem.set(key, { ...e, at: 0 });
  }
}

export interface RetryOptions {
  retries: number;
  /** Delay before retry n (0-based) is baseMs * 3^n. */
  baseMs: number;
  shouldRetry?: (err: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
}

/** Run `fn`, retrying failures with exponential backoff. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= opts.retries || (opts.shouldRetry && !opts.shouldRetry(err))) throw err;
      await sleep(opts.baseMs * 3 ** attempt);
    }
  }
}
