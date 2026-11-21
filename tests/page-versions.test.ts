/**
 * Version list from Civitai's __NEXT_DATA__. The flattened shape mirrors the
 * live site (Nov 2026): pageProps.trpcState is a JSON string of an array in
 * which object values and array items are indices of other slots.
 */
import { describe, expect, it } from 'vitest';
import { modelInfoFromNextData, panelVersions, unflatten } from '@/lib/page-versions';

/** Flatten a value the way Civitai's serializer does (slot 0 = root). */
function flatten(root: unknown): unknown[] {
  const out: unknown[] = [];
  const put = (v: unknown): number => {
    const i = out.length;
    out.push(null);
    if (Array.isArray(v)) out[i] = v.map(put);
    else if (v && typeof v === 'object') out[i] = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x)]));
    else out[i] = v;
    return i;
  };
  put(root);
  return out;
}

const model = {
  id: 4201,
  name: 'Realistic Vision V6.0 B1',
  type: 'Checkpoint',
  modelVersions: [
    { id: 501240, name: 'V5.1 Hyper (VAE)', status: 'Published' },
    { id: 999, name: 'Draft', status: 'Draft' },
    { id: 130072, name: 'V5.1 (VAE)', status: 'Published' },
  ],
};

const queries = [
  { queryKey: [['hiddenPreferences', 'getHidden'], { type: 'query' }], state: { data: {} } },
  { queryKey: [['model', 'getById'], { input: { id: 4201 }, type: 'query' }], state: { data: model } },
];

const nextData = (trpcState: unknown) => JSON.stringify({ props: { pageProps: { trpcState } }, page: '/models/[id]/[[...slug]]' });

describe('unflatten', () => {
  it('rebuilds nested values and shared references', () => {
    expect(unflatten([{ a: 1, b: 2 }, 'x', [3, 3], 5])).toEqual({ a: 'x', b: [5, 5] });
  });

  it('rejects malformed input', () => {
    expect(unflatten(null)).toBeNull();
    expect(unflatten([])).toBeNull();
    expect(unflatten([{ a: 99 }])).toEqual({ a: undefined });
  });
});

describe('modelInfoFromNextData', () => {
  const expected = {
    modelId: 4201,
    modelName: 'Realistic Vision V6.0 B1',
    modelType: 'Checkpoint',
    versions: [
      { id: 501240, name: 'V5.1 Hyper (VAE)' },
      { id: 130072, name: 'V5.1 (VAE)' },
    ],
  };

  it('reads the flattened string state of the current site', () => {
    const text = nextData(JSON.stringify(flatten({ mutations: [], queries })));
    expect(modelInfoFromNextData(text, 4201)).toEqual(expected);
  });

  it('reads the superjson object state of older builds', () => {
    expect(modelInfoFromNextData(nextData({ json: { queries } }), 4201)).toEqual(expected);
  });

  it('ignores data of another model (stale after client-side navigation)', () => {
    const text = nextData(JSON.stringify(flatten({ queries })));
    expect(modelInfoFromNextData(text, 4384)).toBeNull();
  });

  it('returns null for missing or broken data', () => {
    expect(modelInfoFromNextData(null, 1)).toBeNull();
    expect(modelInfoFromNextData('{not json', 1)).toBeNull();
    expect(modelInfoFromNextData(nextData('[broken'), 4201)).toBeNull();
    expect(modelInfoFromNextData(JSON.stringify({ props: {} }), 4201)).toBeNull();
    expect(modelInfoFromNextData(nextData({ json: { queries: [{ queryKey: [['model', 'getById']], state: { data: { id: 4201, modelVersions: [] } } }] } }), 4201)).toBeNull();
  });
});

describe('panelVersions', () => {
  const page = { modelId: 1, modelName: 'M', modelType: 'LORA', versions: [{ id: 10, name: 'v2' }, { id: 9, name: 'v1' }] };
  const remote = [{ id: 10, name: 'v2', thumbnailUrl: 't', inLibrary: true, hasBeenDownloaded: true }];

  it('prefers the backend list', () => {
    expect(panelVersions({ versions: remote, libraryVersionIds: [] }, page)).toBe(remote);
  });

  it('falls back to the page list with local library flags', () => {
    expect(panelVersions({ versions: [], libraryVersionIds: [9], downloadedVersionIds: [10] }, page)).toEqual([
      { id: 10, name: 'v2', thumbnailUrl: null, inLibrary: false, hasBeenDownloaded: true },
      { id: 9, name: 'v1', thumbnailUrl: null, inLibrary: true, hasBeenDownloaded: false },
    ]);
    expect(panelVersions(null, page)).toHaveLength(2);
  });

  it('is empty without either source', () => {
    expect(panelVersions(null, null)).toEqual([]);
  });
});
