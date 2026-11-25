/**
 * The fork's Host check (anti DNS-rebinding): a request to a LoRA Manager
 * route whose `Host` is a domain name that is neither loopback nor listed in
 * the setting `allowed_hosts` answers HTTP 403 `{success: false, error:
 * 'Host not allowed: <host>. ...', code: 'host_not_allowed'}`. IP addresses,
 * `localhost` and `*.localhost` are always allowed. The extension must tell
 * this apart from ComfyUI's origin check and the request guard, stop after
 * the first rejection, and hint at it on the settings page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { hostCheckHint, HOST_CHECK_HINT } from '@/lib/address';
import { LmApi, LmApiError } from '@/lib/api';
import {
  classifyError,
  errorFields,
  hostNotAllowedMessage,
  isCsrfBlockedBody,
  isHostNotAllowedBody,
  kindForStatus,
  kindFromMessage,
} from '@/lib/error-kind';
import { connectionStatusLine, describeFailure, statusIndicator } from '@/lib/popup-state';

const BASE = 'http://comfy.lan:8188';
const HOST_BODY = {
  success: false,
  error: 'Host not allowed: comfy.lan. Add it to the LoRA Manager setting allowed_hosts if you access ComfyUI through this hostname.',
  code: 'host_not_allowed',
};
const CSRF_BODY = { success: false, error: 'Cross-site request blocked: x', code: 'csrf_blocked' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('host_not_allowed classification', () => {
  it('recognises the body only by its code', () => {
    expect(isHostNotAllowedBody(HOST_BODY)).toBe(true);
    expect(isHostNotAllowedBody({ success: false, error: 'Host not allowed: x' })).toBe(false);
    expect(isHostNotAllowedBody(CSRF_BODY)).toBe(false);
    expect(isHostNotAllowedBody('host_not_allowed')).toBe(false);
    expect(isHostNotAllowedBody(null)).toBe(false);
    expect(isHostNotAllowedBody(undefined)).toBe(false);
    expect(isCsrfBlockedBody(HOST_BODY)).toBe(false);
  });

  it('keeps a bare 403 as the origin check and csrf_blocked as the request guard', () => {
    expect(kindForStatus(403)).toBe('forbidden');
    expect(classifyError({ error: 'nope', status: 403 }).kind).toBe('forbidden');
    expect(kindFromMessage('HTTP 403: LoRA Manager blocked the request as cross-site (csrf_blocked).').kind).toBe('csrf-blocked');
    expect(kindFromMessage('HTTP 403: ComfyUI rejected the request (origin check).').kind).toBe('forbidden');
  });

  it('recognises the message text (string fallback)', () => {
    expect(kindFromMessage(hostNotAllowedMessage('comfy.lan'))).toEqual({ kind: 'host-not-allowed', status: 403 });
    expect(kindFromMessage('Host not allowed: comfy.lan. Add it to ...').kind).toBe('host-not-allowed');
    expect(classifyError({ error: 'Host not allowed: comfy.lan.', status: 403 }).kind).toBe('host-not-allowed');
  });

  it('survives the background -> popup wire format', () => {
    const err = new LmApiError('HTTP 403: refused', 403, { kind: 'host-not-allowed', endpoint: '/api/lm/health-check' });
    const wire = JSON.parse(JSON.stringify({ ok: false, ...errorFields(err) }));
    expect(wire.errorKind).toBe('host-not-allowed');
    expect(classifyError(wire)).toMatchObject({ kind: 'host-not-allowed', status: 403, endpoint: '/api/lm/health-check' });
  });

  it('message names the host, both fixes, the setting and the env var', () => {
    const msg = hostNotAllowedMessage('comfy.lan');
    expect(msg).toMatch(/^HTTP 403: /);
    expect(msg).toMatch(/comfy\.lan/);
    expect(msg).toMatch(/host_not_allowed/);
    expect(msg).toMatch(/IP address/);
    expect(msg).toMatch(/127\.0\.0\.1/);
    expect(msg).toMatch(/allowed_hosts/);
    expect(msg).toMatch(/LORA_MANAGER_ALLOWED_HOSTS/);
    expect(msg).toMatch(/comma-separated/);
    expect(msg).not.toMatch(/enable-cors-header/);
    // Without a (usable) host the message still reads well.
    expect(hostNotAllowedMessage()).toMatch(/refuses this hostname/);
    expect(hostNotAllowedMessage('<script>')).not.toMatch(/<script>/);
  });
});

describe('LmApi and a host_not_allowed 403', () => {
  const api = new LmApi(BASE);

  it('-> host-not-allowed with the host from the backend message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(HOST_BODY, 403)));
    const err = await api.healthCheck().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LmApiError);
    expect(err).toMatchObject({ kind: 'host-not-allowed', status: 403, endpoint: '/api/lm/health-check' });
    const msg = (err as Error).message;
    expect(msg).toMatch(/^HTTP 403: /);
    expect(msg).toMatch(/comfy\.lan/);
    expect(msg).toMatch(/allowed_hosts/);
  });

  it('is thrown on reads and state-changing routes alike', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(HOST_BODY, 403)));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'host-not-allowed' });
    await expect(api.modelVersionsStatus(1)).rejects.toMatchObject({ kind: 'host-not-allowed' });
    await expect(api.addToQueue({ downloadId: 'd', modelId: 1 })).rejects.toMatchObject({ kind: 'host-not-allowed' });
  });

  it('throws even where error bodies are normally returned', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(HOST_BODY, 403)));
    await expect(api.pause('d')).rejects.toMatchObject({ kind: 'host-not-allowed', endpoint: '/api/lm/pause-download' });
    await expect(api.resume('d')).rejects.toMatchObject({ kind: 'host-not-allowed' });
    await expect(api.cancel('d')).rejects.toMatchObject({ kind: 'host-not-allowed' });
    await expect(api.progress('d')).rejects.toMatchObject({ kind: 'host-not-allowed' });
  });

  it('other 403 bodies keep their old kinds', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(CSRF_BODY, 403)));
    await expect(api.removeFromQueue('d')).rejects.toMatchObject({ kind: 'csrf-blocked' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Forbidden', { status: 403 })));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'forbidden' });
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false, error: 'no', code: 'other' }, 403)));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('a host_not_allowed code on another status is not treated as the Host check', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(HOST_BODY, 500)));
    await expect(api.getQueue()).rejects.toMatchObject({ kind: 'server-error' });
  });
});

describe('host-not-allowed in the popup and options page', () => {
  const failure = classifyError(new LmApiError(hostNotAllowedMessage('comfy.lan'), 403, { kind: 'host-not-allowed', endpoint: '/api/lm/health-check' }));

  it('has its own status, banner and status line', () => {
    const ind = statusIndicator({ phase: 'failed', backendUrl: BASE, failure, healthOk: false });
    expect(ind.cls).toBe('err');
    expect(ind.label).toMatch(/LoRA Manager/);
    expect(ind.label).toMatch(/hostname/i);
    expect(ind.label).not.toMatch(/ComfyUI|cross-site/);

    const view = describeFailure(failure, BASE);
    expect(view.tone).toBe('err');
    expect(view.heading).toMatch(/Host not allowed/);
    expect(view.detail).toMatch(/host_not_allowed/);
    expect(view.hint).toMatch(/IP address/);
    expect(view.hint).toMatch(/allowed_hosts/);
    expect(view.hint).toMatch(/LORA_MANAGER_ALLOWED_HOSTS/);
    expect(view.hint).not.toMatch(/enable-cors-header|Update LoRA Manager/);

    const line = connectionStatusLine(
      { ok: true, value: { ok: false, backendUrl: BASE, error: hostNotAllowedMessage('comfy.lan'), errorKind: 'host-not-allowed', status: 403 } },
      BASE,
    );
    expect(line.cls).toBe('err');
    expect(line.text).toMatch(/refuses this hostname/);
    expect(line.text).toMatch(/allowed_hosts/);
    expect(line.text).toMatch(/LORA_MANAGER_ALLOWED_HOSTS/);
  });

  it('csrf-blocked and the origin check keep their texts', () => {
    const csrf = describeFailure(classifyError(new LmApiError('HTTP 403: x', 403, { kind: 'csrf-blocked' })), BASE);
    expect(csrf.heading).toMatch(/cross-site/);
    const plain = describeFailure(classifyError(new LmApiError('HTTP 403: x', 403)), BASE);
    expect(plain.heading).toMatch(/origin check/);
  });
});

describe('background with a Host-checking backend', () => {
  beforeEach(() => vi.restoreAllMocks());

  async function refusingBackend() {
    fakeBrowser.reset();
    vi.resetModules();
    const paths: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        paths.push(new URL(String(input)).pathname);
        return json(HOST_BODY, 403);
      }),
    );
    await fakeBrowser.storage.local.set({ settings: { backendUrl: BASE } });
    const queue = await import('@/background/queue');
    return { queue, paths };
  }

  it('a batch stops after the first wave and reports every item', async () => {
    const { queue, paths } = await refusingBackend();
    const items = Array.from({ length: 10 }, (_, i) => ({
      modelId: 1,
      versionId: 100 + i,
      modelName: 'M',
      versionName: `v${i}`,
      thumbnailUrl: 't',
      startNow: false,
    }));
    const results = await queue.enqueueMany(items);
    expect(results).toHaveLength(10);
    for (const r of results) expect(r.error).toMatch(/allowed_hosts/);
    // At most one wave of concurrent adds (3), plus the single queue refresh afterwards.
    expect(paths.filter((p) => p === '/api/lm/downloads/queue/add').length).toBeLessThanOrEqual(3);
  });

  it('queue actions and pause-all fail once without fallback calls', async () => {
    for (const action of ['pause', 'resume', 'cancel'] as const) {
      const { queue, paths } = await refusingBackend();
      const err = await queue.queueAction(action, 'd1', 1).catch((e: unknown) => e);
      expect(err, action).toMatchObject({ kind: 'host-not-allowed', status: 403 });
      expect(paths, action).toHaveLength(1);
    }
    const { queue } = await refusingBackend();
    await expect(queue.setQueuePaused(true)).rejects.toMatchObject({ kind: 'host-not-allowed' });
  });

  it('a queue refresh fails with one request (no retries)', async () => {
    const { queue, paths } = await refusingBackend();
    await expect(queue.refresh()).rejects.toMatchObject({ kind: 'host-not-allowed' });
    expect(paths).toEqual(['/api/lm/downloads/queue']);
  });

  it('is not retried by the version-list cache', async () => {
    fakeBrowser.reset();
    vi.resetModules();
    const cache = await import('@/background/status-cache');
    const { LmApiError: Err } = await import('@/lib/api');
    expect(cache.transient(new Err('HTTP 403: x', 403, { kind: 'host-not-allowed' }))).toBe(false);
  });
});

describe('settings page hint for hostnames', () => {
  it('shows for a domain name', () => {
    for (const addr of ['http://comfy.lan:8188', 'comfy.lan:8188', 'https://comfy.example.com', 'http://comfy:8188', 'http://localhost.example.com']) {
      expect(hostCheckHint(addr), addr).toBe(HOST_CHECK_HINT);
    }
  });

  it('does not show for IP addresses, localhost or *.localhost', () => {
    for (const addr of [
      'http://127.0.0.1:8188',
      '8188',
      '192.168.1.20:8000',
      'http://[::1]:8188',
      'http://[fe80::1]:8188',
      'http://localhost:8188',
      'http://LOCALHOST:8188',
      'http://comfy.localhost:8188',
    ]) {
      expect(hostCheckHint(addr), addr).toBeNull();
    }
  });

  it('does not show for an invalid or empty address', () => {
    expect(hostCheckHint('')).toBeNull();
    expect(hostCheckHint('ftp://comfy.lan')).toBeNull();
  });

  it('has the agreed wording', () => {
    expect(HOST_CHECK_HINT).toBe(
      "If LoRA Manager refuses the connection with 'Host not allowed', add this hostname to LoRA Manager's allowed_hosts setting or use the IP address.",
    );
  });

  it('is wired under the address field as an accessible description', async () => {
    // No @types/node in this project: load node:fs untyped (tests run in Node).
    const fsName = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync(p: URL, enc: 'utf8'): string };
    const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
    const html = read('../src/entrypoints/options/index.html');
    expect(html).toMatch(/<input id="address"[^>]*aria-describedby="[^"]*\bhost-hint\b/);
    expect(html).toMatch(/<p class="hint" id="host-hint" hidden><\/p>/);
    const main = read('../src/entrypoints/options/main.ts');
    expect(main).toMatch(/hostCheckHint\(/);
  });
});
