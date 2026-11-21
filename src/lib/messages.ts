/**
 * Typed runtime messaging between popup/options/content scripts and the
 * background service worker (which owns all backend traffic).
 */
import { browser } from 'wxt/browser';
import { ClassifiedError, classifyError, describeMessagingError, errorFields, type ErrorFields } from './error-kind';
import type { BatchItemResult } from './enqueue-batch';
import type { LmInterface, LmInterfacePref, ModelLink, ModernUiAvailability } from './lm-links';
import { withTimeout } from './with-timeout';
import type { DownloadProgress, HistoryItem, LibraryState, QueueItem, QueueStats, QueueWorkerState, RemoteVersionStatus } from './types';

export type QueueAction =
  | 'pause'
  | 'resume'
  | 'cancel'
  | 'remove'
  | 'top'
  | 'end'
  | 'retry'
  | 'delete-history';

export interface QueueSnapshot {
  queue: Array<QueueItem & { live?: DownloadProgress }>;
  stats: QueueStats;
  history: HistoryItem[];
  /** Backend queue worker state; null when the backend has no worker. */
  worker: QueueWorkerState | null;
}

export interface HealthResult extends Partial<Omit<ErrorFields, 'error'>> {
  ok: boolean;
  backendUrl: string;
  error?: string;
}

export interface ModelStatus {
  modelId: number;
  modelName: string;
  modelType?: string;
  supported: boolean;
  reason?: string;
  /** Remote versions (empty when the Civitai lookup via backend failed). */
  versions: RemoteVersionStatus[];
  /** Version ids present in the local library (from check-model-exists). */
  libraryVersionIds: number[];
  /** Version ids in the download history (models without local files). */
  downloadedVersionIds?: number[];
  /** Queue rows for this model, keyed by version id (0 = unknown version). */
  queue: Record<number, { status: string; progress: number; downloadId: string }>;
  /** Version list lookup failed (and nothing cached). */
  error?: string;
  /** The version list is still being fetched; ask again with `wait`. */
  versionsPending?: boolean;
}

export interface CardStatus {
  state: LibraryState;
  progress?: number;
  /** With state 'downloaded-before': the version ids in the download history. */
  downloadedVersionIds?: number[];
}

export type Request =
  | { type: 'health' }
  | { type: 'snapshot' }
  | { type: 'queue-action'; action: QueueAction; downloadId: string | null; historyId?: number }
  | { type: 'clear-queue'; status?: string }
  | { type: 'clear-history'; status?: string }
  | { type: 'retry-all' }
  | { type: 'set-queue-paused'; paused: boolean }
  /**
   * `force` refreshes the library lookup. Without `wait`, the answer never
   * waits for the (slow) remote version list: it uses the cached list, or
   * none with `versionsPending`.
   */
  | { type: 'model-status'; modelId: number; force?: boolean; wait?: boolean }
  | { type: 'cards-status'; modelIds: number[] }
  | ({ type: 'enqueue' } & EnqueueItem)
  /**
   * Several queue additions in one message: the background runs them with a
   * small concurrency limit and refreshes the queue once. Failures are per
   * item (`results[i].error`), in the order of `items`.
   */
  | { type: 'enqueue-many'; items: EnqueueItem[] }
  /**
   * Which LoRA Manager UI links use (probes /lm-ui/, cached). `force`
   * probes again (options page "Test connection").
   */
  | { type: 'lm-interface'; force?: boolean }
  /** Open a library model in LoRA Manager in a new tab (model panel). */
  | { type: 'open-in-lm'; modelId: number; versionId: number | null; modelName: string };

export interface LmInterfaceInfo {
  backendUrl: string;
  pref: LmInterfacePref;
  availability: ModernUiAvailability;
  ui: LmInterface;
}

export interface EnqueueItem {
  modelId: number;
  versionId: number | null;
  modelName?: string;
  versionName?: string;
  thumbnailUrl?: string;
  startNow: boolean;
}

export interface ResponseMap {
  health: HealthResult;
  snapshot: QueueSnapshot;
  'queue-action': { ok: true };
  'clear-queue': { ok: true };
  'clear-history': { ok: true };
  'retry-all': { ok: true };
  'set-queue-paused': { ok: true };
  'model-status': ModelStatus;
  'cards-status': Record<number, CardStatus>;
  enqueue: { ok: true; duplicate: boolean; downloadId: string };
  'enqueue-many': { results: BatchItemResult[] };
  'lm-interface': LmInterfaceInfo;
  'open-in-lm': ModelLink;
}

/** Failure responses carry the error kind/status (see error-kind.ts). */
type Envelope<T> = { ok: true; data: T } | ({ ok: false } & ErrorFields);

/**
 * Send a request to the background service worker. Rejects (never hangs
 * longer than `timeoutMs`, when given) when the worker cannot be reached,
 * does not answer, or its handler failed. The rejection is a
 * ClassifiedError: 'service-worker' for messaging failures, otherwise the
 * kind/status the background reported.
 */
export async function send<R extends Request>(req: R, opts: { timeoutMs?: number } = {}): Promise<ResponseMap[R['type']]> {
  let res: Envelope<ResponseMap[R['type']]> | undefined;
  try {
    // sendMessage can also throw synchronously (e.g. invalidated extension context).
    const pending = Promise.resolve().then(() => browser.runtime.sendMessage(req)) as Promise<typeof res>;
    res = await withTimeout(pending, opts.timeoutMs ?? 0, 'The background service did not respond in time');
  } catch (err) {
    throw new ClassifiedError(describeMessagingError(err), 'service-worker');
  }
  if (!res || typeof res !== 'object') throw new ClassifiedError('No response from the background service', 'service-worker');
  if (!res.ok) {
    const info = classifyError(res);
    throw new ClassifiedError(info.message, info.kind, info.status, info.endpoint);
  }
  return res.data;
}

/** The parts of runtime.MessageSender used here (url: the sending frame's URL). */
export interface Sender {
  url?: string;
}

export type Handler = {
  [K in Request['type']]: (req: Extract<Request, { type: K }>, sender: Sender) => Promise<ResponseMap[K]>;
};

/**
 * Wire a typed handler table to runtime.onMessage. Uses sendResponse +
 * `return true`, which works in every Chrome and Firefox version.
 * `onSender` sees the sender of every recognised message.
 */
export function listen(handlers: Handler, onSender?: (sender: Sender) => void): void {
  browser.runtime.onMessage.addListener((msg: unknown, rawSender: unknown, sendResponse: (r: unknown) => void) => {
    const req = msg as Request;
    if (!req || typeof req !== 'object' || !(req.type in handlers)) return false;
    const sender: Sender = { url: (rawSender as Sender | undefined)?.url };
    onSender?.(sender);
    const fn = handlers[req.type] as (r: Request, s: Sender) => Promise<unknown>;
    fn(req, sender).then(
      (data) => sendResponse({ ok: true, data }),
      (err: unknown) => sendResponse({ ok: false, ...errorFields(err) }),
    );
    return true;
  });
}
