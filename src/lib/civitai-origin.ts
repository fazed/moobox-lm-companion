/**
 * Which Civitai site (civitai.com / .red / .green) a model was downloaded
 * from, so links in the popup point back to that site. Pure, unit tested;
 * storage lives in origin-store.ts.
 */

export const DEFAULT_CIVITAI_ORIGIN = 'https://civitai.com';

/** The only origins links may point to (a page cannot inject anything else). */
export const KNOWN_CIVITAI_ORIGINS: readonly string[] = [
  'https://civitai.com',
  'https://civitai.red',
  'https://civitai.green',
];

/** Host match patterns for the Civitai sites (content script, permissions). */
export const CIVITAI_MATCH_PATTERNS: readonly string[] = KNOWN_CIVITAI_ORIGINS.map((o) => `${o}/*`);

/** Maximum number of remembered keys (oldest are evicted first). */
export const ORIGIN_MAP_CAP = 500;

/** Returns the origin of `url` when it is a known Civitai origin, else null. */
export function civitaiOriginOf(url: string | null | undefined): string | null {
  if (!url) return null;
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }
  return KNOWN_CIVITAI_ORIGINS.includes(origin) ? origin : null;
}

/**
 * True when `url` is on a site the content script runs on: exactly
 * https://civitai.com, https://civitai.red or https://civitai.green
 * (no subdomains, no other ports, no plain http).
 */
export function isSupportedSiteUrl(url: string | null | undefined): boolean {
  return civitaiOriginOf(url) !== null;
}

export type TabSiteStatus = 'supported' | 'unsupported' | 'unknown';

/**
 * Classify the active tab for the popup notice. `url` is the tab URL as the
 * browser reported it (undefined when the extension may not see it).
 * `canSeeCivitaiUrls`: the extension holds host access to every Civitai
 * origin, so a Civitai tab would always report its URL; a hidden URL then
 * means the tab is certainly not on Civitai. Otherwise a hidden URL is
 * 'unknown' and no notice is shown.
 */
export function classifyTabSite(url: string | null | undefined, canSeeCivitaiUrls: boolean): TabSiteStatus {
  if (url) return isSupportedSiteUrl(url) ? 'supported' : 'unsupported';
  return canSeeCivitaiUrls ? 'unsupported' : 'unknown';
}

/** Remembered origins as [key, origin] pairs, oldest first. */
export type OriginEntries = Array<[string, string]>;

export const modelKey = (modelId: number) => `m:${modelId}`;
export const versionKey = (versionId: number) => `v:${versionId}`;

/**
 * Remember `origin` for the given keys: they move to the end (most recent)
 * and the oldest entries are dropped beyond `cap`. Unknown origins are ignored.
 */
export function rememberOrigin(entries: OriginEntries, keys: string[], origin: string, cap = ORIGIN_MAP_CAP): OriginEntries {
  if (!KNOWN_CIVITAI_ORIGINS.includes(origin) || !keys.length) return entries;
  const next = entries.filter(([k]) => !keys.includes(k));
  for (const k of keys) next.push([k, origin]);
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** Keys to remember for one enqueued download. */
export function keysFor(modelId: number, versionId: number | null): string[] {
  return versionId ? [modelKey(modelId), versionKey(versionId)] : [modelKey(modelId)];
}

/** Settings value for "link to the site I downloaded from". */
export const AUTO_LINK_ORIGIN = 'auto';

/**
 * Validate the "domain for links" setting: a known Civitai origin is kept,
 * anything else ('auto', unknown hosts, garbage) means automatic.
 */
export function sanitizeLinkOrigin(raw: unknown): string {
  return typeof raw === 'string' && KNOWN_CIVITAI_ORIGINS.includes(raw) ? raw : AUTO_LINK_ORIGIN;
}

/**
 * Origin to link a model to: a fixed `override` (known origin chosen in the
 * settings) wins; otherwise the version's remembered origin, else the
 * model's, else the last used Civitai origin, else civitai.com.
 */
export function resolveOrigin(
  entries: OriginEntries,
  modelId: number | null,
  versionId: number | null,
  lastOrigin?: string | null,
  override?: string | null,
): string {
  if (override && KNOWN_CIVITAI_ORIGINS.includes(override)) return override;
  const lookup = (key: string) => {
    return entries.findLast(([k]) => k === key)?.[1] ?? null;
  };
  const candidates = [
    versionId ? lookup(versionKey(versionId)) : null,
    modelId ? lookup(modelKey(modelId)) : null,
    lastOrigin ?? null,
  ];
  return candidates.find((o): o is string => !!o && KNOWN_CIVITAI_ORIGINS.includes(o)) ?? DEFAULT_CIVITAI_ORIGIN;
}

/** Model page link on the given origin, or null without a model id. */
export function modelPageUrl(origin: string, modelId: number | null, versionId: number | null): string | null {
  if (!modelId) return null;
  const base = KNOWN_CIVITAI_ORIGINS.includes(origin) ? origin : DEFAULT_CIVITAI_ORIGIN;
  return `${base}/models/${modelId}${versionId ? `?modelVersionId=${versionId}` : ''}`;
}

/** Validate entries read from storage (drops malformed or unknown pairs). */
export function sanitizeEntries(raw: unknown): OriginEntries {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is [string, string] =>
      Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && typeof e[1] === 'string' && KNOWN_CIVITAI_ORIGINS.includes(e[1]),
  );
}
