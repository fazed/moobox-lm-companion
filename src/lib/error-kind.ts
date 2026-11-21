/**
 * Failure classification (pure, unit tested).
 *
 * Errors cross the background → popup/options messaging boundary as plain
 * data, so the kind and HTTP status travel next to the message
 * (`errorKind`, `status`, `endpoint`) instead of being parsed back out of
 * the text. Unknown shapes still get a best-effort, string-based guess.
 */

export const ERROR_KINDS = [
  /** No connection: network error, timeout, DNS, refused. */
  'unreachable',
  /** The extension's own background service did not answer. */
  'service-worker',
  /** HTTP 403: ComfyUI's origin check. */
  'forbidden',
  /**
   * HTTP 429: Civitai rate-limits LoRA Manager (e.g. model-versions-status
   * answers `{error, retryAfter}` with 429). Temporary; retry later.
   */
  'rate-limited',
  /** HTTP 5xx (and other unexpected HTTP errors): the backend answered with an error. */
  'server-error',
  /** HTTP 404/405: the backend lacks the endpoint. */
  'not-supported',
  /** Not JSON or an unexpected shape. */
  'bad-response',
  /** Nothing recognisable. */
  'unknown',
] as const;

export type ErrorKind = (typeof ERROR_KINDS)[number];

export interface ErrorInfo {
  kind: ErrorKind;
  message: string;
  /** HTTP status when the backend answered (0 = no answer). */
  status?: number;
  /** API path that failed, e.g. /api/lm/downloads/queue. */
  endpoint?: string;
}

/** Wire format of an error inside a runtime message response. */
export interface ErrorFields {
  error: string;
  errorKind?: ErrorKind;
  status?: number;
  endpoint?: string;
}

/** An Error that carries its classification (also thrown by `send()`). */
export class ClassifiedError extends Error {
  constructor(
    message: string,
    readonly kind: ErrorKind,
    readonly status?: number,
    readonly endpoint?: string,
  ) {
    super(message);
    this.name = 'ClassifiedError';
  }
}

export function isErrorKind(value: unknown): value is ErrorKind {
  return typeof value === 'string' && (ERROR_KINDS as readonly string[]).includes(value);
}

/** Kind for an HTTP status (0 = no response at all). */
export function kindForStatus(status: number): ErrorKind {
  if (status === 0) return 'unreachable';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 405) return 'not-supported';
  if (status === 429) return 'rate-limited';
  if (status >= 400) return 'server-error';
  return 'bad-response';
}

/** Turn a rejected value into a readable message. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object' && typeof (err as { error?: unknown }).error === 'string') {
    const msg = (err as { error: string }).error;
    if (msg) return msg;
  }
  return 'Unknown error';
}

const SERVICE_WORKER_RE =
  /receiving end does not exist|could not establish connection|extension context invalidated|message port closed|background service/i;

/**
 * Friendlier text for runtime messaging failures (asleep, crashed or
 * reloaded service worker). Other errors pass through unchanged.
 */
export function describeMessagingError(err: unknown): string {
  const msg = errorMessage(err);
  if (/receiving end does not exist|could not establish connection/i.test(msg)) {
    return 'The extension background service is not running. Reload the extension or try again.';
  }
  if (/extension context invalidated/i.test(msg)) {
    return 'The extension was reloaded. Close and reopen this window.';
  }
  return msg;
}

/** Best-effort kind from message text only (fallback for unknown shapes). */
export function kindFromMessage(message: string): { kind: ErrorKind; status?: number } {
  if (SERVICE_WORKER_RE.test(message)) return { kind: 'service-worker' };
  const http = /\bHTTP (\d{3})\b/.exec(message);
  if (http) {
    const status = Number(http[1]);
    return { kind: kindForStatus(status), status };
  }
  if (/origin check/i.test(message)) return { kind: 'forbidden', status: 403 };
  if (/unreachable|timed? ?out|failed to fetch|networkerror|network error|ECONNREFUSED|ENOTFOUND|ERR_CONNECTION/i.test(message)) {
    return { kind: 'unreachable', status: 0 };
  }
  if (/not json|unexpected response|unexpected token|JSON/i.test(message)) return { kind: 'bad-response' };
  return { kind: 'unknown' };
}

/**
 * Classify any rejected value: a ClassifiedError/LmApiError (own `kind` and
 * `status`), a wire object (`errorKind`, `status`), or else its message text.
 */
export function classifyError(err: unknown): ErrorInfo {
  const message = errorMessage(err);
  const obj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const status = obj && typeof obj.status === 'number' ? obj.status : undefined;
  const endpoint = obj && typeof obj.endpoint === 'string' && obj.endpoint ? obj.endpoint : undefined;
  const ownKind = obj ? (isErrorKind(obj.errorKind) ? obj.errorKind : isErrorKind(obj.kind) ? obj.kind : undefined) : undefined;

  if (ownKind) return clean({ kind: ownKind, message, status, endpoint });
  if (status !== undefined && (status === 0 || status >= 400)) {
    return clean({ kind: kindForStatus(status), message, status, endpoint });
  }
  const guess = kindFromMessage(message);
  return clean({ kind: guess.kind, message, status: status ?? guess.status, endpoint });
}

/** Error → wire fields for a runtime message response. */
export function errorFields(err: unknown): ErrorFields {
  const info = classifyError(err);
  const out: ErrorFields = { error: info.message, errorKind: info.kind };
  if (info.status !== undefined) out.status = info.status;
  if (info.endpoint) out.endpoint = info.endpoint;
  return out;
}

function clean(info: ErrorInfo): ErrorInfo {
  const out: ErrorInfo = { kind: info.kind, message: info.message };
  if (info.status !== undefined) out.status = info.status;
  if (info.endpoint) out.endpoint = info.endpoint;
  return out;
}
