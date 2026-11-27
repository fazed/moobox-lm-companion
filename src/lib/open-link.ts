/**
 * Open a LoRA Manager (backend) page in a new tab.
 *
 * ComfyUI's own origin check (origin_only_middleware in ComfyUI's server.py)
 * answers HTTP 403 to any request with `Sec-Fetch-Site: cross-site`. In
 * Chrome-based browsers a link click on an extension page (popup, options)
 * or on civitai.com to http://127.0.0.1:... is such a cross-site navigation.
 * `browser.tabs.create` is a browser-initiated navigation
 * (`Sec-Fetch-Site: none`), so every navigation to the backend goes through
 * here. tabs.create needs no permission (the `tabs` permission only exposes
 * url/title of existing tabs). Content scripts cannot call it: they message
 * the background ('open-in-lm').
 *
 * Right-click > "Open link in new tab" cannot be intercepted and can still
 * get the 403 in Chrome; the link click is the supported path.
 */
import { browser } from 'wxt/browser';

export interface OpenLinkOptions {
  /** Open without switching to the new tab (ctrl/cmd click, middle click). */
  background?: boolean;
}

export interface OpenLinkEnv {
  tabs?: { create(props: { url: string; active?: boolean }): Promise<unknown> };
  open?: (url: string, target: string, features: string) => unknown;
}

function defaultEnv(): OpenLinkEnv {
  const tabs = (browser as { tabs?: OpenLinkEnv['tabs'] } | undefined)?.tabs;
  return {
    tabs: typeof tabs?.create === 'function' ? tabs : undefined,
    open: typeof globalThis.open === 'function' ? globalThis.open.bind(globalThis) : undefined,
  };
}

export async function openBackendLink(url: string, opts: OpenLinkOptions = {}, env: OpenLinkEnv = defaultEnv()): Promise<void> {
  if (env.tabs && typeof env.tabs.create === 'function') {
    await env.tabs.create({ url, active: !opts.background });
    return;
  }
  // Only where the tabs API does not exist at all (never in the extension's
  // own pages); this navigation may get ComfyUI's 403.
  env.open?.(url, '_blank', 'noopener');
}

/** The parts of a MouseEvent the link handler reads (testable without a DOM). */
export interface LinkActivationEvent {
  type: string;
  button: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  currentTarget: EventTarget | null;
  preventDefault(): void;
}

/**
 * How a click / auxclick on a link should open it, or null to leave it alone.
 * Enter on a focused link fires `click`. Ctrl/cmd click and middle click
 * open in the background; with shift added they open in the foreground.
 */
export function linkActivation(e: LinkActivationEvent): { background: boolean } | null {
  if (e.defaultPrevented) return null;
  if (e.type === 'click' && e.button === 0) return { background: (e.ctrlKey || e.metaKey) && !e.shiftKey };
  if (e.type === 'auxclick' && e.button === 1) return { background: !e.shiftKey };
  return null;
}

/**
 * Listener for `click` and `auxclick` on an <a href> to the backend: keeps the
 * anchor (hover URL, copy link, link semantics) but opens it via tabs.create.
 */
export function backendLinkHandler(onError?: (err: unknown) => void): (event: Event) => void {
  return (event) => {
    const e = event as unknown as LinkActivationEvent;
    const how = linkActivation(e);
    const href = (e.currentTarget as { href?: unknown } | null)?.href;
    if (!how || typeof href !== 'string' || !href) return;
    e.preventDefault();
    void openBackendLink(href, how).catch((err: unknown) => onError?.(err));
  };
}
