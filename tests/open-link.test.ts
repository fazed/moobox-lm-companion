/**
 * Opening LoRA Manager (backend) pages from the extension.
 *
 * ComfyUI's own origin check (origin_only_middleware in ComfyUI's server.py)
 * answers HTTP 403 to every request with `Sec-Fetch-Site: cross-site`. In
 * Chrome-based browsers a link click on an extension page (popup, options)
 * to http://127.0.0.1:... is such a cross-site navigation, so a plain
 * <a href target="_blank"> to the backend 403s. `browser.tabs.create` is a
 * browser-initiated navigation (`Sec-Fetch-Site: none`) and works. Every
 * navigation to the backend therefore goes through `openBackendLink`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { backendLinkHandler, linkActivation, openBackendLink, type LinkActivationEvent } from '@/lib/open-link';

const URL_LM = 'http://127.0.0.1:8188/lm-ui/loras';

function ev(over: Partial<LinkActivationEvent> = {}): LinkActivationEvent & { preventDefault: ReturnType<typeof vi.fn> } {
  return {
    type: 'click',
    button: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    currentTarget: { href: URL_LM } as unknown as EventTarget,
    preventDefault: vi.fn(),
    ...over,
  } as LinkActivationEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

describe('openBackendLink', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens a foreground tab via tabs.create', async () => {
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    await openBackendLink(URL_LM);
    expect(create).toHaveBeenCalledWith({ url: URL_LM, active: true });
  });

  it('opens a background tab when asked', async () => {
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    await openBackendLink(URL_LM, { background: true });
    expect(create).toHaveBeenCalledWith({ url: URL_LM, active: false });
  });

  it('never uses window.open when tabs.create is available', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    vi.spyOn(fakeBrowser.tabs, 'create');
    await openBackendLink(URL_LM);
    expect(open).not.toHaveBeenCalled();
  });

  it('falls back to window.open only without tabs.create', async () => {
    const open = vi.fn();
    await openBackendLink(URL_LM, {}, { tabs: undefined, open });
    expect(open).toHaveBeenCalledWith(URL_LM, '_blank', 'noopener');
  });

  it('propagates a tabs.create failure (no window.open retry)', async () => {
    const open = vi.fn();
    const create = vi.fn().mockRejectedValue(new Error('nope'));
    await expect(openBackendLink(URL_LM, {}, { tabs: { create }, open })).rejects.toThrow('nope');
    expect(open).not.toHaveBeenCalled();
  });
});

describe('linkActivation', () => {
  it('plain click and Enter (a click event) open a foreground tab', () => {
    expect(linkActivation(ev())).toEqual({ background: false });
  });

  it('ctrl/cmd click opens a background tab', () => {
    expect(linkActivation(ev({ ctrlKey: true }))).toEqual({ background: true });
    expect(linkActivation(ev({ metaKey: true }))).toEqual({ background: true });
  });

  it('ctrl+shift click opens a foreground tab (browser convention)', () => {
    expect(linkActivation(ev({ ctrlKey: true, shiftKey: true }))).toEqual({ background: false });
  });

  it('middle click (auxclick, button 1) opens a background tab', () => {
    expect(linkActivation(ev({ type: 'auxclick', button: 1 }))).toEqual({ background: true });
  });

  it('ignores the right button and already handled events', () => {
    expect(linkActivation(ev({ type: 'auxclick', button: 2 }))).toBeNull();
    expect(linkActivation(ev({ defaultPrevented: true }))).toBeNull();
  });
});

describe('backendLinkHandler', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['click', ev(), true],
    ['ctrl-click', ev({ ctrlKey: true }), false],
    ['middle click', ev({ type: 'auxclick', button: 1 }), false],
  ] as const)('%s prevents the default navigation and opens via tabs.create', async (_name, e, active) => {
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    backendLinkHandler()(e as unknown as Event);
    expect(e.preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(create).toHaveBeenCalledWith({ url: URL_LM, active }));
  });

  it('leaves a right-button auxclick alone (context menu)', () => {
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    const e = ev({ type: 'auxclick', button: 2 });
    backendLinkHandler()(e as unknown as Event);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('reports a failure to the callback', async () => {
    vi.spyOn(fakeBrowser.tabs, 'create').mockRejectedValue(new Error('boom'));
    const onError = vi.fn();
    backendLinkHandler(onError)(ev() as unknown as Event);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
  });
});

// --- static guards ------------------------------------------------------------

// No @types/node in this project: load node:fs untyped (tests run in Node).
type Fs = {
  readFileSync(p: URL, enc: 'utf8'): string;
  readdirSync(p: URL, o: { recursive: true }): string[];
};
async function fs(): Promise<Fs> {
  const name = 'node:fs';
  return (await import(/* @vite-ignore */ name)) as Fs;
}
const SRC = new URL('../src/', import.meta.url);

describe('static guard: backend navigations go through openBackendLink', () => {
  it('no window.open, location assignment or direct tabs.create/update outside the helper', async () => {
    const { readFileSync, readdirSync } = await fs();
    const files = readdirSync(SRC, { recursive: true })
      .map((f) => f.replace(/\\/g, '/'))
      .filter((f) => /\.(ts|html)$/.test(f) && f !== 'lib/open-link.ts');
    expect(files.length).toBeGreaterThan(10);
    const offenders: string[] = [];
    for (const f of files) {
      readFileSync(new URL(f, SRC), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\*|\*|\/\/)/.test(line)) return; // comments
          if (
            /\bwindow\.open\s*\(/.test(line) ||
            /\blocation\.(href\s*=(?!=)|assign\s*\(|replace\s*\()/.test(line) ||
            /\btabs\.(create|update)\s*\(/.test(line)
          ) {
            offenders.push(`${f}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });

  it('target="_blank" is only used for Civitai links', async () => {
    const { readFileSync, readdirSync } = await fs();
    const offenders: string[] = [];
    for (const f of readdirSync(SRC, { recursive: true }).map((x) => x.replace(/\\/g, '/'))) {
      if (!/\.(ts|html)$/.test(f)) continue;
      readFileSync(new URL(f, SRC), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/target\s*[:=]\s*['"]_blank['"]/.test(line) && !/civitai/i.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it('popup LoRA Manager links keep their href and intercept click + auxclick', async () => {
    const { readFileSync } = await fs();
    const main = readFileSync(new URL('entrypoints/popup/main.ts', SRC), 'utf8');
    const fn = main.match(/function lmLink\([\s\S]*?\n}\n/)?.[0] ?? '';
    expect(fn).toMatch(/h\('a', \{[^}]*\bhref\b/);
    expect(fn).toMatch(/onclick: \w+/);
    expect(fn).toMatch(/onauxclick: \w+/);
    expect(fn).not.toMatch(/target/);
    expect(main).toMatch(/backendLinkHandler\(/);
  });

  it('options page and background open LoRA Manager via the helper', async () => {
    const { readFileSync } = await fs();
    for (const f of ['entrypoints/options/main.ts', 'background/lm-ui.ts']) {
      expect(readFileSync(new URL(f, SRC), 'utf8'), f).toMatch(/openBackendLink\(/);
    }
  });
});
