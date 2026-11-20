import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCardSized } from '@/lib/card-geometry';
import { debounceMaxWait } from '@/lib/debounce';

describe('isCardSized', () => {
  const link = { width: 320, height: 411 };

  it('accepts the card box around the link', () => {
    expect(isCardSized(link, { width: 320, height: 411 })).toBe(true);
    expect(isCardSized(link, { width: 322, height: 480 })).toBe(true);
  });

  it('rejects grid rows and lists', () => {
    // Civitai grid row: four cards side by side.
    expect(isCardSized(link, { width: 1340, height: 411 })).toBe(false);
    // Column of stacked cards.
    expect(isCardSized(link, { width: 320, height: 1700 })).toBe(false);
  });

  it('refuses to judge unmeasured (unrendered) links', () => {
    expect(isCardSized({ width: 0, height: 0 }, { width: 0, height: 0 })).toBe(false);
  });
});

describe('debounceMaxWait', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('coalesces a burst into one call', () => {
    const fn = vi.fn();
    const d = debounceMaxWait(fn, 1000);
    d.schedule(300);
    vi.advanceTimersByTime(100);
    d.schedule(300);
    vi.advanceTimersByTime(299);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('still runs during a continuous stream of calls', () => {
    const fn = vi.fn();
    const d = debounceMaxWait(fn, 1000);
    for (let t = 0; t < 2500; t += 100) {
      d.schedule(300);
      vi.advanceTimersByTime(100);
    }
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('cancel drops the pending call', () => {
    const fn = vi.fn();
    const d = debounceMaxWait(fn, 1000);
    d.schedule(0);
    d.cancel();
    vi.advanceTimersByTime(2000);
    expect(fn).not.toHaveBeenCalled();
  });
});
