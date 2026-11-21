/**
 * Helpers for adding several versions to the queue in one go: a
 * concurrency-limited runner with per-item failures, the aggregation of its
 * results into the panel's outcome, and filling missing queue metadata
 * (thumbnail, names) from a cached version list. Pure, unit tested.
 */
import type { EnqueueOutcome } from './version-selection';

export type Settled<R> = { ok: true; value: R } | { ok: false; error: string };

/**
 * Run `fn` over `items` with at most `limit` calls in flight. Results keep
 * the order of `items`; a failing item never affects the others.
 */
export async function mapSettledLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<Settled<R>[]> {
  const out: Settled<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { ok: true, value: await fn(items[i]!, i) };
      } catch (err) {
        out[i] = { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  };
  const n = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));
  await Promise.all(Array.from({ length: items.length ? n : 0 }, worker));
  return out;
}

/** Per-item answer of an 'enqueue-many' request. */
export type BatchItemResult = { duplicate: boolean; downloadId: string; error?: undefined } | { error: string };

export function toBatchResults(settled: Settled<{ duplicate: boolean; downloadId: string }>[]): BatchItemResult[] {
  return settled.map((s) =>
    s.ok ? { duplicate: s.value.duplicate, downloadId: s.value.downloadId } : { error: s.error || 'Failed' },
  );
}

/** Panel outcome of a batch (`skipped`: checked versions not sent at all). */
export function tallyBatch(results: BatchItemResult[], skipped: number): EnqueueOutcome {
  const outcome: EnqueueOutcome = { added: 0, duplicates: 0, skipped, failed: [] };
  for (const r of results) {
    if (r.error !== undefined) outcome.failed.push(r.error);
    else if (r.duplicate) outcome.duplicates++;
    else outcome.added++;
  }
  return outcome;
}

export interface QueueMeta {
  modelName?: string;
  versionName?: string;
  thumbnailUrl?: string;
}

/** True when a queue request lacks metadata a version list could provide. */
export function needsMeta(input: QueueMeta): boolean {
  return !input.thumbnailUrl || !input.modelName || !input.versionName;
}

/**
 * Fill missing metadata of a queue request from the model's version list.
 * Without a version id the backend queues the newest version, which is the
 * first in the list. Values already set are kept.
 */
export function fillMeta<I extends QueueMeta & { versionId: number | null }>(
  input: I,
  list: { modelName?: string; versions: Array<{ id: number; name: string; thumbnailUrl: string | null }> } | undefined,
): I {
  if (!list) return input;
  const v = input.versionId === null ? list.versions[0] : list.versions.find((x) => x.id === input.versionId);
  return {
    ...input,
    modelName: input.modelName || list.modelName || undefined,
    versionName: input.versionName || v?.name || undefined,
    thumbnailUrl: input.thumbnailUrl || v?.thumbnailUrl || undefined,
  };
}
