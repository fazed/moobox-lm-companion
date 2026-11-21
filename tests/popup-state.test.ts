import { describe, expect, it, vi } from 'vitest';
import { classifyTabSite, isSupportedSiteUrl } from '@/lib/civitai-origin';
import type { HealthResult, QueueSnapshot } from '@/lib/messages';
import { ClassifiedError, type ErrorInfo, type ErrorKind } from '@/lib/error-kind';
import {
  connectionStatusLine,
  describeFailure,
  describeMessagingError,
  errorMessage,
  FORK_BUILD_HINT,
  NO_QUEUE_WORKER_TEXT,
  settle,
  stateFromPoll,
  statusIndicator,
  type ConnectionState,
  type DotClass,
  type Settled,
} from '@/lib/popup-state';
import { TimeoutError, withTimeout } from '@/lib/with-timeout';

const URL_ = 'http://127.0.0.1:8188';
const snap: QueueSnapshot = {
  queue: [],
  stats: { queued: 0, downloading: 0, paused: 0, completed: 0, failed: 0, canceled: 0 },
  history: [],
  worker: null,
};
const ok = <T>(value: T): Settled<T> => ({ ok: true, value });
const fail = (error: ErrorInfo): Settled<never> => ({ ok: false, error });
const healthy: HealthResult = { ok: true, backendUrl: URL_ };
const swDown: ErrorInfo = { kind: 'service-worker', message: 'The background service did not respond in time' };
const unreachable: HealthResult = { ok: false, backendUrl: URL_, error: `Backend unreachable (${URL_})`, errorKind: 'unreachable', status: 0 };
const failed = (failure: ErrorInfo, healthOk = false): ConnectionState => ({ phase: 'failed', backendUrl: URL_, failure, healthOk });

describe('stateFromPoll', () => {
  it('fails with service-worker when the background cannot be reached', () => {
    expect(stateFromPoll(URL_, fail(swDown))).toEqual(failed(swDown));
  });

  it('fails with the backend error kind and address', () => {
    const s = stateFromPoll('', ok({ ...unreachable, backendUrl: 'http://10.0.0.2:8000' }));
    expect(s).toEqual({
      phase: 'failed',
      backendUrl: 'http://10.0.0.2:8000',
      failure: { kind: 'unreachable', message: `Backend unreachable (${URL_})`, status: 0 },
      healthOk: false,
    });
  });

  it('falls back to "unreachable" and the configured address', () => {
    expect(stateFromPoll(URL_, ok({ ok: false, backendUrl: '' }))).toEqual(
      failed({ kind: 'unreachable', message: 'Backend unreachable', status: 0 }),
    );
  });

  it('keeps an HTTP status from the health check', () => {
    const s = stateFromPoll(URL_, ok({ ok: false, backendUrl: URL_, error: 'HTTP 403: rejected', errorKind: 'forbidden', status: 403 }));
    expect(s).toMatchObject({ phase: 'failed', healthOk: false, failure: { kind: 'forbidden', status: 403 } });
  });

  it('classifies an old-style health error by its text', () => {
    const s = stateFromPoll(URL_, ok({ ok: false, backendUrl: URL_, error: 'HTTP 502: bad gateway' }));
    expect(s).toMatchObject({ failure: { kind: 'server-error', status: 502 } });
  });

  it('is loading while a healthy backend has no snapshot yet', () => {
    expect(stateFromPoll(URL_, ok(healthy))).toEqual({ phase: 'loading', backendUrl: URL_ });
  });

  it('health ok + snapshot 500 is "reachable but failed"', () => {
    const err: ErrorInfo = { kind: 'server-error', message: 'HTTP 500: queue table locked', status: 500, endpoint: '/api/lm/downloads/queue' };
    const s = stateFromPoll(URL_, ok(healthy), fail(err));
    expect(s).toEqual(failed(err, true));
    expect(statusIndicator(s)).toEqual({ cls: 'warn', label: 'Connected, but the queue request failed' });
    const view = describeFailure(err, URL_, true);
    expect(view.heading).toBe('LoRA Manager responded with an error (HTTP 500)');
    expect(view.summary).toMatch(/reachable, but loading the queue failed/);
    expect(view.detail).toBe('queue table locked');
    expect(view.hint).toMatch(/ComfyUI console/);
    expect(view.tone).toBe('warn');
  });

  it('is connected with health and snapshot', () => {
    expect(stateFromPoll(URL_, ok(healthy), ok(snap))).toEqual({ phase: 'connected', backendUrl: URL_, snapshot: snap });
  });
});

describe('statusIndicator', () => {
  it('maps every phase', () => {
    expect(statusIndicator({ phase: 'loading', backendUrl: '' })).toEqual({ cls: '', label: 'Connecting…' });
    expect(statusIndicator({ phase: 'connected', backendUrl: '', snapshot: snap }).cls).toBe('ok');
  });

  it.each<[ErrorKind, DotClass, RegExp]>([
    ['unreachable', 'err', /^Not connected$/],
    ['service-worker', 'err', /Extension service not responding/],
    ['forbidden', 'err', /Rejected by ComfyUI \(HTTP 403\)/],
    ['server-error', 'warn', /^Connected, but .*error \(HTTP 500\)/],
    ['not-supported', 'warn', /^Connected, but not supported/],
    ['bad-response', 'warn', /^Connected, but the response was unexpected/],
    ['unknown', 'err', /Request failed/],
  ])('health failure %s -> %s', (kind, cls, label) => {
    const ind = statusIndicator(failed({ kind, message: 'x', status: kind === 'server-error' ? 500 : undefined }));
    expect(ind.cls).toBe(cls);
    expect(ind.label).toMatch(label);
  });
});

describe('describeFailure', () => {
  it('unreachable names the address and hints at ComfyUI', () => {
    const v = describeFailure({ kind: 'unreachable', message: `Backend unreachable (${URL_})`, status: 0 }, URL_);
    expect(v.heading).toBe(`Can't reach LoRA Manager at ${URL_}`);
    expect(v.detail).toMatch(/No connection/);
    expect(v.hint).toMatch(/ComfyUI with LoRA Manager is running/);
    expect(v.hint).not.toMatch(/grant the extension access/);
    expect(v.tone).toBe('err');
    expect(describeFailure({ kind: 'unreachable', message: 'Backend timeout (x)', status: 0 }, URL_).detail).toMatch(/timeout/);
  });

  it('unreachable on a remote address mentions the host permission', () => {
    expect(describeFailure({ kind: 'unreachable', message: 'x' }, 'http://192.168.1.5:8188').hint).toMatch(/grant the extension access/);
  });

  it('service-worker', () => {
    const v = describeFailure(swDown, URL_);
    expect(v.heading).toBe("The extension's background service is not responding");
    expect(v.hint).toMatch(/reload the extension/i);
  });

  it('forbidden hints at --enable-cors-header', () => {
    const v = describeFailure({ kind: 'forbidden', message: 'HTTP 403: ...', status: 403 }, URL_);
    expect(v.heading).toBe('ComfyUI rejected the request (origin check)');
    expect(v.hint).toMatch(/--enable-cors-header/);
    expect(v.tone).toBe('err');
  });

  it('server-error without health ok has no "reachable" summary', () => {
    const v = describeFailure({ kind: 'server-error', message: 'HTTP 503: down', status: 503 }, URL_);
    expect(v.heading).toBe('LoRA Manager responded with an error (HTTP 503)');
    expect(v.summary).toBeUndefined();
  });

  it('not-supported names the feature and the fork build', () => {
    const v = describeFailure(
      { kind: 'not-supported', message: 'HTTP 404: Not Found', status: 404, endpoint: '/api/lm/downloads/queue' },
      URL_,
      true,
    );
    expect(v.heading).toBe("This LoRA Manager version doesn't support the download queue");
    expect(v.hint).toContain(FORK_BUILD_HINT);
    expect(v.detail).toBe('HTTP 404 on /api/lm/downloads/queue.');
    const health = describeFailure({ kind: 'not-supported', message: 'x', status: 404, endpoint: '/api/lm/health-check' }, URL_);
    expect(health.hint).toMatch(/installed/);
  });

  it('bad-response', () => {
    const v = describeFailure({ kind: 'bad-response', message: 'Unexpected response from /api/lm/downloads/queue (not a JSON object)' }, URL_, true);
    expect(v.heading).toBe('LoRA Manager sent an unexpected response');
    expect(v.detail).toMatch(/not a JSON object/);
  });

  it('unknown', () => {
    expect(describeFailure({ kind: 'unknown', message: 'weird' }, URL_).heading).toBe('The request to LoRA Manager failed');
  });

  it('shares the no-queue-worker wording', () => {
    expect(NO_QUEUE_WORKER_TEXT).toContain(FORK_BUILD_HINT);
  });
});

describe('connectionStatusLine (options page)', () => {
  const where = URL_;
  it('connected', () => {
    expect(connectionStatusLine(ok(healthy), where)).toEqual({ cls: 'ok', text: `Connected to ${URL_}` });
  });
  it('"Not connected" only for connection failures', () => {
    expect(connectionStatusLine(ok(unreachable), where)).toEqual({ cls: 'err', text: `Not connected: Backend unreachable (${URL_})` });
    expect(connectionStatusLine(ok({ ok: false, backendUrl: URL_, error: 'Backend timeout', errorKind: 'unreachable' }), where).text).toBe(
      `Not connected: Backend timeout (${URL_})`,
    );
  });
  it('service worker', () => {
    expect(connectionStatusLine(fail(swDown), where).text).toMatch(/^Could not check the connection: /);
  });
  it('"Connected, but …" for HTTP errors', () => {
    const forbidden = connectionStatusLine(ok({ ok: false, backendUrl: URL_, error: 'HTTP 403', errorKind: 'forbidden', status: 403 }), where);
    expect(forbidden.text).toMatch(/^Connected to .*, but ComfyUI rejected the request .*--enable-cors-header/);
    const server = connectionStatusLine(ok({ ok: false, backendUrl: URL_, error: 'HTTP 500: boom', errorKind: 'server-error', status: 500 }), where);
    expect(server).toEqual({ cls: 'warn', text: `Connected to ${URL_}, but LoRA Manager responded with an error (HTTP 500): boom` });
    const missing = connectionStatusLine(
      ok({ ok: false, backendUrl: URL_, error: 'HTTP 404: Not Found', errorKind: 'not-supported', status: 404, endpoint: '/api/lm/health-check' }),
      where,
    );
    expect(missing.text).toMatch(/^Connected to .*, but this LoRA Manager version doesn't support the health check \(HTTP 404\)/);
    const bad = connectionStatusLine(ok({ ok: false, backendUrl: URL_, error: 'not JSON', errorKind: 'bad-response' }), where);
    expect(bad.text).toMatch(/^Connected to .*, but LoRA Manager sent an unexpected response/);
  });
});

describe('errors', () => {
  it('settle never rejects and classifies', async () => {
    await expect(settle(Promise.resolve(1))).resolves.toEqual({ ok: true, value: 1 });
    await expect(settle(Promise.reject(new Error('nope')))).resolves.toEqual({ ok: false, error: { kind: 'unknown', message: 'nope' } });
    await expect(settle(Promise.reject(undefined))).resolves.toEqual({ ok: false, error: { kind: 'unknown', message: 'Unknown error' } });
    await expect(settle(Promise.reject(new ClassifiedError('x', 'forbidden', 403)))).resolves.toEqual({
      ok: false,
      error: { kind: 'forbidden', message: 'x', status: 403 },
    });
  });

  it('errorMessage handles strings and empty values', () => {
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage(new Error(''))).toBe('Unknown error');
    expect(errorMessage(null)).toBe('Unknown error');
  });

  it('explains an unreachable service worker', () => {
    expect(describeMessagingError(new Error('Could not establish connection. Receiving end does not exist.'))).toMatch(
      /background service is not running/,
    );
    expect(describeMessagingError(new Error('Extension context invalidated.'))).toMatch(/reloaded/);
    expect(describeMessagingError(new Error('HTTP 500'))).toBe('HTTP 500');
  });
});

describe('withTimeout', () => {
  it('passes through results', async () => {
    await expect(withTimeout(Promise.resolve('x'), 50, 'late')).resolves.toBe('x');
    await expect(withTimeout(Promise.reject(new Error('bad')), 50, 'late')).rejects.toThrow('bad');
  });

  it('rejects a promise that never settles', async () => {
    vi.useFakeTimers();
    try {
      const p = withTimeout(new Promise(() => undefined), 1000, 'late');
      const check = expect(p).rejects.toBeInstanceOf(TimeoutError);
      await vi.advanceTimersByTimeAsync(1000);
      await check;
    } finally {
      vi.useRealTimers();
    }
  });

  it('is disabled for a non-positive timeout', async () => {
    await expect(withTimeout(Promise.resolve(2), 0, 'late')).resolves.toBe(2);
  });
});

describe('supported site', () => {
  it.each([
    ['https://civitai.com/models/1', true],
    ['https://civitai.red/', true],
    ['https://civitai.green/images?x=1', true],
    ['http://civitai.com/models/1', false],
    ['https://www.civitai.com/', false],
    ['https://civitai.com:8443/', false],
    ['https://civitai.com.evil.example/', false],
    ['https://google.com/', false],
    ['chrome://extensions/', false],
    ['about:blank', false],
    ['not a url', false],
    ['', false],
  ])('%s -> %s', (url, expected) => {
    expect(isSupportedSiteUrl(url)).toBe(expected);
  });

  it('classifies the active tab', () => {
    expect(classifyTabSite('https://civitai.red/models/5', false)).toBe('supported');
    expect(classifyTabSite('https://www.google.com/', false)).toBe('unsupported');
    // Hidden URL: only certain when a Civitai tab would have shown its URL.
    expect(classifyTabSite(undefined, true)).toBe('unsupported');
    expect(classifyTabSite(undefined, false)).toBe('unknown');
    expect(classifyTabSite(null, false)).toBe('unknown');
  });
});
