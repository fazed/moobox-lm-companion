import { describe, expect, it } from 'vitest';
import { fillMeta, mapSettledLimit, needsMeta, tallyBatch, toBatchResults } from '@/lib/enqueue-batch';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('mapSettledLimit', () => {
  it('keeps input order and never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    const res = await mapSettledLimit([5, 1, 4, 2, 3, 0], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      for (let i = 0; i < n; i++) await tick();
      running--;
      return n * 10;
    });
    expect(peak).toBe(3);
    expect(res).toEqual([50, 10, 40, 20, 30, 0].map((value) => ({ ok: true, value })));
  });

  it('isolates failures per item', async () => {
    const res = await mapSettledLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('boom');
      return n;
    });
    expect(res).toEqual([{ ok: true, value: 1 }, { ok: false, error: 'boom' }, { ok: true, value: 3 }]);
  });

  it('handles an empty list and a bad limit', async () => {
    expect(await mapSettledLimit([], 3, async () => 1)).toEqual([]);
    expect(await mapSettledLimit([1, 2], 0, async (n) => n)).toEqual([
      { ok: true, value: 1 },
      { ok: true, value: 2 },
    ]);
  });
});

describe('batch results', () => {
  it('maps settled results and tallies them like the per-item loop did', () => {
    const results = toBatchResults([
      { ok: true, value: { duplicate: false, downloadId: 'a' } },
      { ok: true, value: { duplicate: true, downloadId: 'b' } },
      { ok: false, error: 'offline' },
      { ok: false, error: '' },
    ]);
    expect(results).toEqual([
      { duplicate: false, downloadId: 'a' },
      { duplicate: true, downloadId: 'b' },
      { error: 'offline' },
      { error: 'Failed' },
    ]);
    expect(tallyBatch(results, 2)).toEqual({ added: 1, duplicates: 1, skipped: 2, failed: ['offline', 'Failed'] });
    expect(tallyBatch([], 1)).toEqual({ added: 0, duplicates: 0, skipped: 1, failed: [] });
  });
});

describe('fillMeta', () => {
  const list = {
    modelName: 'Model',
    versions: [
      { id: 2, name: 'v2', thumbnailUrl: 'https://img/2.jpeg' },
      { id: 1, name: 'v1', thumbnailUrl: null },
    ],
  };

  it('fills missing thumbnail and names from the version list', () => {
    expect(fillMeta({ versionId: 2 }, list)).toEqual({
      versionId: 2,
      modelName: 'Model',
      versionName: 'v2',
      thumbnailUrl: 'https://img/2.jpeg',
    });
  });

  it('uses the newest version without a version id, and keeps given values', () => {
    expect(fillMeta({ versionId: null, modelName: 'Mine', thumbnailUrl: 'https://x' }, list)).toEqual({
      versionId: null,
      modelName: 'Mine',
      versionName: 'v2',
      thumbnailUrl: 'https://x',
    });
  });

  it('leaves unknown versions and missing lists alone', () => {
    expect(fillMeta({ versionId: 9 }, list)).toEqual({
      versionId: 9,
      modelName: 'Model',
      versionName: undefined,
      thumbnailUrl: undefined,
    });
    expect(fillMeta({ versionId: 1 }, undefined)).toEqual({ versionId: 1 });
  });

  it('needsMeta only when something is missing', () => {
    expect(needsMeta({ modelName: 'a', versionName: 'b', thumbnailUrl: 'c' })).toBe(false);
    expect(needsMeta({ modelName: 'a', versionName: 'b' })).toBe(true);
  });
});
