/**
 * Popup connection state machine and view-model helpers (pure, unit tested).
 *
 *   loading ──poll──▶ connected(snapshot)
 *      │                 ▲   │
 *      └──poll──▶ failed(failure, healthOk)
 *
 * Every poll result maps to exactly one state, so the popup always has
 * something to render. A failure keeps its kind (see error-kind.ts) and
 * whether the health check passed, so the UI can tell "no connection" from
 * "the backend answered, but the request failed".
 */
import { needsRuntimePermission } from './address';
import { classifyError, CSRF_BLOCKED_HINT, HOST_NOT_ALLOWED_HINT, type ErrorInfo, type ErrorKind } from './error-kind';
import type { HealthResult, QueueSnapshot } from './messages';
import type { QueueWorkerState } from './types';

export { describeMessagingError, errorMessage } from './error-kind';

/** Wording of the "backend has no queue worker" banner and related hints. */
export const FORK_BUILD_HINT = 'Use the LoRA Manager fork with the server-side download queue (queue worker).';
export const NO_QUEUE_WORKER_TEXT = `This backend has no queue worker; waiting downloads will not start. ${FORK_BUILD_HINT}`;

/** Outcome of one awaited step: its value or the classified error. */
export type Settled<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

export type ConnectionState =
  | { phase: 'loading'; backendUrl: string }
  | { phase: 'connected'; backendUrl: string; snapshot: QueueSnapshot }
  /** `healthOk`: the health check passed and only the queue snapshot failed. */
  | { phase: 'failed'; backendUrl: string; failure: ErrorInfo; healthOk: boolean };

/** Settle a promise into a Settled value (never rejects). */
export async function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await promise };
  } catch (err) {
    return { ok: false, error: classifyError(err) };
  }
}

/** Failure of an unhealthy health result (it carries the kind/status on the wire). */
export function healthFailure(health: HealthResult): ErrorInfo {
  if (!health.error && !health.errorKind) return { kind: 'unreachable', message: 'Backend unreachable', status: 0 };
  return classifyError(health);
}

/**
 * State after one poll. `backendUrl` is the configured address (read from
 * storage by the popup itself, so it is known even when the background
 * service is unreachable). `snapshot` is only fetched after a healthy check.
 */
export function stateFromPoll(
  backendUrl: string,
  health: Settled<HealthResult>,
  snapshot?: Settled<QueueSnapshot>,
): ConnectionState {
  if (!health.ok) return { phase: 'failed', backendUrl, failure: health.error, healthOk: false };
  const url = health.value.backendUrl || backendUrl;
  if (!health.value.ok) {
    return { phase: 'failed', backendUrl: url, failure: healthFailure(health.value), healthOk: false };
  }
  if (!snapshot) return { phase: 'loading', backendUrl: url };
  if (!snapshot.ok) return { phase: 'failed', backendUrl: url, failure: snapshot.error, healthOk: true };
  return { phase: 'connected', backendUrl: url, snapshot: snapshot.value };
}

/** Kinds where the backend did answer (with an error or an odd body). */
const ANSWERED: ReadonlySet<ErrorKind> = new Set(['server-error', 'not-supported', 'bad-response', 'rate-limited']);

export type DotClass = '' | 'ok' | 'warn' | 'err';

/** Status dot shown in the popup header. */
export function statusIndicator(state: ConnectionState): { cls: DotClass; label: string } {
  switch (state.phase) {
    case 'loading':
      return { cls: '', label: 'Connecting…' };
    case 'connected':
      return { cls: 'ok', label: 'Connected' };
    case 'failed': {
      const { failure, healthOk } = state;
      if (healthOk) return { cls: 'warn', label: 'Connected, but the queue request failed' };
      switch (failure.kind) {
        case 'unreachable':
          return { cls: 'err', label: 'Not connected' };
        case 'service-worker':
          return { cls: 'err', label: 'Extension service not responding' };
        case 'forbidden':
          return { cls: 'err', label: 'Rejected by ComfyUI (HTTP 403)' };
        case 'csrf-blocked':
          return { cls: 'err', label: 'Blocked by LoRA Manager as cross-site (HTTP 403)' };
        case 'host-not-allowed':
          return { cls: 'err', label: 'LoRA Manager refuses this hostname (HTTP 403)' };
        case 'rate-limited':
          return { cls: 'warn', label: 'Connected, but Civitai is rate limiting LoRA Manager' };
        case 'server-error':
          return { cls: 'warn', label: `Connected, but LoRA Manager reported an error${httpSuffix(failure)}` };
        case 'not-supported':
          return { cls: 'warn', label: 'Connected, but not supported by this LoRA Manager' };
        case 'bad-response':
          return { cls: 'warn', label: 'Connected, but the response was unexpected' };
        default:
          return { cls: 'err', label: 'Request failed' };
      }
    }
  }
}

export interface FailureView {
  /** Banner tone: red when nothing works, amber when the backend answered. */
  tone: 'err' | 'warn';
  heading: string;
  /** Extra line for "health ok, snapshot failed". */
  summary?: string;
  /** The concrete reason (backend message, timeout, …); may be empty. */
  detail: string;
  hint: string;
}

function httpSuffix(f: ErrorInfo): string {
  return f.status && f.status > 0 ? ` (HTTP ${f.status})` : '';
}

/** Human name of the feature behind an endpoint, for "doesn't support …". */
export function featureName(endpoint: string | undefined): string {
  const path = endpoint ?? '';
  if (path.startsWith('/api/lm/downloads/queue')) return 'the download queue';
  if (path.startsWith('/api/lm/downloads/history')) return 'the download history';
  if (path.startsWith('/api/lm/health-check')) return 'the health check';
  if (path.startsWith('/api/lm/download-progress')) return 'download progress';
  return path ? `this request (${path})` : 'this request';
}

/** Strip our own "HTTP 500: " prefix, leaving the backend's message. */
function backendMessage(message: string): string {
  return message.replace(/^HTTP \d{3}:\s*/, '').trim();
}

function permissionHint(url: string): string {
  return url && needsRuntimePermission(url)
    ? ' For an address on another computer, also grant the extension access to it in the settings.'
    : '';
}

const LOCAL_STILL_WORKS = 'The page options below still work.';

/** Heading, reason and hint for a failed state (the popup's error notice). */
export function describeFailure(failure: ErrorInfo, backendUrl: string, healthOk = false): FailureView {
  const url = backendUrl || 'the configured address';
  const summary = healthOk ? 'LoRA Manager is reachable, but loading the queue failed.' : undefined;
  const answered = healthOk || ANSWERED.has(failure.kind);
  const tone: FailureView['tone'] = answered ? 'warn' : 'err';
  const msg = failure.message;

  switch (failure.kind) {
    case 'unreachable': {
      const timeout = /time ?out|timed out/i.test(msg);
      return {
        tone,
        heading: healthOk ? `LoRA Manager stopped answering at ${url}` : `Can't reach LoRA Manager at ${url}`,
        summary,
        detail: /^Backend (timeout|unreachable)\b/.test(msg)
          ? timeout
            ? 'No answer in time (timeout).'
            : 'No connection (refused, offline or wrong address).'
          : msg,
        hint: `Check that ComfyUI with LoRA Manager is running and that the address in the settings is correct.${permissionHint(backendUrl)} ${LOCAL_STILL_WORKS}`,
      };
    }
    case 'service-worker':
      return {
        tone: 'err',
        heading: "The extension's background service is not responding",
        summary,
        detail: msg,
        hint: `Press Retry, or reload the extension (chrome://extensions or about:addons). ${LOCAL_STILL_WORKS}`,
      };
    case 'forbidden':
      return {
        tone: 'err',
        heading: 'ComfyUI rejected the request (origin check)',
        summary,
        detail: 'HTTP 403 from ComfyUI.',
        hint: `Start ComfyUI with --enable-cors-header (see README, Troubleshooting).${permissionHint(backendUrl)}`,
      };
    case 'csrf-blocked':
      return {
        tone: 'err',
        heading: 'LoRA Manager blocked the request as cross-site',
        summary,
        detail: `HTTP 403 (csrf_blocked)${failure.endpoint ? ` on ${failure.endpoint}` : ''}.`,
        hint: CSRF_BLOCKED_HINT,
      };
    case 'host-not-allowed':
      return {
        tone: 'err',
        heading: 'LoRA Manager refuses this hostname (Host not allowed)',
        summary,
        detail: `HTTP 403 (host_not_allowed)${failure.endpoint ? ` on ${failure.endpoint}` : ''}.`,
        hint: HOST_NOT_ALLOWED_HINT,
      };
    case 'rate-limited':
      return {
        tone: 'warn',
        heading: 'Civitai is rate limiting LoRA Manager (HTTP 429)',
        summary,
        detail: backendMessage(msg),
        hint: 'Wait a minute, then press Retry. The queue continues on its own once the limit is over.',
      };
    case 'server-error':
      return {
        tone,
        heading: `LoRA Manager responded with an error${httpSuffix(failure)}`,
        summary,
        detail: backendMessage(msg),
        hint: 'Check the ComfyUI console for the error, then press Retry.',
      };
    case 'not-supported': {
      const feature = featureName(failure.endpoint);
      const queueish = feature === 'the download queue' || feature === 'the download history';
      return {
        tone,
        heading: `This LoRA Manager version doesn't support ${feature}`,
        summary,
        detail: `HTTP ${failure.status ?? 404}${failure.endpoint ? ` on ${failure.endpoint}` : ''}.`,
        hint: queueish
          ? `${FORK_BUILD_HINT} Then restart ComfyUI.`
          : 'Check that LoRA Manager is installed in this ComfyUI and up to date, and that the address is correct.',
      };
    }
    case 'bad-response':
      return {
        tone,
        heading: 'LoRA Manager sent an unexpected response',
        summary,
        detail: msg,
        hint: 'Check that the address points to ComfyUI with LoRA Manager, not another service.',
      };
    default:
      return {
        tone,
        heading: 'The request to LoRA Manager failed',
        summary,
        detail: msg,
        hint: `Press Retry, or check the address in the settings. ${LOCAL_STILL_WORKS}`,
      };
  }
}

export interface WorkerNotice {
  tone: 'info' | 'warn' | 'err';
  text: string;
}

/**
 * Seconds until the worker's rate-limit cooldown ends, or 0. Prefers the
 * relative `retry_after` (no clock skew between browser and backend) and
 * falls back to the absolute `rate_limited_until` (backend epoch seconds).
 */
export function rateLimitSeconds(worker: QueueWorkerState, nowMs = Date.now()): number {
  if (worker.rate_limited === false && !worker.rate_limited_until) return 0;
  if (typeof worker.retry_after === 'number' && worker.retry_after > 0) return Math.ceil(worker.retry_after);
  if (typeof worker.rate_limited_until === 'number') {
    return Math.max(0, Math.ceil(worker.rate_limited_until - nowMs / 1000));
  }
  return 0;
}

/** Banners for the backend queue worker's state (paused, rate limited, not running). */
export function workerNotices(worker: QueueWorkerState | null, waiting: number, nowMs = Date.now()): WorkerNotice[] {
  if (!worker) return [{ tone: 'err', text: NO_QUEUE_WORKER_TEXT }];
  const out: WorkerNotice[] = [];
  if (!worker.loop_running) {
    out.push({
      tone: 'err',
      text: "LoRA Manager's queue worker is not running, so waiting downloads will not start. Restart ComfyUI; check its console for errors.",
    });
  }
  if (worker.paused) {
    out.push({
      tone: 'info',
      text: waiting
        ? `Queue paused: ${waiting} waiting download${waiting === 1 ? '' : 's'} will not start until you resume. Running downloads continue.`
        : 'Queue paused: new downloads will not start until you resume.',
    });
  }
  const secs = rateLimitSeconds(worker, nowMs);
  if (secs > 0) {
    const reason = worker.rate_limit_error ? ` (${worker.rate_limit_error})` : '';
    out.push({ tone: 'warn', text: `Civitai rate limit${reason}: LoRA Manager starts the next download in about ${secs} s.` });
  }
  return out;
}

/** Stats line above the queue; shows the worker's concurrency limit when known. */
export function queueStatsLine(snap: Pick<QueueSnapshot, 'queue' | 'stats' | 'worker'>): string {
  const s = snap.stats;
  // Rows in 'waiting' are not counted by the backend's stats: count from the rows.
  const active = snap.queue.filter((q) => q.status !== 'queued').length;
  const waiting = snap.queue.filter((q) => q.status === 'queued').length;
  const limit = snap.worker?.max_concurrent ? ` of ${snap.worker.max_concurrent}` : '';
  return `${active}${limit} active · ${waiting} waiting · ${s.completed} done · ${s.failed} failed`;
}

/**
 * Status line on the options page for one health check. "Not connected"
 * only for a real connection failure; "Connected to …, but …" when the
 * backend answered with an error.
 */
export function connectionStatusLine(health: Settled<HealthResult>, where: string): { cls: 'ok' | 'warn' | 'err'; text: string } {
  if (health.ok && health.value.ok) return { cls: 'ok', text: `Connected to ${health.value.backendUrl || where}` };
  const failure = health.ok ? healthFailure(health.value) : health.error;
  const url = (health.ok && health.value.backendUrl) || where;
  const msg = failure.message;
  switch (failure.kind) {
    case 'unreachable':
      return { cls: 'err', text: msg.includes(url) ? `Not connected: ${msg}` : `Not connected: ${msg} (${url})` };
    case 'service-worker':
      return { cls: 'err', text: `Could not check the connection: ${msg}` };
    case 'forbidden':
      return {
        cls: 'err',
        text: `Connected to ${url}, but ComfyUI rejected the request (origin check, HTTP 403). Start ComfyUI with --enable-cors-header.`,
      };
    case 'csrf-blocked':
      return {
        cls: 'err',
        text: `Connected to ${url}, but LoRA Manager blocked the request as cross-site (HTTP 403, csrf_blocked). ${CSRF_BLOCKED_HINT}`,
      };
    case 'host-not-allowed':
      return {
        cls: 'err',
        text: `Connected to ${url}, but LoRA Manager refuses this hostname (HTTP 403, host_not_allowed). ${HOST_NOT_ALLOWED_HINT}`,
      };
    case 'rate-limited':
      return { cls: 'warn', text: `Connected to ${url}, but Civitai is rate limiting LoRA Manager (HTTP 429). Try again in a minute.` };
    case 'server-error': {
      const detail = backendMessage(msg);
      return {
        cls: 'warn',
        text: `Connected to ${url}, but LoRA Manager responded with an error${httpSuffix(failure)}${detail ? `: ${detail}` : ''}`,
      };
    }
    case 'not-supported':
      return {
        cls: 'warn',
        text: `Connected to ${url}, but this LoRA Manager version doesn't support ${featureName(failure.endpoint)} (HTTP ${failure.status ?? 404}). Is LoRA Manager installed and up to date?`,
      };
    case 'bad-response':
      return { cls: 'warn', text: `Connected to ${url}, but LoRA Manager sent an unexpected response: ${msg}` };
    default:
      return { cls: 'err', text: `Connection check failed: ${msg} (${url})` };
  }
}
