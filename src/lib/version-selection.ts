/**
 * Multi-version selection of the model panel: which checked versions get
 * queued, in which order, and the resulting message. Pure, unit tested.
 */
import type { LibraryState } from './types';

/** Already queued, downloading or paused. */
export function isBusyState(state: LibraryState): boolean {
  return state === 'queued' || state === 'downloading' || state === 'paused';
}

/** A version the panel queues: not busy and not in the library. */
export function isActionableState(state: LibraryState): boolean {
  return !isBusyState(state) && state !== 'in-library';
}

export interface EnqueuePlan<T> {
  /** Versions to enqueue, in the order the requests should be sent. */
  order: T[];
  /** Checked versions left out (already in the library or the queue). */
  skipped: T[];
}

/**
 * Split the checked versions (in list order) into the ones to enqueue and the
 * ones to skip. Requests append to the queue, so list order is kept.
 */
export function planEnqueue<T extends { id: number | null }>(
  checked: T[],
  stateOf: (id: number | null) => LibraryState,
): EnqueuePlan<T> {
  const order: T[] = [];
  const skipped: T[] = [];
  for (const v of checked) (isActionableState(stateOf(v.id)) ? order : skipped).push(v);
  return { order, skipped };
}

/**
 * The model has exactly one version and the list shows only that row: the
 * panel hides the checklist and queues that version. A placeholder row while
 * the version list loads (no versions yet) keeps the list visible.
 */
export function isSingleVersion(versionCount: number, rowCount: number): boolean {
  return versionCount === 1 && rowCount === 1;
}

/** Ids of every listed version that would be queued (for "select all"). */
export function actionableIds(ids: number[], stateOf: (id: number) => LibraryState): number[] {
  return ids.filter((id) => isActionableState(stateOf(id)));
}

const versions = (n: number) => `${n} version${n === 1 ? '' : 's'}`;

export interface EnqueueOutcome {
  added: number;
  duplicates: number;
  skipped: number;
  /** Error messages of failed requests. */
  failed: string[];
}

/** Panel message after a (multi-version) enqueue. */
export function enqueueSummary(r: EnqueueOutcome): { text: string; isError: boolean } {
  const parts: string[] = [];
  if (r.added) parts.push(`Added ${versions(r.added)} to the queue`);
  if (r.duplicates) parts.push(`${versions(r.duplicates)} already in the queue`);
  if (r.skipped) parts.push(`skipped ${r.skipped} (already in the library or queue)`);
  if (r.failed.length) parts.push(`${r.failed.length} failed: ${[...new Set(r.failed)].join('; ')}`);
  if (!parts.length) return { text: 'Nothing to queue', isError: false };
  const text = parts.join(', ');
  return { text: text.charAt(0).toUpperCase() + text.slice(1), isError: r.failed.length > 0 };
}
