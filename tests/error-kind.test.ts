import { afterEach, describe, expect, it, vi } from 'vitest';
import { LmApi, LmApiError } from '@/lib/api';
import {
  ClassifiedError,
  classifyError,
  describeMessagingError,
  errorFields,
  kindForStatus,
  kindFromMessage,
} from '@/lib/error-kind';

describe('kindForStatus', () => {
  it.each([
    [0, 'unreachable'],
    [403, 'forbidden'],
    [404, 'not-supported'],
    [405, 'not-supported'],
    [400, 'server-error'],
    [500, 'server-error'],
    [503, 'server-error'],
    [200, 'bad-response'],
  ] as const)('%i -> %s', (status, kind) => {
    expect(kindForStatus(status)).toBe(kind);
  });
});

describe('classifyError', () => {
  it('uses the kind of a classified error', () => {
    expect(classifyError(new ClassifiedError('gone', 'service-worker'))).toEqual({ kind: 'service-worker', message: 'gone' });
  });

  it('uses LmApiError kind, status and endpoint', () => {
    const err = new LmApiError('HTTP 500: boom', 500, { endpoint: '/api/lm/downloads/queue' });
    expect(classifyError(err)).toEqual({ kind: 'server-error', message: 'HTTP 500: boom', status: 500, endpoint: '/api/lm/downloads/queue' });
    expect(classifyError(new LmApiError('Backend unreachable (x)', 0)).kind).toBe('unreachable');
    expect(classifyError(new LmApiError('Unexpected response', 200, { kind: 'bad-response' })).kind).toBe('bad-response');
  });

  it('reads the wire shape (errorKind/status)', () => {
    expect(classifyError({ ok: false, error: 'HTTP 404: Not Found', errorKind: 'not-supported', status: 404, endpoint: '/x' })).toEqual({
      kind: 'not-supported',
      message: 'HTTP 404: Not Found',
      status: 404,
      endpoint: '/x',
    });
  });

  it('derives the kind from a bare status', () => {
    expect(classifyError({ error: 'nope', status: 403 }).kind).toBe('forbidden');
  });

  it('ignores an invalid errorKind', () => {
    expect(classifyError({ error: 'HTTP 502: bad gateway', errorKind: 'bogus' })).toEqual({
      kind: 'server-error',
      message: 'HTTP 502: bad gateway',
      status: 502,
    });
  });

  it('round-trips through the wire fields', () => {
    const err = new LmApiError('HTTP 403: rejected', 403, { endpoint: '/api/lm/health-check' });
    const wire = JSON.parse(JSON.stringify({ ok: false, ...errorFields(err) }));
    expect(classifyError(wire)).toEqual({ kind: 'forbidden', message: 'HTTP 403: rejected', status: 403, endpoint: '/api/lm/health-check' });
  });
});

describe('kindFromMessage (string fallback)', () => {
  it.each([
    ['Could not establish connection. Receiving end does not exist.', 'service-worker'],
    ['Extension context invalidated.', 'service-worker'],
    ['The background service did not respond in time', 'service-worker'],
    ['HTTP 403: ComfyUI rejected the request (origin check).', 'forbidden'],
    ['HTTP 404: Not Found', 'not-supported'],
    ['HTTP 500: boom', 'server-error'],
    ['Backend unreachable (http://127.0.0.1:8188)', 'unreachable'],
    ['Backend timeout (http://127.0.0.1:8188)', 'unreachable'],
    ['TypeError: Failed to fetch', 'unreachable'],
    ['NetworkError when attempting to fetch resource.', 'unreachable'],
    ['Unexpected response (not JSON)', 'bad-response'],
    ['Unexpected token < in JSON at position 0', 'bad-response'],
    ['something odd', 'unknown'],
  ] as const)('%s -> %s', (msg, kind) => {
    expect(kindFromMessage(msg).kind).toBe(kind);
  });

  it('keeps the HTTP status', () => {
    expect(kindFromMessage('HTTP 502: bad gateway')).toEqual({ kind: 'server-error', status: 502 });
  });

  it('describeMessagingError stays classifiable', () => {
    const text = describeMessagingError(new Error('Could not establish connection. Receiving end does not exist.'));
    expect(kindFromMessage(text).kind).toBe('service-worker');
  });
});

describe('LmApi error kinds', () => {
  afterEach(() => vi.unstubAllGlobals());
  const api = new LmApi('http://127.0.0.1:8188');
  const respond = (body: string, status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));

  it('network failure -> unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'unreachable', status: 0, endpoint: '/api/lm/downloads/queue' });
  });

  it('403 -> forbidden', async () => {
    respond('Forbidden', 403);
    await expect(api.healthCheck()).rejects.toMatchObject({ kind: 'forbidden', status: 403, endpoint: '/api/lm/health-check' });
  });

  it('404 -> not-supported', async () => {
    respond('404: Not Found', 404);
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'not-supported', status: 404 });
  });

  it('500 -> server-error with the backend message', async () => {
    respond(JSON.stringify({ success: false, error: 'queue table locked' }), 500);
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'server-error', status: 500, message: 'HTTP 500: queue table locked' });
  });

  it('invalid JSON -> bad-response', async () => {
    respond('<html>hello</html>', 200);
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'bad-response', status: 200 });
  });
});
