import { describe, expect, it } from 'vitest';
import { formatAgo, formatBytes, statusLabel } from '@/lib/format';

describe('formatAgo', () => {
  const now = 1_000_000 * 1000;
  it('formats relative times in English', () => {
    expect(formatAgo(null, now)).toBe('');
    expect(formatAgo(1_000_000 - 5, now)).toBe('just now');
    expect(formatAgo(1_000_000 + 30, now)).toBe('just now');
    expect(formatAgo(1_000_000 - 5 * 60, now)).toBe('5 min ago');
    expect(formatAgo(1_000_000 - 3 * 3600, now)).toBe('3 h ago');
    expect(formatAgo(1_000_000 - 2 * 86400, now)).toBe('2 d ago');
  });
});

describe('formatBytes', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });
});

describe('statusLabel', () => {
  it('maps backend statuses to labels', () => {
    expect(statusLabel('completed')).toBe('Completed');
    expect(statusLabel('failed')).toBe('Failed');
    expect(statusLabel('canceled')).toBe('Canceled');
    expect(statusLabel('cancelled')).toBe('Canceled');
    expect(statusLabel('downloading')).toBe('Downloading');
    expect(statusLabel('some_new_state')).toBe('Some new state');
    expect(statusLabel('')).toBe('');
  });
});
