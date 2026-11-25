/**
 * Thin client for the LoRA Manager backend. Only GET endpoints are used:
 * ComfyUI's origin check rejects extension POSTs, and the backend exposes
 * GET aliases for everything the companion extension needs.
 *
 * Requests deliberately carry no custom headers (no `X-LM-Client`): the
 * backend's request guard already accepts the extension's own requests
 * (extension-scheme `Origin`, or `Sec-Fetch-Site: none`), and a custom header
 * could trigger a CORS preflight that ComfyUI does not answer. Pinned by
 * tests/request-guard.test.ts.
 */
import type {
  DownloadProgress,
  HistoryItem,
  LibraryListItem,
  ModelExistResult,
  ModelVersionsStatus,
  QueueItem,
  QueueStats,
  QueueWorkerState,
} from './types';

import {
  CSRF_BLOCKED_MESSAGE,
  hostFromNotAllowedError,
  hostNotAllowedMessage,
  isCsrfBlockedBody,
  isHostNotAllowedBody,
  kindForStatus,
  type ErrorKind,
} from './error-kind';

type Params = Record<string, string | number | boolean | null | undefined>;

/**
 * Backend failure. `status` 0 means no answer at all; `kind` classifies the
 * failure for the UI (see error-kind.ts); `endpoint` is the API path.
 */
export class LmApiError extends Error {
  readonly kind: ErrorKind;
  readonly endpoint?: string;
  /** From a 429 body's `retryAfter` (seconds): wait this long before asking again. */
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    readonly status: number,
    opts: { kind?: ErrorKind; endpoint?: string; retryAfterMs?: number } = {},
  ) {
    super(message);
    this.name = 'LmApiError';
    this.kind = opts.kind ?? kindForStatus(status);
    this.endpoint = opts.endpoint;
    if (opts.retryAfterMs !== undefined) this.retryAfterMs = opts.retryAfterMs;
  }
}

/** `retryAfter` (seconds, number) of an error body, in ms; undefined when absent or invalid. */
export function retryAfterMsOf(body: unknown): number | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const raw = (body as { retryAfter?: unknown; retry_after?: unknown }).retryAfter ?? (body as { retry_after?: unknown }).retry_after;
  const secs = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isFinite(secs) && secs > 0 ? Math.round(secs * 1000) : undefined;
}

/** Result of probing `<backend>/lm-ui/`: served, definitely missing, or unknown (no answer). */
export type ModernUiProbe = 'available' | 'missing' | 'unknown';

const DEFAULT_TIMEOUT_MS = 10_000;

export class LmApi {
  constructor(readonly baseUrl: string) {}

  private url(path: string, params?: Params): string {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  /**
   * GET and parse JSON. With `acceptErrorBody`, a JSON error body is returned
   * instead of thrown (used where the backend reports business outcomes with
   * non-2xx codes, e.g. 429 rate_limited on download start).
   */
  private async get<T>(
    path: string,
    params?: Params,
    opts: { timeoutMs?: number | null; acceptErrorBody?: boolean } = {},
  ): Promise<T> {
    const timeoutMs = opts.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : opts.timeoutMs;
    let res: Response;
    try {
      res = await fetch(this.url(path, params), {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
      });
    } catch (err) {
      const reason = err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'unreachable';
      throw new LmApiError(`Backend ${reason} (${this.baseUrl})`, 0, { kind: 'unreachable', endpoint: path });
    }

    const text = await res.text();
    let body: unknown = undefined;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      /* non-JSON (plain text error or HTML) */
    }

    if (!res.ok) {
      // LoRA Manager's request guard (state-changing GET routes): always an
      // error, also where other error bodies are returned to the caller.
      if (res.status === 403 && isCsrfBlockedBody(body)) {
        throw new LmApiError(CSRF_BLOCKED_MESSAGE, 403, { kind: 'csrf-blocked', endpoint: path });
      }
      // LoRA Manager's Host check (anti DNS-rebinding, every LM route): the
      // configured hostname is not allowed; same treatment as csrf_blocked.
      if (res.status === 403 && isHostNotAllowedBody(body)) {
        const host = hostFromNotAllowedError((body as { error?: unknown }).error);
        throw new LmApiError(hostNotAllowedMessage(host), 403, { kind: 'host-not-allowed', endpoint: path });
      }
      if (opts.acceptErrorBody && body && typeof body === 'object') return body as T;
      if (res.status === 403) {
        throw new LmApiError(
          'HTTP 403: ComfyUI rejected the request (origin check). See README: --enable-cors-header.',
          403,
          { endpoint: path },
        );
      }
      const msg =
        (body && typeof body === 'object' && 'error' in body && String((body as { error: unknown }).error)) ||
        text.slice(0, 200) ||
        res.statusText;
      throw new LmApiError(`HTTP ${res.status}: ${msg}`, res.status, {
        endpoint: path,
        retryAfterMs: res.status === 429 ? retryAfterMsOf(body) : undefined,
      });
    }
    if (body === undefined || body === null || typeof body !== 'object') {
      throw new LmApiError(`Unexpected response from ${path} (not a JSON object)`, res.status, {
        kind: 'bad-response',
        endpoint: path,
      });
    }
    return body as T;
  }

  // --- status -------------------------------------------------------------

  healthCheck(): Promise<{ status: string }> {
    return this.get('/api/lm/health-check', undefined, { timeoutMs: 4000 });
  }

  /**
   * Does the backend serve the modern web UI at /lm-ui/? Read-only GET of
   * the SPA's index (about 2 KB of HTML). 200 + HTML = available; 404 (older
   * backend) or 503 (UI not built) = missing; no answer = unknown.
   */
  async probeModernUi(timeoutMs = 4000): Promise<ModernUiProbe> {
    let res: Response;
    try {
      res = await fetch(this.url('/lm-ui/'), {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return 'unknown';
    }
    // Do not keep the body around; only status and type matter.
    void res.body?.cancel().catch(() => undefined);
    if (res.ok) return /text\/html/i.test(res.headers.get('content-type') ?? '') ? 'available' : 'missing';
    if (res.status === 404 || res.status === 405 || res.status === 503) return 'missing';
    return 'unknown';
  }

  /**
   * Remote version list (from Civitai via backend) with library flags. The
   * fork caches it on the backend (`cached`/`stale`/`source` in the answer);
   * older backends ask Civitai on every call. `refresh` bypasses the backend
   * cache: only for an explicit user refresh. A 429 carries `retryAfter`.
   */
  modelVersionsStatus(
    modelId: number,
    opts: { timeoutMs?: number; refresh?: boolean } = {},
  ): Promise<ModelVersionsStatus & { success: boolean }> {
    return this.get(
      '/api/lm/model-versions-status',
      { modelId, refresh: opts.refresh ? 1 : undefined },
      { timeoutMs: opts.timeoutMs ?? 12_000 },
    );
  }

  /**
   * Local files of a Civitai model in one library (read-only list endpoint
   * with the "view local versions" filter). Items carry `file_path`.
   */
  libraryFilesOfModel(
    prefix: 'loras' | 'checkpoints' | 'embeddings',
    modelId: number,
  ): Promise<{ items?: LibraryListItem[]; total?: number }> {
    return this.get(`/api/lm/${prefix}/list`, { civitai_model_id: modelId, page_size: 50, page: 1 });
  }

  /**
   * Library lookup for many models. `downloadedVersionIds` is the download
   * history of models without local files (always [] for models that have
   * local files, and on older backends).
   */
  checkModelsExist(modelIds: number[]): Promise<{ success: boolean; results: ModelExistResult[] }> {
    return this.get('/api/lm/check-models-exist', { modelIds: modelIds.join(',') });
  }

  // --- queue ----------------------------------------------------------------

  /**
   * Queue, stats and (fork with the server-side queue worker) the worker
   * capability: `queue_worker: true` plus `worker` state. Older backends
   * omit both; `worker` alone can be missing when describing it failed.
   */
  getQueue(): Promise<{
    success: boolean;
    queue: QueueItem[];
    stats: QueueStats;
    queue_worker?: boolean;
    worker?: QueueWorkerState;
  }> {
    return this.get('/api/lm/downloads/queue');
  }

  /** Stop the backend worker from starting new downloads (persisted). */
  pauseAll() {
    return this.get<{ success: boolean; error?: string; worker?: QueueWorkerState }>('/api/lm/downloads/queue/pause-all');
  }

  /** Let the backend worker start downloads again. */
  resumeAll() {
    return this.get<{ success: boolean; error?: string; worker?: QueueWorkerState }>('/api/lm/downloads/queue/resume-all');
  }

  getHistory(limit = 50, status?: string): Promise<{ success: boolean; items: HistoryItem[]; total: number }> {
    return this.get('/api/lm/downloads/history', { limit, status });
  }

  addToQueue(item: {
    downloadId: string;
    modelId: number;
    modelVersionId?: number | null;
    modelName?: string;
    versionName?: string;
    thumbnailUrl?: string;
  }): Promise<{
    success: boolean;
    queued: boolean;
    duplicate: boolean;
    /** 'already_queued' for a duplicate (fork), else null/absent. */
    reason?: string | null;
    /** The new row, the existing row (duplicate) or {} (id already in history). */
    item: QueueItem | Record<string, never>;
  }> {
    return this.get(
      '/api/lm/downloads/queue/add',
      {
        download_id: item.downloadId,
        model_id: item.modelId,
        model_version_id: item.modelVersionId,
        model_name: item.modelName,
        version_name: item.versionName,
        thumbnail_url: item.thumbnailUrl,
      },
      { timeoutMs: 30_000 },
    );
  }

  progress(downloadId: string): Promise<DownloadProgress & { success: boolean }> {
    return this.get(`/api/lm/download-progress/${encodeURIComponent(downloadId)}`, undefined, {
      acceptErrorBody: true,
    });
  }

  pause(downloadId: string) {
    return this.get<{ success: boolean; error?: string }>('/api/lm/pause-download', { download_id: downloadId }, { acceptErrorBody: true });
  }

  resume(downloadId: string) {
    return this.get<{ success: boolean; error?: string }>('/api/lm/resume-download', { download_id: downloadId }, { acceptErrorBody: true });
  }

  cancel(downloadId: string) {
    return this.get<{ success: boolean; error?: string }>('/api/lm/cancel-download-get', { download_id: downloadId }, { acceptErrorBody: true });
  }

  setQueueStatus(downloadId: string, status: 'queued' | 'downloading' | 'paused') {
    return this.get<{ success: boolean }>('/api/lm/downloads/queue/status', { download_id: downloadId, status });
  }

  completeInQueue(downloadId: string, status: 'completed' | 'failed' | 'canceled', error?: string) {
    return this.get<{ success: boolean }>('/api/lm/downloads/queue/complete', { download_id: downloadId, status, error });
  }

  removeFromQueue(downloadId: string) {
    return this.get<{ success: boolean }>('/api/lm/downloads/queue/remove', { download_id: downloadId });
  }

  moveToTop(downloadId: string) {
    return this.get<{ success: boolean }>('/api/lm/downloads/queue/move-to-top', { download_id: downloadId });
  }

  moveToEnd(downloadId: string) {
    return this.get<{ success: boolean }>('/api/lm/downloads/queue/move-to-end', { download_id: downloadId });
  }

  clearQueue(status?: string) {
    return this.get<{ success: boolean; cleared: number }>('/api/lm/downloads/queue/clear', { status });
  }

  // --- history --------------------------------------------------------------

  retryFromHistory(downloadId: string | null, id: number) {
    return this.get<{ success: boolean; item?: QueueItem; error?: string }>('/api/lm/downloads/history/retry', {
      download_id: downloadId,
      id,
    });
  }

  retryAllFailed() {
    return this.get<{ success: boolean; retry_count: number }>('/api/lm/downloads/history/retry-all');
  }

  deleteHistoryItem(downloadId: string | null, id: number) {
    return this.get<{ success: boolean }>('/api/lm/downloads/history/delete', { download_id: downloadId, id });
  }

  clearHistory(status?: string) {
    return this.get<{ success: boolean; cleared: number }>('/api/lm/downloads/history/clear', { status });
  }
}
