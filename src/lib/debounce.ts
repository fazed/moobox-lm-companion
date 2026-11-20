/**
 * Debounce with a maximum wait: bursts are coalesced, but a steady stream of
 * calls (e.g. DOM mutations while scrolling an infinite feed) still runs `fn`
 * at least every `maxWaitMs`. A plain debounce would starve in that case.
 */
export function debounceMaxWait(fn: () => void, maxWaitMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstAt: number | null = null;

  const run = () => {
    timer = undefined;
    firstAt = null;
    fn();
  };

  return {
    schedule(delayMs: number): void {
      const now = Date.now();
      if (firstAt === null) firstAt = now;
      const wait = Math.max(0, Math.min(delayMs, firstAt + maxWaitMs - now));
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(run, wait);
    },
    cancel(): void {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      firstAt = null;
    },
  };
}
