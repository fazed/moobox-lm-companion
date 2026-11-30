/** Shapes returned by the MooBox LM backend (subset we use). */

export type QueueStatus = 'queued' | 'waiting' | 'downloading' | 'paused' | string;
export type HistoryStatus = 'completed' | 'failed' | 'canceled' | 'skipped' | string;

export interface QueueItem {
  download_id: string;
  model_id: number | null;
  model_version_id: number | null;
  model_name: string;
  version_name: string;
  thumbnail_url: string;
  source: string | null;
  file_params: string | null;
  status: QueueStatus;
  priority: number;
  progress: number;
  bytes_downloaded: number;
  total_bytes: number | null;
  bytes_per_second: number;
  error: string | null;
  file_path: string | null;
  added_at: number;
  started_at: number | null;
  completed_at: number | null;
  /**
   * Destination chosen in the MooBox LM UI's download dialog (JSON string:
   * model_root, relative_path, use_default_paths); null = default root and
   * path template. Absent on backends before the `destination` column.
   */
  destination?: string | null;
}

export interface HistoryItem {
  id: number;
  download_id: string | null;
  model_id: number | null;
  model_version_id: number | null;
  model_name: string;
  version_name: string;
  thumbnail_url: string;
  status: HistoryStatus;
  error: string | null;
  file_path: string | null;
  bytes_downloaded: number;
  total_bytes: number | null;
  completed_at: number;
  file_params?: string | null;
  /** See QueueItem.destination. */
  destination?: string | null;
  /** 1 when the file already existed locally (nothing was downloaded). */
  is_already_exists?: number;
}

export interface QueueStats {
  queued: number;
  downloading: number;
  paused: number;
  completed: number;
  failed: number;
  canceled: number;
}

export interface DownloadProgress {
  progress: number;
  bytes_downloaded: number | null;
  total_bytes: number | null;
  bytes_per_second: number;
  status?: string;
  message?: string;
  stage?: string;
  platform?: string;
}

/** Entry of /api/lm/model-versions-status. */
export interface RemoteVersionStatus {
  id: number;
  name: string;
  thumbnailUrl: string | null;
  inLibrary: boolean;
  hasBeenDownloaded: boolean;
}

export interface ModelVersionsStatus {
  modelId: number;
  modelName: string;
  modelType: string;
  supported: boolean;
  reason?: string;
  versions: RemoteVersionStatus[];
  /**
   * Backend version-list cache (fork): answered from its cache, past its
   * fresh time, and where the list came from ('remote', 'cache', ...).
   * Absent on older backends.
   */
  cached?: boolean;
  stale?: boolean;
  source?: string;
}

/**
 * Entry of /api/lm/check-models-exist results. `modelType` is the library
 * ('lora' | 'checkpoint' | 'embedding' | 'other' | 'workflow'), null when
 * the model has no local files.
 */
export interface ModelExistResult {
  modelId: number;
  modelType: string | null;
  /** Local versions: {versionId, name (version name), fileName, hasBeenDownloaded}. No file path. */
  versions: Array<{ versionId?: number; name?: string; fileName?: string; [key: string]: unknown }>;
  downloadedVersionIds: number[];
}

/** Item of /api/lm/{loras,checkpoints,embeddings}/list (subset we use). */
export interface LibraryListItem {
  file_path: string;
  file_name?: string;
  model_name?: string;
  civitai?: { id?: number; modelId?: number; name?: string } | null;
}

/** State of the backend queue worker (`worker` in /api/lm/downloads/queue). */
export interface QueueWorkerState {
  loop_running: boolean;
  /** Global pause: no new downloads are started (running ones continue). */
  paused: boolean;
  max_concurrent: number;
  active: number;
  rate_limited: boolean;
  /** Epoch seconds until which no downloads are started, or null. */
  rate_limited_until: number | null;
  retry_after: number;
  rate_limit_error: string | null;
}

/** Combined state shown on a model page / card. */
export type LibraryState =
  | 'none'
  | 'in-library'
  | 'downloaded-before'
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'failed';
