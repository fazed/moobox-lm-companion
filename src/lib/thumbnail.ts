/**
 * Thumbnail URLs for queue/history rows (pure, unit tested).
 *
 * Civitai version previews can be videos. The API then hands out a URL such as
 * `https://image.civitai.com/<key>/<uuid>/original=true/123.mp4`, which an
 * <img> cannot show (it renders as an empty box). The Civitai image CDN serves
 * a still JPEG of the first frame when the options segment holds `anim=false`
 * (whatever the file extension), so video URLs on that CDN are rewritten to
 * `.../anim=false,transcode=true,width=450,optimized=true/123.jpeg`.
 */

export type ThumbnailKind = 'none' | 'image' | 'video';

/** Width of the still rendition; matches the backend's preview width so the CDN cache is shared. */
export const THUMBNAIL_WIDTH = 450;

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|mkv|ogv)$/i;
/** Civitai image CDN hosts (image.civitai.com and friends), not the site itself. */
const CIVITAI_SITE = /(^|\.)civitai\.(com|red|green)$/i;
const SITE_HOSTS = /^(www\.)?civitai\.(com|red|green)$/i;

function parse(url: string): URL | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

function isCivitaiCdn(u: URL): boolean {
  return CIVITAI_SITE.test(u.hostname) && !SITE_HOSTS.test(u.hostname);
}

/** Options segment of a CDN path ("original=true", "width=450,anim=false"), as key/value pairs. */
function options(segment: string): Map<string, string> | null {
  if (!segment.includes('=')) return null;
  const out = new Map<string, string>();
  for (const part of segment.split(',')) {
    const [k, ...rest] = part.split('=');
    if (k) out.set(k.trim().toLowerCase(), rest.join('=').trim().toLowerCase());
  }
  return out;
}

/** True when the URL points at a video (by extension, or a Civitai transcode without anim=false). */
export function isVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const u = parse(url);
  if (!u) return false;
  const segments = u.pathname.split('/');
  const last = decodeURIComponent(segments[segments.length - 1] ?? '');
  const opts = isCivitaiCdn(u) && segments.length >= 3 ? options(segments[segments.length - 2] ?? '') : null;
  if (opts?.get('anim') === 'false') return false;
  if (VIDEO_EXT.test(last)) return true;
  return opts?.get('transcode') === 'true';
}

/**
 * URL an <img> can show for `url`. Video previews on the Civitai CDN become a
 * still JPEG of the first frame; anything else is returned unchanged (an
 * empty string for nothing). Works for URLs already stored in the history.
 */
export function stillThumbnailUrl(url: string | null | undefined, width = THUMBNAIL_WIDTH): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!isVideoUrl(trimmed)) return trimmed;
  const u = parse(trimmed);
  if (!u || !isCivitaiCdn(u)) return trimmed;

  const segments = u.pathname.split('/');
  const file = segments[segments.length - 1] ?? '';
  // Need at least /<key>/<uuid>/<file>.
  if (segments.length < 4 || !file) return trimmed;
  const params = `anim=false,transcode=true,width=${Math.max(1, Math.round(width))},optimized=true`;
  const stillFile = VIDEO_EXT.test(file) ? file.replace(VIDEO_EXT, '.jpeg') : file;
  const hasOptions = options(segments[segments.length - 2] ?? '') !== null;
  const head = segments.slice(0, hasOptions ? -2 : -1);
  u.pathname = [...head, params, stillFile].join('/');
  return u.toString();
}

/** How the popup should render a thumbnail URL (after {@link stillThumbnailUrl}). */
export function thumbnailKind(url: string | null | undefined): ThumbnailKind {
  if (!url || !url.trim()) return 'none';
  return isVideoUrl(url) ? 'video' : 'image';
}
