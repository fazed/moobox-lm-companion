/**
 * Typed runtime messaging between popup/options/content scripts and the
 * background service worker (which owns all backend traffic).
 */
import { browser } from 'wxt/browser';
import type { DownloadProgress, HistoryItem, LibraryState, QueueItem, QueueStats, RemoteVersionStatus } from './types';

export type QueueAction =
  | 'pause'
  | 'resume'
  | 'cancel'
  | 'remove'
  | 'top'
  | 'end'
  | 'start'
  | 'retry'
  | 'delete-history';

export interface QueueSnapshot {
  queue: Array<QueueItem & { live?: DownloadProgress }>;
  stats: QueueStats;
  history: HistoryItem[];
  queuePaused: boolean;
  rateLimitedUntil: number;
}

export interface HealthResult {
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
  /** Queue rows for this model, keyed by version id (0 = unknown version). */
  queue: Record<number, { status: string; progress: number; downloadId: string }>;
  error?: string;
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
  | { type: 'model-status'; modelId: number; force?: boolean }
  | { type: 'cards-status'; modelIds: number[] }
  | {
      type: 'enqueue';
      modelId: number;
      versionId: number | null;
      modelName?: string;
      versionName?: string;
      thumbnailUrl?: string;
      startNow: boolean;
    };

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
}

type Envelope<T> = { ok: true; data: T } | { ok: false; error: string };

export async function send<R extends Request>(req: R): Promise<ResponseMap[R['type']]> {
  const res = (await browser.runtime.sendMessage(req)) as Envelope<ResponseMap[R['type']]> | undefined;
  if (!res) throw new Error('No response from the background service');
  if (!res.ok) throw new Error(res.error);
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
      (err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
    );
    return true;
  });
}
