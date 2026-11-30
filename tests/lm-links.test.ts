/**
 * Links into the MooBox LM web UI and the "Open in MooBox LM" resolution.
 * Routes follow the MooBox LM UI (ui/src/router.ts, ui/README.md): /lm-ui/{loras,checkpoints,embeddings},
 * /lm-ui/settings, /lm-ui/downloads, /lm-ui/search?q=, ?open=<file_path>.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { libraryPrefix, LM_AUTO_ORGANIZE_HINT, LM_SETTINGS_HINT, lmLinks, modelLink, pickModelFile } from '@/lib/lm-links';
import { normalizeSettings } from '@/lib/settings';

const B = 'http://127.0.0.1:8188';

describe('settings', () => {
  it('drops the retired lmInterface key from stored settings', () => {
    expect('lmInterface' in normalizeSettings({})).toBe(false);
    expect('lmInterface' in normalizeSettings({ lmInterface: 'classic', backendUrl: B })).toBe(false);
    expect(normalizeSettings({ lmInterface: 'classic', backendUrl: B }).backendUrl).toBe(B);
  });
});

describe('page links', () => {
  it('points the buttons at the /lm-ui/ routes', () => {
    expect(lmLinks(B)).toEqual({
      library: `${B}/lm-ui/loras`,
      settings: `${B}/lm-ui/settings`,
      downloads: `${B}/lm-ui/downloads`,
      organize: `${B}/lm-ui/loras`,
    });
  });

  it('never links to the removed classic pages', () => {
    const links = lmLinks('https://lm.example:9000/');
    for (const url of Object.values(links)) expect(new URL(url).pathname).toMatch(/^\/lm-ui\//);
  });

  it('says where to click after the settings and organize links', () => {
    expect(LM_AUTO_ORGANIZE_HINT).toMatch(/Tools menu.*Organize/);
    expect(LM_SETTINGS_HINT).toMatch(/Downloads tab/);
  });
});

describe('model links', () => {
  const fp = 'G:/ComfyUI/models/loras/Anima/style/Anima-2.5D anime aesthetic-v1.0-style-a8753882c2.safetensors';

  it('opens the detail drawer with the encoded file path', () => {
    const link = modelLink(B, { prefix: 'loras', filePath: fp, modelName: '2.5D anime aesthetic' });
    expect(link.kind).toBe('open');
    expect(link.url).toBe(
      `${B}/lm-ui/loras?open=G%3A%2FComfyUI%2Fmodels%2Floras%2FAnima%2Fstyle%2FAnima-2.5D%20anime%20aesthetic-v1.0-style-a8753882c2.safetensors`,
    );
    expect(new URL(link.url).searchParams.get('open')).toBe(fp);
  });

  it('uses forward slashes like the MooBox LM UI', () => {
    const link = modelLink(B, { prefix: 'checkpoints', filePath: 'C:\\m\\a b.safetensors', modelName: 'x' });
    expect(new URL(link.url).searchParams.get('open')).toBe('C:/m/a b.safetensors');
    expect(new URL(link.url).pathname).toBe('/lm-ui/checkpoints');
  });

  it('searches for the name when the file path is unknown', () => {
    expect(modelLink(B, { prefix: 'loras', filePath: null, modelName: 'Foo & Bar' })).toEqual({
      kind: 'search',
      url: `${B}/lm-ui/loras?q=Foo%20%26%20Bar`,
    });
    expect(modelLink(B, { prefix: null, filePath: null, modelName: 'Wf' })).toEqual({
      kind: 'search',
      url: `${B}/lm-ui/search?q=Wf`,
    });
    expect(modelLink(B, { prefix: null, filePath: null, modelName: ' ' }).url).toBe(`${B}/lm-ui/loras`);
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

describe('background: open in MooBox LM', () => {
  beforeEach(() => vi.restoreAllMocks());

  async function setup(opts: { list?: unknown[] } = {}) {
    fakeBrowser.reset();
    vi.resetModules();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(String(input));
        calls.push(url.pathname + url.search);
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
    await fakeBrowser.storage.local.set({ settings: { backendUrl: B } });
    const mod = await import('@/background/lm-ui');
    return { mod, calls };
  }

  it('links to the drawer of the local file of the page version', async () => {
    const { mod, calls } = await setup({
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
    const { mod } = await setup({ list: [] });
    expect(await mod.modelLinkFor(7, 2, 'My Model')).toEqual({ kind: 'search', url: `${B}/lm-ui/loras?q=My%20Model` });
  });

  it('opens the link in a new tab', async () => {
    const { mod } = await setup({ list: [{ file_path: '/x.safetensors', civitai: { id: 2, modelId: 7 } }] });
    const create = vi.spyOn(fakeBrowser.tabs, 'create');
    await mod.openModelInLm(7, 2, 'M');
    expect(create).toHaveBeenCalledWith({ url: `${B}/lm-ui/loras?open=%2Fx.safetensors`, active: true });
  });
});
