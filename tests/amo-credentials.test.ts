/**
 * scripts/amo-check-credentials.ts: the read-only AMO credential check that
 * runs before any submission. All network calls are mocked here.
 */
import { describe, expect, it } from 'vitest';
import { GECKO_ID } from '../config/manifest';
import { AMO_API, checkAmo, credentialsFromEnv, flagsFromEnv, makeJwt, type CheckOptions } from '../scripts/amo-check-credentials';

const ISSUER = 'user:12345:67';
const SECRET = 'not-a-real-secret-0123456789abcdef0123456789abcdef0123456789abcdef';
const ADDON = GECKO_ID;

function b64urlDecode(part: string): string {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4);
  return atob(b64);
}

function decode(token: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const [h, p] = token.split('.');
  return { header: JSON.parse(b64urlDecode(h!)), payload: JSON.parse(b64urlDecode(p!)) };
}

async function hs256(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return btoa(String.fromCharCode(...sig))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

type Call = { url: string; auth: string | null; method: string };
type Route = { status: number; body?: unknown };

/** A fetch mock answering by URL; records every call (including the Authorization header). */
function mockFetch(routes: Record<string, Route>) {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, auth: headers.get('Authorization'), method: init?.method ?? 'GET' });
    const route = routes[url] ?? { status: 404, body: { detail: 'Not found.' } };
    return new Response(JSON.stringify(route.body ?? {}), {
      status: route.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const PROFILE = `${AMO_API}accounts/profile/`;
const VERSIONS = `${AMO_API}addons/addon/${encodeURIComponent(ADDON)}/versions/?filter=all_with_unlisted&page_size=50`;

function versionsPage(versions: string[], next: string | null = null): Route {
  return {
    status: 200,
    body: { count: versions.length, next, previous: null, results: versions.map((version, id) => ({ id, version })) },
  };
}

const PROFILE_OK: Route = { status: 200, body: { id: 1, username: 'secret-username', email: 'private@example.com' } };

async function run(routes: Record<string, Route>, over: Partial<CheckOptions> = {}) {
  const { fetch, calls } = mockFetch(routes);
  const lines: string[] = [];
  const result = await checkAmo({
    issuer: ISSUER,
    secret: SECRET,
    addonId: ADDON,
    fetch,
    log: (l) => lines.push(l),
    ...over,
  });
  return { result, calls, lines, output: lines.join('\n') };
}

describe('makeJwt', () => {
  it('builds an HS256 JWT with iss, a jti nonce, iat and exp (at most 60 s later)', async () => {
    const token = await makeJwt(ISSUER, SECRET, 1_800_000_000);
    const parts = token.split('.');
    expect(parts).toHaveLength(3);
    for (const p of parts) expect(p).toMatch(/^[A-Za-z0-9_-]+$/);
    const { header, payload } = decode(token);
    expect(header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'iss', 'jti']);
    expect(payload.iss).toBe(ISSUER);
    expect(payload.iat).toBe(1_800_000_000);
    const life = (payload.exp as number) - (payload.iat as number);
    expect(life).toBeGreaterThan(0);
    expect(life).toBeLessThanOrEqual(60);
    expect(String(payload.jti).length).toBeGreaterThanOrEqual(16);
  });

  it('signs header.payload with HMAC-SHA256 of the secret', async () => {
    const token = await makeJwt(ISSUER, SECRET);
    const [h, p, s] = token.split('.');
    expect(s).toBe(await hs256(SECRET, `${h}.${p}`));
    expect(s).not.toBe(await hs256('another secret', `${h}.${p}`));
  });

  it('uses a fresh jti for every token', async () => {
    const tokens = await Promise.all(Array.from({ length: 20 }, () => makeJwt(ISSUER, SECRET, 1_800_000_000)));
    expect(new Set(tokens.map((t) => decode(t).payload.jti)).size).toBe(20);
  });

  it('defaults iat to the current time', async () => {
    const before = Math.floor(Date.now() / 1000);
    const { payload } = decode(await makeJwt(ISSUER, SECRET));
    expect(payload.iat as number).toBeGreaterThanOrEqual(before - 1);
    expect(payload.iat as number).toBeLessThanOrEqual(before + 5);
  });
});

describe('credentialsFromEnv', () => {
  it('reads AMO_JWT_ISSUER and AMO_JWT_SECRET', () => {
    expect(credentialsFromEnv({ AMO_JWT_ISSUER: ISSUER, AMO_JWT_SECRET: SECRET })).toEqual({
      issuer: ISSUER,
      secret: SECRET,
    });
  });

  it('names the missing variables (and never their values)', () => {
    expect(() => credentialsFromEnv({})).toThrow(/AMO_JWT_ISSUER.*AMO_JWT_SECRET/);
    expect(() => credentialsFromEnv({ AMO_JWT_ISSUER: ISSUER, AMO_JWT_SECRET: '  ' })).toThrow(/AMO_JWT_SECRET/);
    try {
      credentialsFromEnv({ AMO_JWT_ISSUER: ISSUER });
    } catch (e) {
      expect(String(e)).not.toContain(ISSUER);
    }
  });
});

describe('flagsFromEnv', () => {
  it('reads TARGET_VERSION, DRY_RUN and ALLOW_NEW_ADDON', () => {
    expect(flagsFromEnv({ TARGET_VERSION: '0.4.0', DRY_RUN: 'true', ALLOW_NEW_ADDON: '1' })).toEqual({
      targetVersion: '0.4.0',
      dryRun: true,
      allowNewAddon: true,
    });
  });

  it('defaults to a strict check (no target, not a dry run, add-on must exist)', () => {
    expect(flagsFromEnv({})).toEqual({ targetVersion: undefined, dryRun: false, allowNewAddon: false });
    expect(flagsFromEnv({ TARGET_VERSION: '', DRY_RUN: 'false', ALLOW_NEW_ADDON: '0' })).toEqual({
      targetVersion: undefined,
      dryRun: false,
      allowNewAddon: false,
    });
  });
});

describe('checkAmo', () => {
  it('calls only the two read-only endpoints, with GET and a JWT Authorization header', async () => {
    const { result, calls } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1', '0.3.0']) });
    expect(result.ok).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([PROFILE, VERSIONS]);
    for (const c of calls) {
      expect(c.method).toBe('GET');
      expect(c.auth).toMatch(/^JWT [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      expect(c.url.startsWith('https://addons.mozilla.org/api/v5/')).toBe(true);
    }
    // A fresh token (new jti) per request.
    expect(calls[0]!.auth).not.toBe(calls[1]!.auth);
  });

  it('reports the add-on id and the existing versions', async () => {
    const { result, output } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1', '0.3.0']) });
    expect(result.versions).toEqual(['0.3.1', '0.3.0']);
    expect(output).toContain(ADDON);
    expect(output).toContain('0.3.1, 0.3.0');
    expect(output).toMatch(/HTTP 200/);
  });

  it('never logs the secret, the token, the Authorization header or the response bodies', async () => {
    const { calls, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1']) },
      { targetVersion: '0.3.1' },
    );
    expect(output).not.toContain(SECRET);
    expect(output).not.toContain('Authorization');
    expect(output).not.toContain('secret-username');
    expect(output).not.toContain('private@example.com');
    for (const c of calls) {
      const token = c.auth!.slice('JWT '.length);
      expect(output).not.toContain(token);
      for (const part of token.split('.')) expect(output).not.toContain(part);
    }
  });

  it('fails on 401 from the profile call (bad credentials) without calling anything else', async () => {
    const { result, calls, output } = await run({ [PROFILE]: { status: 401, body: { detail: 'bad' } } });
    expect(result.ok).toBe(false);
    expect(calls).toHaveLength(1);
    expect(output).toMatch(/HTTP 401/);
    expect(output).toMatch(/credentials/i);
    expect(output).not.toContain('bad');
  });

  it('fails on 403 from the profile call', async () => {
    const { result, output } = await run({ [PROFILE]: { status: 403 } });
    expect(result.ok).toBe(false);
    expect(output).toMatch(/HTTP 403/);
  });

  it('fails on 401/403 from the versions call (no permission on this add-on)', async () => {
    for (const status of [401, 403]) {
      const { result, output } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: { status } });
      expect(result.ok).toBe(false);
      expect(output).toMatch(new RegExp(`HTTP ${status}`));
      expect(output).toMatch(/not an author|no permission/i);
    }
  });

  it('fails on 404 from the versions call (add-on missing or not visible)', async () => {
    const { result, output } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: { status: 404 } });
    expect(result.ok).toBe(false);
    expect(output).toMatch(/HTTP 404/);
    expect(output).toMatch(/not found/i);
    expect(output).toContain(ADDON);
  });

  it('accepts a missing add-on only with allowNewAddon (first submission of a new id)', async () => {
    const { result, output } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: { status: 404 } }, { allowNewAddon: true });
    expect(result.ok).toBe(true);
    expect(result.versions).toEqual([]);
    expect(output).toMatch(/does not exist yet: this will be a first submission/);
    expect(output).toContain(ADDON);
  });

  it('without first-submission mode, a 404 still fails and names both ways to enable it', async () => {
    const { result, output } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: { status: 404 } }, { allowNewAddon: false });
    expect(result.ok).toBe(false);
    expect(output).toMatch(/::error::/);
    expect(output).toContain('AMO_FIRST_SUBMISSION');
    expect(output).toContain('new_addon');
  });

  it('in first-submission mode, a 404 passes with a notice that signing is skipped and the upload is manual', async () => {
    const { result, calls, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: { status: 404 } },
      { allowNewAddon: true, targetVersion: '0.4.0' },
    );
    expect(result.ok).toBe(true);
    // The credentials are still verified through the profile call.
    expect(calls.map((c) => c.url)).toEqual([PROFILE, VERSIONS]);
    expect(output).toMatch(/credentials OK/);
    expect(output).toMatch(/::notice[^\n]*::Add-on [^\n]* does not exist yet: this will be a first submission/);
    expect(output).toMatch(/signing job is skipped/i);
    expect(output).toMatch(/Submit a New Add-on/);
    expect(output).toMatch(/GitHub Release/);
    expect(output).not.toMatch(/::error::/);
  });

  it('in first-submission mode, an add-on that already exists fails a real release (the flag was left on)', async () => {
    const { result, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.4.0']) },
      { allowNewAddon: true, targetVersion: '0.4.1' },
    );
    expect(result.ok).toBe(false);
    expect(output).toMatch(/::error::.*already exists on AMO/);
    expect(output).toContain('AMO_FIRST_SUBMISSION');
  });

  it('in first-submission mode, an existing add-on is only a warning in a dry run', async () => {
    const { result, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.4.0']) },
      { allowNewAddon: true, targetVersion: '0.4.1', dryRun: true },
    );
    expect(result.ok).toBe(true);
    expect(output).toMatch(/::warning::.*already exists on AMO/);
  });

  it('still requires valid credentials with allowNewAddon', async () => {
    const { result } = await run({ [PROFILE]: { status: 401 } }, { allowNewAddon: true });
    expect(result.ok).toBe(false);
  });

  it('still fails on 401/403 for the add-on with allowNewAddon (someone else owns that id)', async () => {
    const { result } = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: { status: 403 } }, { allowNewAddon: true });
    expect(result.ok).toBe(false);
  });

  it('fails on other HTTP errors and on network errors', async () => {
    expect((await run({ [PROFILE]: { status: 500 } })).result.ok).toBe(false);
    const failing = (async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    }) as unknown as typeof fetch;
    const lines: string[] = [];
    const result = await checkAmo({ issuer: ISSUER, secret: SECRET, addonId: ADDON, fetch: failing, log: (l) => lines.push(l) });
    expect(result.ok).toBe(false);
    expect(lines.join('\n')).toMatch(/ENOTFOUND/);
  });

  it('fails when the target version already exists on AMO and says to bump the patch', async () => {
    const { result, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1', '0.3.0']) },
      { targetVersion: '0.3.1' },
    );
    expect(result.ok).toBe(false);
    expect(output).toMatch(/0\.3\.1 already exists/);
    expect(output).toMatch(/bump.*patch/i);
  });

  it('passes when the target version is new', async () => {
    const { result, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1', '0.3.0']) },
      { targetVersion: '0.3.2' },
    );
    expect(result.ok).toBe(true);
    expect(output).toMatch(/0\.3\.2 is not on AMO yet/);
  });

  it('only warns about an existing version in dry-run mode', async () => {
    const { result, output } = await run(
      { [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1']) },
      { targetVersion: '0.3.1', dryRun: true },
    );
    expect(result.ok).toBe(true);
    expect(output).toMatch(/::warning::.*0\.3\.1 already exists/);
  });

  it('follows pagination on addons.mozilla.org only', async () => {
    const page2 = `${AMO_API}addons/addon/${encodeURIComponent(ADDON)}/versions/?filter=all_with_unlisted&page=2&page_size=50`;
    const { result, calls } = await run({
      [PROFILE]: PROFILE_OK,
      [VERSIONS]: versionsPage(['0.3.1'], page2),
      [page2]: versionsPage(['0.1.0']),
    });
    expect(result.versions).toEqual(['0.3.1', '0.1.0']);
    expect(calls).toHaveLength(3);

    const evil = await run({ [PROFILE]: PROFILE_OK, [VERSIONS]: versionsPage(['0.3.1'], 'https://evil.example/steal') });
    expect(evil.result.ok).toBe(false);
    expect(evil.calls.map((c) => c.url)).not.toContain('https://evil.example/steal');
  });
});
