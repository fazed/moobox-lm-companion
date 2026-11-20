/** Locale-independent (English) formatting helpers (pure, unit tested). */

export function formatBytes(n: number | null | undefined): string {
  if (!n || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Relative time in English ("just now", "5 min ago", "3 h ago", "2 d ago"). */
export function formatAgo(epochSeconds: number | null | undefined, nowMs = Date.now()): string {
  if (!epochSeconds) return '';
  const s = Math.max(0, nowMs / 1000 - epochSeconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

const STATUS_LABELS: Record<string, string> = {
  queued: 'Queued',
  waiting: 'Waiting',
  downloading: 'Downloading',
  paused: 'Paused',
  completed: 'Completed',
  failed: 'Failed',
  canceled: 'Canceled',
  cancelled: 'Canceled',
};

/** Display label for a backend queue/history status ("completed" -> "Completed"). */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return '';
  const known = STATUS_LABELS[status.toLowerCase()];
  if (known) return known;
  const words = status.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
