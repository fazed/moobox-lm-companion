import { describe, expect, it } from 'vitest';
import type { LibraryState } from '@/lib/types';
import { actionableIds, enqueueSummary, isActionableState, planEnqueue } from '@/lib/version-selection';

const states: Record<number, LibraryState> = {
  1: 'none',
  2: 'in-library',
  3: 'downloaded-before',
  4: 'queued',
  5: 'downloading',
  6: 'paused',
  7: 'none',
};
const stateOf = (id: number | null) => states[id ?? 0] ?? 'none';
const rows = (...ids: number[]) => ids.map((id) => ({ id }));

describe('isActionableState', () => {
  it('queues only versions not in the library or queue', () => {
    expect(isActionableState('none')).toBe(true);
    expect(isActionableState('downloaded-before')).toBe(true);
    expect(isActionableState('failed')).toBe(true);
    for (const s of ['in-library', 'queued', 'downloading', 'paused'] as const) expect(isActionableState(s)).toBe(false);
  });
});

describe('planEnqueue', () => {
  it('keeps list order when appending and skips busy/library versions', () => {
    const plan = planEnqueue(rows(1, 2, 3, 4, 5, 6, 7), stateOf, false);
    expect(plan.order.map((v) => v.id)).toEqual([1, 3, 7]);
    expect(plan.skipped.map((v) => v.id)).toEqual([2, 4, 5, 6]);
  });

  it('sends "download now" requests in reverse so the first listed ends up first', () => {
    const plan = planEnqueue(rows(1, 3, 7), stateOf, true);
    expect(plan.order.map((v) => v.id)).toEqual([7, 3, 1]);
    // Each request moves its row to the top: simulate the resulting queue.
    const queue: number[] = [99];
    for (const v of plan.order) queue.unshift(v.id);
    expect(queue).toEqual([1, 3, 7, 99]);
  });

  it('handles a null version id (latest version)', () => {
    expect(planEnqueue([{ id: null }], () => 'none', true).order).toEqual([{ id: null }]);
  });
});

describe('actionableIds', () => {
  it('selects every version that would be queued', () => {
    expect(actionableIds([1, 2, 3, 4, 5, 6, 7], stateOf)).toEqual([1, 3, 7]);
  });
});

describe('enqueueSummary', () => {
  const base = { added: 0, duplicates: 0, skipped: 0, failed: [], startNow: false };

  it('describes single and multiple additions', () => {
    expect(enqueueSummary({ ...base, added: 1 }).text).toBe('Added 1 version to the queue');
    expect(enqueueSummary({ ...base, added: 3, startNow: true }).text).toBe('Queued 3 versions first; they start when a slot is free');
  });

  it('mentions duplicates, skipped versions and failures', () => {
    const r = enqueueSummary({ ...base, added: 2, duplicates: 1, skipped: 2, failed: ['Boom', 'Boom'] });
    expect(r.text).toBe('Added 2 versions to the queue, 1 version already in the queue, skipped 2 (already in the library or queue), 2 failed: Boom');
    expect(r.isError).toBe(true);
  });

  it('reports when nothing was queued', () => {
    expect(enqueueSummary({ ...base, skipped: 2 }).text).toBe('Skipped 2 (already in the library or queue)');
    expect(enqueueSummary(base)).toEqual({ text: 'Nothing to queue', isError: false });
  });
});
