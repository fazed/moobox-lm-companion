/**
 * The backend's request guard for state-changing GET routes
 * (py/utils/request_guard.py in the LoRA Manager fork): a blocked request
 * answers HTTP 403 `{success: false, error: 'Cross-site request blocked: ...',
 * code: 'csrf_blocked'}`. ComfyUI's own origin check answers a plain 403
 * without a JSON body. The extension must tell the two apart, and it must
 * not send custom request headers (no X-LM-Client): it relies on its
 * extension-scheme Origin / Sec-Fetch-Site, and a custom header could cause
 * a CORS preflight that ComfyUI does not answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { LmApi, LmApiError } from '@/lib/api';
import { classifyError, errorFields, isCsrfBlockedBody, kindForStatus, kindFromMessage } from '@/lib/error-kind';
import { connectionStatusLine, describeFailure, statusIndicator } from '@/lib/popup-state';

const BASE = 'http://127.0.0.1:8188';
const CSRF_BODY = {
  success: false,
  error: 'Cross-site request blocked: this endpoint changes state. Same-origin pages and LoRA Manager clients must send the X-LM-Client header.',
  code: 'csrf_blocked',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('csrf_blocked classification', () => {
  it('recognises the guard body only by its code', () => {
    expect(isCsrfBlockedBody(CSRF_BODY)).toBe(true);
    expect(isCsrfBlockedBody({ success: false, error: 'Cross-site request blocked' })).toBe(false);
    expect(isCsrfBlockedBody({ code: 'other' })).toBe(false);
    expect(isCsrfBlockedBody('csrf_blocked')).toBe(false);
    expect(isCsrfBlockedBody(null)).toBe(false);
    expect(isCsrfBlockedBody(undefined)).toBe(false);
  });

  it('keeps a bare 403 status as the ComfyUI origin check', () => {
    expect(kindForStatus(403)).toBe('forbidden');
    expect(classifyError({ error: 'nope', status: 403 }).kind).toBe('forbidden');
  });

  it('recognises the csrf message text (string fallback)', () => {
    expect(kindFromMessage('HTTP 403: LoRA Manager blocked the request as cross-site (csrf_blocked).')).toEqual({
      kind: 'csrf-blocked',
      status: 403,
    });
    expect(kindFromMessage('Cross-site request blocked: this endpoint changes state.').kind).toBe('csrf-blocked');
    expect(kindFromMessage('HTTP 403: ComfyUI rejected the request (origin check).').kind).toBe('forbidden');
  });

  it('survives the background -> popup wire format', () => {
    const err = new LmApiError('HTTP 403: blocked', 403, { kind: 'csrf-blocked', endpoint: '/api/lm/downloads/queue/add' });
    const wire = JSON.parse(JSON.stringify({ ok: false, ...errorFields(err) }));
    expect(wire.errorKind).toBe('csrf-blocked');
    expect(classifyError(wire)).toMatchObject({ kind: 'csrf-blocked', status: 403, endpoint: '/api/lm/downloads/queue/add' });
  });
});

describe('LmApi and a 403', () => {
  const api = new LmApi(BASE);

  it('csrf_blocked JSON -> csrf-blocked with an explanatory message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(CSRF_BODY, 403)));
    const err = await api.addToQueue({ downloadId: 'd', modelId: 1 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LmApiError);
    expect(err).toMatchObject({ kind: 'csrf-blocked', status: 403, endpoint: '/api/lm/downloads/queue/add' });
    const msg = (err as Error).message;
    expect(msg).toMatch(/^HTTP 403: /);
    expect(msg).toMatch(/blocked .*cross-site/i);
    expect(msg).not.toMatch(/enable-cors-header/);
  });

  it('plain-text 403 -> forbidden (origin check) as before', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    const err = await api.removeFromQueue('d').catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: 'forbidden', status: 403 });
    expect((err as Error).message).toMatch(/origin check/);
  });

  it('empty and HTML 403 bodies -> forbidden', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'forbidden' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>403</html>', { status: 403 })));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('JSON 403 without the guard code -> forbidden', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false, error: 'no' }, 403)));
    await expect(api.clearQueue()).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('throws csrf_blocked even where error bodies are normally returned', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(CSRF_BODY, 403)));
    await expect(api.pause('d')).rejects.toMatchObject({ kind: 'csrf-blocked', endpoint: '/api/lm/pause-download' });
    await expect(api.resume('d')).rejects.toMatchObject({ kind: 'csrf-blocked' });
    await expect(api.cancel('d')).rejects.toMatchObject({ kind: 'csrf-blocked' });
  });
});

describe('csrf-blocked in the popup and options page', () => {
  const failure = classifyError(new LmApiError('HTTP 403: x', 403, { kind: 'csrf-blocked', endpoint: '/api/lm/downloads/queue/add' }));

  it('has its own status, banner and status line, distinct from the origin check', () => {
    const ind = statusIndicator({ phase: 'failed', backendUrl: BASE, failure, healthOk: false });
    expect(ind.cls).toBe('err');
    expect(ind.label).toMatch(/LoRA Manager/);
    expect(ind.label).not.toMatch(/ComfyUI/);

    const view = describeFailure(failure, BASE);
    expect(view.heading).toMatch(/LoRA Manager blocked the request as cross-site/);
    expect(view.hint).toMatch(/Update LoRA Manager/);
    expect(view.hint).toMatch(/reload the extension/i);
    expect(view.hint).toMatch(/proxy/);
    expect(view.hint).not.toMatch(/enable-cors-header/);

    const line = connectionStatusLine({ ok: true, value: { ok: false, backendUrl: BASE, error: 'HTTP 403: x', errorKind: 'csrf-blocked', status: 403 } }, BASE);
    expect(line.cls).toBe('err');
    expect(line.text).toMatch(/blocked the request as cross-site/);
  });

  it('keeps the origin-check text for other 403s', () => {
    const view = describeFailure(classifyError(new LmApiError('HTTP 403: x', 403)), BASE);
    expect(view.heading).toMatch(/origin check/);
    expect(view.hint).toMatch(/enable-cors-header/);
  });
});

describe('no custom request headers', () => {
  type Init = RequestInit | undefined;
  const seen: Array<{ url: string; init: Init }> = [];

  /** Every header the extension sets itself; fetch adds the browser's own later. */
  function customHeaders(init: Init): string[] {
    if (!init?.headers) return [];
    return [...new Headers(init.headers).keys()];
  }

  beforeEach(() => {
    seen.length = 0;
  });

  function record(respond: (url: string) => Response) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        seen.push({ url: String(input), init });
        return respond(String(input));
      }),
    );
  }

  it('the API client sends none on any endpoint', async () => {
    record((url) =>
      new URL(url).pathname === '/lm-ui/'
        ? new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } })
        : json({ success: true, queue: [], stats: {}, items: [], results: [], versions: [], item: { download_id: 'd' } }),
    );
    const api = new LmApi(BASE);
    await api.healthCheck();
    await api.probeModernUi();
    await api.modelVersionsStatus(1, { refresh: true });
    await api.libraryFilesOfModel('loras', 1);
    await api.checkModelsExist([1, 2]);
    await api.getQueue();
    await api.getHistory();
    await api.pauseAll();
    await api.resumeAll();
    await api.addToQueue({ downloadId: 'd', modelId: 1, modelVersionId: 2 });
    await api.progress('d');
    await api.pause('d');
    await api.resume('d');
    await api.cancel('d');
    await api.setQueueStatus('d', 'queued');
    await api.completeInQueue('d', 'canceled');
    await api.removeFromQueue('d');
    await api.moveToTop('d');
    await api.moveToEnd('d');
    await api.clearQueue();
    await api.retryFromHistory('d', 1);
    await api.retryAllFailed();
    await api.deleteHistoryItem('d', 1);
    await api.clearHistory();

    expect(seen).toHaveLength(24);
    for (const { url, init } of seen) {
      expect(init, url).toBeDefined();
      expect(init!.method, url).toBe('GET');
      expect(customHeaders(init), url).toEqual([]);
      expect(init!.credentials, url).toBe('omit');
    }
  });

  it('the background queue and status helpers send none', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    record((url) => {
      const path = new URL(url).pathname;
      if (path.endsWith('/downloads/queue/add')) {
        return json({ success: true, queued: true, duplicate: false, item: { download_id: 'n1' } });
      }
      if (path.endsWith('/model-versions-status')) return json({ success: true, modelId: 1, modelName: 'M', versions: [] });
      if (path.endsWith('/check-models-exist')) return json({ success: true, results: [] });
      if (path.endsWith('/health-check')) return json({ status: 'ok' });
      return json({
        success: true,
        queue: [{ download_id: 'd1', model_id: 1, status: 'downloading' }],
        stats: { queued: 0, downloading: 1, paused: 0, completed: 0, failed: 0, canceled: 0 },
        items: [],
        progress: 10,
      });
    });
    await fakeBrowser.storage.local.set({ settings: { backendUrl: BASE } });
    const queue = await import('@/background/queue');
    const status = await import('@/background/status-cache');
    const lmUi = await import('@/background/lm-ui');
    await queue.snapshot();
    await queue.enqueue({ modelId: 1, versionId: 2, modelName: 'M', versionName: 'v', thumbnailUrl: 't', startNow: true });
    await queue.queueAction('top', 'd1');
    await queue.setQueuePaused(true);
    await status.modelStatus(1, { wait: true });
    await status.cardsStatus([1, 2]);
    await lmUi.modernUiAvailability({ force: true });

    expect(seen.length).toBeGreaterThan(8);
    for (const { url, init } of seen) expect(customHeaders(init), url).toEqual([]);
  });
});
