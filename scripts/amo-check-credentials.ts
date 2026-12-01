/**
 * `bun scripts/amo-check-credentials.ts`: a read-only check of the AMO API
 * credentials before anything is submitted. It never uploads, never creates
 * a version and so never uses up a version number.
 *
 * Environment:
 * - AMO_JWT_ISSUER, AMO_JWT_SECRET (required): the AMO API key ("JWT issuer")
 *   and secret. Read only from the environment; never printed.
 * - TARGET_VERSION (optional): fail when this version already exists on AMO.
 * - DRY_RUN=true (optional): an existing TARGET_VERSION is only a warning.
 * - ALLOW_NEW_ADDON=1 (optional): first-submission mode (the release workflow
 *   sets it from the repository variable AMO_FIRST_SUBMISSION or the
 *   new_addon input). An add-on id that does not exist on AMO yet is then
 *   accepted (the profile check still verifies the credentials); an add-on
 *   that already exists fails a real release (the flag was left on) and is
 *   only a warning in a dry run.
 *
 * Requests (GET only, `Authorization: JWT <token>`, a fresh token per request):
 * 1. /api/v5/accounts/profile/ (are the credentials valid?)
 *    https://mozilla.github.io/addons-server/topics/api/auth.html
 * 2. /api/v5/addons/addon/<add-on id>/versions/?filter=all_with_unlisted
 *    (is this account an author of the add-on, which versions exist?)
 *    https://mozilla.github.io/addons-server/topics/api/addons.html
 *
 * Output: HTTP status codes, whether each call succeeded, the add-on id and
 * the existing version numbers. Never the credentials, the token, request
 * headers or response bodies.
 */
import { GECKO_ID } from '../config/manifest';

export const AMO_API = 'https://addons.mozilla.org/api/v5/';
/** AMO allows at most 5 minutes; one minute is plenty for one request. */
const TOKEN_LIFETIME_S = 60;
const MAX_PAGES = 20;

type Env = Record<string, string | undefined>;

export type CheckOptions = {
  issuer: string;
  secret: string;
  addonId: string;
  /** Fail (or warn, with dryRun) when this version already exists on AMO. */
  targetVersion?: string;
  dryRun?: boolean;
  /** First-submission mode: accept a 404 for the add-on; an existing add-on fails (warns in a dry run). */
  allowNewAddon?: boolean;
  fetch: typeof globalThis.fetch;
  log: (line: string) => void;
};

export type CheckResult = { ok: boolean; versions: string[] };

function base64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlJson(value: unknown): string {
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}

/** An AMO API JWT: HS256, claims iss / jti (random nonce) / iat / exp = iat + 60 s. */
export async function makeJwt(issuer: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = base64urlJson({ alg: 'HS256', typ: 'JWT' });
  const payload = base64urlJson({
    iss: issuer,
    jti: base64url(crypto.getRandomValues(new Uint8Array(18))),
    iat: nowSeconds,
    exp: nowSeconds + TOKEN_LIFETIME_S,
  });
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
}

/** The credentials from AMO_JWT_ISSUER / AMO_JWT_SECRET; the error names missing variables only. */
export function credentialsFromEnv(env: Env): { issuer: string; secret: string } {
  const issuer = env.AMO_JWT_ISSUER?.trim() ?? '';
  const secret = env.AMO_JWT_SECRET?.trim() ?? '';
  const missing = [!issuer && 'AMO_JWT_ISSUER', !secret && 'AMO_JWT_SECRET'].filter(Boolean);
  if (missing.length > 0) throw new Error(`missing environment variable(s): ${missing.join(', ')}`);
  return { issuer, secret };
}

/** TARGET_VERSION, DRY_RUN and ALLOW_NEW_ADDON from the environment. */
export function flagsFromEnv(env: Env): { targetVersion: string | undefined; dryRun: boolean; allowNewAddon: boolean } {
  const truthy = (v: string | undefined) => v === '1' || v?.toLowerCase() === 'true';
  return {
    targetVersion: env.TARGET_VERSION?.trim() || undefined,
    dryRun: truthy(env.DRY_RUN),
    allowNewAddon: truthy(env.ALLOW_NEW_ADDON),
  };
}

/** GET with a fresh JWT. Returns the status and (for 2xx) the parsed JSON; never logs either body or headers. */
async function get(o: CheckOptions, url: string): Promise<{ status: number; json?: unknown }> {
  if (!url.startsWith(AMO_API)) throw new Error('refusing to send credentials outside addons.mozilla.org/api/v5/');
  const token = await makeJwt(o.issuer, o.secret);
  const res = await o.fetch(url, { method: 'GET', headers: { Authorization: `JWT ${token}`, Accept: 'application/json' } });
  if (!res.ok) return { status: res.status };
  return { status: res.status, json: (await res.json()) as unknown };
}

type VersionPage = { next?: unknown; results?: { version?: unknown }[] };

/** Run the check; every line goes through `log` (GitHub annotations for problems). */
export async function checkAmo(o: CheckOptions): Promise<CheckResult> {
  const fail = (msg: string, versions: string[] = []): CheckResult => {
    o.log(`::error::${msg}`);
    return { ok: false, versions };
  };

  try {
    // 1. Credentials.
    const profile = await get(o, `${AMO_API}accounts/profile/`);
    if (profile.status === 401 || profile.status === 403) {
      return fail(
        `AMO profile check: HTTP ${profile.status}. The AMO API credentials were rejected: check the AMO_JWT_ISSUER / AMO_JWT_SECRET secrets (Developer Hub > Manage API Keys).`,
      );
    }
    if (profile.json === undefined) return fail(`AMO profile check: HTTP ${profile.status} (unexpected).`);
    o.log(`AMO profile check: HTTP ${profile.status}, credentials OK.`);

    // 2. The add-on and its versions (unlisted included; needs author rights).
    const versions: string[] = [];
    let url: string | undefined =
      `${AMO_API}addons/addon/${encodeURIComponent(o.addonId)}/versions/?filter=all_with_unlisted&page_size=50`;
    for (let page = 0; url && page < MAX_PAGES; page++) {
      const res = await get(o, url);
      if (res.status === 404 && page === 0) {
        if (o.allowNewAddon) {
          o.log(`AMO add-on ${o.addonId}: HTTP 404.`);
          o.log(
            `::notice title=First AMO submission::Add-on ${o.addonId} does not exist yet: this will be a first submission. The AMO signing job is skipped in first-submission mode: submit this version by hand (Developer Hub > Submit a New Add-on > On your own) with the -firefox.zip and -sources.zip from the GitHub Release, then delete the AMO_FIRST_SUBMISSION repository variable.`,
          );
          return { ok: true, versions };
        }
        return fail(
          `AMO add-on ${o.addonId}: HTTP 404, not found (or not visible to this account). Check the add-on id in config/manifest.ts. For the first submission of a new id set the repository variable AMO_FIRST_SUBMISSION to true (or run the workflow with new_addon: true) and submit the first version by hand in the Developer Hub (docs/DEVELOPMENT.md: Migrating ...).`,
        );
      }
      if (res.status === 401 || res.status === 403) {
        return fail(
          `AMO add-on ${o.addonId}: HTTP ${res.status}. This account is not an author of the add-on (no permission): use API keys of an account listed as a developer of it.`,
        );
      }
      if (res.json === undefined) return fail(`AMO add-on ${o.addonId}: HTTP ${res.status} (unexpected).`);
      if (page === 0) {
        o.log(`AMO add-on ${o.addonId}: HTTP ${res.status}, found.`);
        if (o.allowNewAddon) {
          const msg = `Add-on ${o.addonId} already exists on AMO, but first-submission mode is on: delete the AMO_FIRST_SUBMISSION repository variable (or set it to false; for a manual run turn new_addon off) so this release is verified and signed normally.`;
          if (!o.dryRun) return fail(msg);
          o.log(`::warning::${msg}`);
        }
      }
      const body = res.json as VersionPage;
      for (const v of body.results ?? []) if (typeof v.version === 'string') versions.push(v.version);
      const next = typeof body.next === 'string' ? body.next : undefined;
      if (next && !next.startsWith(AMO_API)) return fail('AMO returned a pagination link outside addons.mozilla.org/api/v5/.');
      url = next;
    }
    o.log(`Existing versions on AMO: ${versions.length > 0 ? versions.join(', ') : '(none)'}`);

    // 3. The version about to be submitted.
    if (o.targetVersion) {
      if (versions.includes(o.targetVersion)) {
        const msg = `Version ${o.targetVersion} already exists on AMO. AMO accepts a version number only once: bump to the next patch version (see docs/DEVELOPMENT.md, Versions and releases).`;
        if (o.dryRun) {
          o.log(`::warning::${msg}`);
          return { ok: true, versions };
        }
        return fail(msg, versions);
      }
      o.log(`Version ${o.targetVersion} is not on AMO yet (deleted versions are not visible to this check).`);
    }
    return { ok: true, versions };
  } catch (e) {
    // Network errors: the message names the host problem, never the request headers.
    return fail(`AMO check failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

if ((import.meta as { main?: boolean }).main) {
  type Proc = { env: Env; exit(c: number): never };
  const proc: Proc = (globalThis as unknown as { process: Proc }).process;
  let credentials: { issuer: string; secret: string };
  try {
    credentials = credentialsFromEnv(proc.env);
  } catch (e) {
    console.log(`::error::AMO credential check: ${e instanceof Error ? e.message : String(e)}`);
    proc.exit(1);
  }
  const result = await checkAmo({
    ...credentials,
    ...flagsFromEnv(proc.env),
    addonId: GECKO_ID,
    fetch: globalThis.fetch,
    log: (line) => console.log(line),
  });
  proc.exit(result.ok ? 0 : 1);
}
