/** Backend address handling: normalisation and host-permission patterns. */

export const DEFAULT_BACKEND = 'http://127.0.0.1:8188';

/** Common ports: ComfyUI (portable / manual install) and ComfyUI Desktop. */
export const PORT_PRESETS = [
  { label: 'ComfyUI (8188)', value: 'http://127.0.0.1:8188' },
  { label: 'Comfy Desktop (8000)', value: 'http://127.0.0.1:8000' },
] as const;

export type NormalizeResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Normalise user input into a base URL without trailing slash.
 * Accepts a bare port ("8000"), "host:port", "host", or a full
 * http(s) URL. Missing scheme defaults to http.
 */
export function normalizeBackendAddress(input: string): NormalizeResult {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'Address is empty' };

  let candidate = raw;
  if (/^\d{1,5}$/.test(candidate)) {
    candidate = `127.0.0.1:${candidate}`;
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `http://${candidate}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, error: `Invalid address: ${raw}` };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// are supported' };
  }
  if (!url.hostname) return { ok: false, error: 'Host is missing' };
  if (url.port) {
    const port = Number(url.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, error: `Invalid port: ${url.port}` };
    }
  }

  // Drop any path/query: the API paths are absolute (/api/lm/...).
  return { ok: true, url: `${url.protocol}//${url.host}` };
}

/** Loopback addresses on plain http are covered by the static host_permissions. */
export function needsRuntimePermission(baseUrl: string): boolean {
  const url = new URL(baseUrl);
  if (url.protocol !== 'http:') return true;
  const h = url.hostname.toLowerCase();
  return !(h === '127.0.0.1' || h === 'localhost');
}

/** Hint under the address field when the address uses a hostname (see hostCheckHint). */
export const HOST_CHECK_HINT =
  "If LoRA Manager refuses the connection with 'Host not allowed', add this hostname to LoRA Manager's allowed_hosts setting or use the IP address.";

/**
 * LoRA Manager's Host check always allows IP addresses, `localhost` and
 * `*.localhost`; any other hostname must be in its `allowed_hosts` setting.
 * Returns the hint for such an address, else null (also for invalid input).
 */
export function hostCheckHint(address: string): string | null {
  const norm = normalizeBackendAddress(address);
  if (!norm.ok) return null;
  const host = new URL(norm.url).hostname.toLowerCase();
  // IPv6 hostnames keep their brackets; WHATWG URL canonicalises IPv4 forms.
  if (host.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (host === 'localhost' || host.endsWith('.localhost')) return null;
  return HOST_CHECK_HINT;
}

/** Match pattern for permissions.request / contains (ports are not part of patterns). */
export function originPattern(baseUrl: string): string {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}
