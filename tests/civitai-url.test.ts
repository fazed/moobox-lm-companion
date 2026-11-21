import { describe, expect, it } from 'vitest';
import { parseModelUrl } from '@/lib/civitai-url';
import { versionState } from '@/lib/state';
import type { ModelStatus } from '@/lib/messages';

describe('parseModelUrl', () => {
  it('parses model id and version id', () => {
    expect(parseModelUrl('https://civitai.com/models/12345/some-lora?modelVersionId=678')).toEqual({
      modelId: 12345,
      versionId: 678,
    });
  });

  it('parses model pages without version', () => {
    expect(parseModelUrl('https://civitai.com/models/12345')).toEqual({ modelId: 12345, versionId: null });
    expect(parseModelUrl('https://civitai.com/models/12345/slug/')).toEqual({ modelId: 12345, versionId: null });
  });

  it('resolves relative hrefs and alternate domains', () => {
    expect(parseModelUrl('/models/42/x?modelVersionId=7')).toEqual({ modelId: 42, versionId: 7 });
    expect(parseModelUrl('https://civitai.red/models/42')).toEqual({ modelId: 42, versionId: null });
    expect(parseModelUrl('/models/42', 'https://civitai.green')).toEqual({ modelId: 42, versionId: null });
  });

  it('ignores invalid version ids', () => {
    expect(parseModelUrl('https://civitai.com/models/1?modelVersionId=abc')).toEqual({ modelId: 1, versionId: null });
  });

  it('rejects non-model and foreign URLs', () => {
    expect(parseModelUrl('https://civitai.com/models')).toBeNull();
    expect(parseModelUrl('https://civitai.com/models/create')).toBeNull();
    expect(parseModelUrl('https://civitai.com/models/1/slug/reviews')).toBeNull();
    expect(parseModelUrl('https://civitai.com/images/123')).toBeNull();
    expect(parseModelUrl('https://example.com/models/123')).toBeNull();
    expect(parseModelUrl('https://notcivitai.com/models/123')).toBeNull();
  });
});

describe('versionState', () => {
  const base: ModelStatus = {
    modelId: 1,
    modelName: 'm',
    supported: true,
    versions: [
      { id: 10, name: 'v2', thumbnailUrl: null, inLibrary: false, hasBeenDownloaded: false },
      { id: 9, name: 'v1', thumbnailUrl: null, inLibrary: false, hasBeenDownloaded: true },
    ],
    libraryVersionIds: [],
    queue: {},
  };

  it('prefers queue state', () => {
    const s = { ...base, queue: { 10: { status: 'downloading', progress: 42, downloadId: 'a' } } };
    expect(versionState(s, 10)).toEqual({ state: 'downloading', progress: 42 });
  });

  it('falls back to unknown-version queue rows', () => {
    const s = { ...base, queue: { 0: { status: 'queued', progress: 0, downloadId: 'a' } } };
    expect(versionState(s, 10).state).toBe('queued');
    expect(versionState(s, null).state).toBe('queued');
  });

  it('ignores unknown-version queue rows with exact', () => {
    const s = { ...base, queue: { 0: { status: 'queued', progress: 0, downloadId: 'a' } } };
    expect(versionState(s, 10, { exact: true }).state).toBe('none');
    expect(versionState(s, null, { exact: true }).state).toBe('queued');
  });

  it('reports library and history state', () => {
    expect(versionState({ ...base, libraryVersionIds: [10] }, 10).state).toBe('in-library');
    expect(versionState(base, 9).state).toBe('downloaded-before');
    expect(versionState(base, 10).state).toBe('none');
  });
});
