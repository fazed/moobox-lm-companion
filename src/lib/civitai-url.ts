/** Parsing of Civitai model URLs (pure, unit tested). */

export interface ModelRef {
  modelId: number;
  /** Version from ?modelVersionId=, or null when the URL does not pin one. */
  versionId: number | null;
}

const CIVITAI_HOSTS = /(^|\.)civitai\.(com|red|green)$/i;

function toId(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Parse a Civitai model URL ("/models/123", "/models/123/slug?modelVersionId=456").
 * Relative hrefs are resolved against `base` (defaults to https://civitai.com).
 * Returns null for anything that is not a model page link.
 */
export function parseModelUrl(href: string, base = 'https://civitai.com'): ModelRef | null {
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (!CIVITAI_HOSTS.test(url.hostname)) return null;

  const match = /^\/models\/(\d+)(?:\/[^/]*)?\/?$/.exec(url.pathname);
  if (!match) return null;
  const modelId = toId(match[1]);
  if (modelId === null) return null;

  return { modelId, versionId: toId(url.searchParams.get('modelVersionId')) };
}
