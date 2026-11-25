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
  /** HTTP 403: ComfyUI's origin check (plain 403, no JSON body). */
  'forbidden',
  /**
   * HTTP 403 with `code: "csrf_blocked"`: LoRA Manager's request guard
   * rejected a state-changing GET as cross-site (fork, py/utils/request_guard.py).
   */
  'csrf-blocked',
  /**
   * HTTP 403 with `code: "host_not_allowed"`: LoRA Manager's Host check (anti
   * DNS-rebinding) refused a hostname that is not loopback and not listed in
   * its `allowed_hosts` setting.
   */
  'host-not-allowed',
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

/** `code` of the backend request guard's 403 body. */
export const CSRF_BLOCKED_CODE = 'csrf_blocked';

/** What to do about a csrf_blocked answer (popup, options page, panel). */
export const CSRF_BLOCKED_HINT =
  'Update LoRA Manager and this extension, then reload the extension. Also check that the address in the settings is the ComfyUI server itself, not a proxy that rewrites request headers.';

/** Error text of an LmApiError for a csrf_blocked answer (shown as is in the panel and popup). */
export const CSRF_BLOCKED_MESSAGE = `HTTP 403: LoRA Manager blocked the request as cross-site (csrf_blocked). ${CSRF_BLOCKED_HINT}`;

/** True for the request guard's JSON body `{success: false, error, code: "csrf_blocked"}`. */
export function isCsrfBlockedBody(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { code?: unknown }).code === CSRF_BLOCKED_CODE;
}

const CSRF_TEXT_RE = /\bcsrf_blocked\b|cross-site request blocked|blocked the request as cross-site/i;

/** `code` of the backend Host check's 403 body. */
export const HOST_NOT_ALLOWED_CODE = 'host_not_allowed';

/** What to do about a host_not_allowed answer (popup, options page, panel). */
export const HOST_NOT_ALLOWED_HINT =
  "Use the IP address (e.g. 127.0.0.1) in this extension's address setting, or add the hostname to LoRA Manager's allowed_hosts setting (or the environment variable LORA_MANAGER_ALLOWED_HOSTS, comma-separated).";

/** True for the Host check's JSON body `{success: false, error, code: "host_not_allowed"}`. */
export function isHostNotAllowedBody(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { code?: unknown }).code === HOST_NOT_ALLOWED_CODE;
}

/** Host named in the backend's "Host not allowed: <host>. ..." text, if it looks like one. */
export function hostFromNotAllowedError(error: unknown): string | undefined {
  if (typeof error !== 'string') return undefined;
  const m = /Host not allowed:\s*(\S+?)\.?(?:\s|$)/i.exec(error);
  const host = m?.[1];
  return host && host.length <= 260 && /^[A-Za-z0-9.:_\-[\]]+$/.test(host) ? host : undefined;
}

/** Error text of an LmApiError for a host_not_allowed answer (shown as is in the panel and popup). */
export function hostNotAllowedMessage(host?: string): string {
  const safe = host && /^[A-Za-z0-9.:_\-[\]]+$/.test(host) ? host : undefined;
  const what = safe ? `the hostname ${safe}` : 'this hostname';
  return `HTTP 403: LoRA Manager refuses ${what} (Host not allowed, host_not_allowed). ${HOST_NOT_ALLOWED_HINT}`;
}

const HOST_TEXT_RE = /\bhost_not_allowed\b|\bhost not allowed\b/i;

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
  if (CSRF_TEXT_RE.test(message)) return { kind: 'csrf-blocked', status: 403 };
  if (HOST_TEXT_RE.test(message)) return { kind: 'host-not-allowed', status: 403 };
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
    const kind =
      status === 403 && CSRF_TEXT_RE.test(message)
        ? 'csrf-blocked'
        : status === 403 && HOST_TEXT_RE.test(message)
          ? 'host-not-allowed'
          : kindForStatus(status);
    return clean({ kind, message, status, endpoint });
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
