/**
 * Links into LoRA Manager's web UIs, the interface choice and the "Open in
 * LoRA Manager" resolution. Routes follow the fork's modern UI
 * (ui/src/router.ts, ui/README.md): /lm-ui/{loras,checkpoints,embeddings},
 * /lm-ui/settings, /lm-ui/downloads, /lm-ui/search?q=, ?open=<file_path>.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  interfaceStatusText,
  libraryPrefix,
  lmLinks,
  modelLink,
  organizeHint,
  pickModelFile,
  resolveInterface,
  sanitizeInterfacePref,
  settingsHint,
} from '@/lib/lm-links';
import { normalizeSettings } from '@/lib/settings';

const B = 'http://127.0.0.1:8188';

describe('interface preference', () => {
  it('defaults to auto and rejects unknown values', () => {
    expect(sanitizeInterfacePref(undefined)).toBe('auto');
    expect(sanitizeInterfacePref('fancy')).toBe('auto');
    expect(sanitizeInterfacePref('classic')).toBe('classic');
    expect(normalizeSettings({}).lmInterface).toBe('auto');
    expect(normalizeSettings({ lmInterface: 'nope' }).lmInterface).toBe('auto');
    expect(normalizeSettings({ lmInterface: 'modern' }).lmInterface).toBe('modern');
  });

  it('resolves auto to modern only when /lm-ui/ is served', () => {
    expect(resolveInterface('auto', 'available')).toBe('modern');
    expect(resolveInterface('auto', 'missing')).toBe('classic');
    expect(resolveInterface('auto', 'unknown')).toBe('classic');
  });

  it('never links to a missing modern UI, and always honours classic', () => {
    expect(resolveInterface('modern', 'missing')).toBe('classic');
    expect(resolveInterface('modern', 'available')).toBe('modern');
    expect(resolveInterface('modern', 'unknown')).toBe('modern');
    expect(resolveInterface('classic', 'available')).toBe('classic');
  });

  it('explains the detection on the options page', () => {
    expect(interfaceStatusText('auto', 'available', 'modern')).toMatch(/serves the modern interface.*Links open the modern/);
    expect(interfaceStatusText('modern', 'missing', 'classic')).toMatch(/no modern interface.*classic pages.*Modern is selected/);
    expect(interfaceStatusText('auto', 'unknown', 'classic')).toMatch(/Could not reach/);
  });
});

describe('page links', () => {
  it('points the buttons at the modern routes', () => {
    expect(lmLinks(B, 'modern')).toEqual({
      library: `${B}/lm-ui/loras`,
      settings: `${B}/lm-ui/settings`,
      downloads: `${B}/lm-ui/downloads`,
      organize: `${B}/lm-ui/loras`,
    });
  });

  it('keeps every classic link on /loras', () => {
    const links = lmLinks('https://lm.example:9000/', 'classic');
    expect(new Set(Object.values(links))).toEqual(new Set(['https://lm.example:9000/loras']));
  });

  it('gives each interface its own click hint', () => {
    expect(organizeHint('modern')).toMatch(/Tools menu.*Organize/);
    expect(organizeHint('classic')).toMatch(/Bulk/);
    expect(settingsHint('modern')).toMatch(/Downloads tab/);
    expect(settingsHint('classic')).toMatch(/gear icon/);
  });
});

describe('model links', () => {
  const fp = 'G:/ComfyUI/models/loras/Anima/style/Anima-2.5D anime aesthetic-v1.0-style-a8753882c2.safetensors';

  it('opens the detail drawer with the encoded file path', () => {
    const link = modelLink(B, 'modern', { prefix: 'loras', filePath: fp, modelName: '2.5D anime aesthetic' });
    expect(link.kind).toBe('open');
    expect(link.url).toBe(
      `${B}/lm-ui/loras?open=G%3A%2FComfyUI%2Fmodels%2Floras%2FAnima%2Fstyle%2FAnima-2.5D%20anime%20aesthetic-v1.0-style-a8753882c2.safetensors`,
    );
    expect(new URL(link.url).searchParams.get('open')).toBe(fp);
  });

  it('uses forward slashes like the modern UI', () => {
    const link = modelLink(B, 'modern', { prefix: 'checkpoints', filePath: 'C:\\m\\a b.safetensors', modelName: 'x' });
    expect(new URL(link.url).searchParams.get('open')).toBe('C:/m/a b.safetensors');
    expect(new URL(link.url).pathname).toBe('/lm-ui/checkpoints');
  });

  it('searches for the name when the file path is unknown', () => {
    expect(modelLink(B, 'modern', { prefix: 'loras', filePath: null, modelName: 'Foo & Bar' })).toEqual({
      kind: 'search',
      url: `${B}/lm-ui/loras?q=Foo%20%26%20Bar`,
    });
    expect(modelLink(B, 'modern', { prefix: null, filePath: null, modelName: 'Wf' })).toEqual({
      kind: 'search',
      url: `${B}/lm-ui/search?q=Wf`,
    });
    expect(modelLink(B, 'modern', { prefix: null, filePath: null, modelName: ' ' }).url).toBe(`${B}/lm-ui/loras`);
  });

  it('opens the library page of the type in the classic UI', () => {
    expect(modelLink(B, 'classic', { prefix: 'embeddings', filePath: fp, modelName: 'x' })).toEqual({
      kind: 'library',
      url: `${B}/embeddings`,
    });
    expect(modelLink(B, 'classic', { prefix: null, filePath: null, modelName: 'x' }).url).toBe(`${B}/loras`);
  });

  it('maps library types to pages', () => {
    expect(libraryPrefix('lora')).toBe('loras');
    expect(libraryPrefix('checkpoint')).toBe('checkpoints');
    expect(libraryPrefix('embedding')).toBe('embeddings');
    expect(libraryPrefix('other')).toBeNull();
    expect(libraryPrefix(null)).toBeNull();
  });

  it('picks the file of the page version, else the first one of the model', () => {
    const items = [
      { file_path: '/a', civitai: { id: 1, modelId: 7 } },
      { file_path: '/b', civitai: { id: 2, modelId: 7 } },
      { file_path: '/other', civitai: { id: 3, modelId: 8 } },
    ];
    expect(pickModelFile(items, 7, 2)).toBe('/b');
    expect(pickModelFile(items, 7, 99)).toBe('/a');
    expect(pickModelFile(items, 7, null)).toBe('/a');
    // A backend that ignores the civitai_model_id filter lists other models.
    expect(pickModelFile([{ file_path: '/other', civitai: { id: 3, modelId: 8 } }], 7, null)).toBeNull();
    expect(pickModelFile([], 7, null)).toBeNull();
  });
});

describe('background: probe and open in LoRA Manager', () => {
  beforeEach(() => vi.restoreAllMocks());

  async function setup(opts: { lmUi: number | 'down'; pref?: string; list?: unknown[] }) {
    fakeBrowser.reset();
    vi.resetModules();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(String(input));
        calls.push(url.pathname + url.search);
        if (url.pathname === '/lm-ui/') {
          if (opts.lmUi === 'down') throw new TypeError('Failed to fetch');
          return new Response('<!doctype html><title>LM</title>', {
            status: opts.lmUi,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/lm/check-models-exist') {
          return json({
            success: true,
            results: [{ modelId: 7, modelType: 'lora', versions: [{ versionId: 2, name: 'v2', fileName: 'b' }], downloadedVersionIds: [] }],
          });
        }
        if (url.pathname === '/api/lm/loras/list') return json({ items: opts.list ?? [], total: (opts.list ?? []).length });
        return json({ success: true, queue: [], stats: {} });
      }),
    );
    await fakeBrowser.storage.local.set({ settings: { backendUrl: B, lmInterface: opts.pref ?? 'auto' } });
    const mod = await import('@/background/lm-ui');
    return { mod, calls };
  }

  it('probes /lm-ui/ once and caches the answer', async () => {
    const { mod, calls } = await setup({ lmUi: 200 });
    expect((await mod.lmInterfaceInfo()).ui).toBe('modern');
    await mod.lmInterfaceInfo();
    expect(calls.filter((c) => c === '/lm-ui/')).toHaveLength(1);
    await mod.lmInterfaceInfo({ force: true });
    expect(calls.filter((c) => c === '/lm-ui/')).toHaveLength(2);
  });

  it('falls back to classic for an older backend (404) or a UI that is not built (503)', async () => {
    expect((await (await setup({ lmUi: 404 })).mod.lmInterfaceInfo()).ui).toBe('classic');
    expect((await (await setup({ lmUi: 503, pref: 'modern' })).mod.lmInterfaceInfo())).toMatchObject({
      availability: 'missing',
      ui: 'classic',
    });
    expect((await (await setup({ lmUi: 'down' })).mod.lmInterfaceInfo())).toMatchObject({ availability: 'unknown', ui: 'classic' });
  });

  it('never probes again within the TTL, but retries an unknown answer sooner', async () => {
    const { mod, calls } = await setup({ lmUi: 'down' });
    const t0 = Date.now();
    await mod.modernUiAvailability({ now: t0 });
    await mod.modernUiAvailability({ now: t0 + mod.PROBE_UNKNOWN_TTL_MS - 1 });
    expect(calls.filter((c) => c === '/lm-ui/')).toHaveLength(1);
    await mod.modernUiAvailability({ now: Date.now() + mod.PROBE_UNKNOWN_TTL_MS + 1 });
    expect(calls.filter((c) => c === '/lm-ui/')).toHaveLength(2);
  });

  it('links to the drawer of the local file of the page version', async () => {
    const { mod, calls } = await setup({
      lmUi: 200,
      list: [
        { file_path: 'G:/loras/a.safetensors', civitai: { id: 1, modelId: 7 } },
        { file_path: 'G:/loras/b.safetensors', civitai: { id: 2, modelId: 7 } },
      ],
    });
    const link = await mod.modelLinkFor(7, 2, 'Model');
    expect(link).toEqual({ kind: 'open', url: `${B}/lm-ui/loras?open=G%3A%2Floras%2Fb.safetensors` });
    const listCall = calls.find((c) => c.startsWith('/api/lm/loras/list'))!;
    expect(new URLSearchParams(listCall.split('?')[1]).get('civitai_model_id')).toBe('7');
  });

  it('searches by name when the list has no file of the model', async () => {
    const { mod } = await setup({ lmUi: 200, list: [] });
    expect(await mod.modelLinkFor(7, 2, 'My Model')).toEqual({ kind: 'search', url: `${B}/lm-ui/loras?q=My%20Model` });
  });

  it('opens the classic library page without asking for files', async () => {
    const { mod, calls } = await setup({ lmUi: 404 });
    expect(await mod.modelLinkFor(7, 2, 'My Model')).toEqual({ kind: 'library', url: `${B}/loras` });
    expect(calls.some((c) => c.startsWith('/api/lm/loras/list'))).toBe(false);
  });

  it('opens the link in a new tab', async () => {
    const { mod } = await setup({ lmUi: 200, list: [{ file_path: '/x.safetensors', civitai: { id: 2, modelId: 7 } }] });
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    await mod.openModelInLm(7, 2, 'M');
    expect(create).toHaveBeenCalledWith({ url: `${B}/lm-ui/loras?open=%2Fx.safetensors`, active: true });
  });
});
