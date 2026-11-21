import type { CardStatus, ModelStatus } from './messages';
import type { LibraryState } from './types';

export interface VersionState {
  state: LibraryState;
  progress: number;
}

/**
 * Combined queue/library state of one version (pure, unit tested). A queue
 * row of an unknown version (key 0) counts for every version unless `exact`
 * (the panel's version list, where it would mark every row as queued).
 */
export function versionState(status: ModelStatus, versionId: number | null, opts: { exact?: boolean } = {}): VersionState {
  const own = versionId !== null ? status.queue[versionId] : undefined;
  const row = own ?? (opts.exact && versionId !== null ? undefined : status.queue[0]);
  if (row) {
    const s = row.status === 'waiting' ? 'downloading' : row.status;
    const state: LibraryState = s === 'downloading' || s === 'paused' ? s : 'queued';
    return { state, progress: row.progress };
  }
  if (versionId === null) {
    return { state: status.libraryVersionIds.length ? 'in-library' : 'none', progress: 0 };
  }
  const remote = status.versions.find((v) => v.id === versionId);
  if (status.libraryVersionIds.includes(versionId) || remote?.inLibrary) return { state: 'in-library', progress: 0 };
  if (remote?.hasBeenDownloaded || status.downloadedVersionIds?.includes(versionId)) return { state: 'downloaded-before', progress: 0 };
  return { state: 'none', progress: 0 };
}

/**
 * State shown on one card. 'downloaded-before' is per model; a card whose
 * link names a version only shows it when that version is in the history.
 */
export function cardState(status: CardStatus | undefined, versionId: number | null): LibraryState {
  const state = status?.state ?? 'none';
  if (state !== 'downloaded-before' || versionId === null || !status?.downloadedVersionIds) return state;
  return status.downloadedVersionIds.includes(versionId) ? state : 'none';
}

export const STATE_LABELS: Record<LibraryState, string> = {
  none: 'Not in library',
  'in-library': 'In library',
  'downloaded-before': 'Previously downloaded',
  queued: 'Queued',
  downloading: 'Downloading',
  paused: 'Paused',
  failed: 'Failed',
};

export function stateLabel(s: VersionState): string {
  if (s.state === 'downloading' || s.state === 'paused') return `${STATE_LABELS[s.state]} ${s.progress}%`;
  return STATE_LABELS[s.state];
}
