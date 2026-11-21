/**
 * Status badges on model cards in Civitai feeds/grids.
 *
 * A "card" is any <a href="/models/<id>..."> that contains an image or video.
 * That is the only assumption about Civitai's markup; feeds are virtualised,
 * so anchors can be recycled with a new href and are re-checked every scan.
 */
import { isCardSized } from '@/lib/card-geometry';
import { parseModelUrl } from '@/lib/civitai-url';
import { h } from '@/lib/dom';
import { send, type CardStatus } from '@/lib/messages';
import { cardState, STATE_LABELS } from '@/lib/state';
import type { LibraryState } from '@/lib/types';

const STATUS_TTL_MS = 30_000;
const ACTIVE_TTL_MS = 4_000;
const MAX_CLIMB = 8;

interface Cached {
  at: number;
  status: CardStatus;
}

const statusCache = new Map<number, Cached>();
const bound = new WeakMap<HTMLAnchorElement, { modelId: number; versionId: number | null; badge: HTMLElement }>();
let inflight = false;
let rescanAfterInflight = false;
let generation = 0;

export interface CardOptions {
  enabled: boolean;
  hideInLibrary: boolean;
  /** Model shown on the current page (its own links are not badged). */
  currentModelId: number | null;
  /** Ask the caller for a new (debounced) scan, e.g. after a skipped one. */
  requestScan?: () => void;
}

let requestScan: (() => void) | undefined;

function isActive(state: LibraryState): boolean {
  return state === 'queued' || state === 'downloading' || state === 'paused';
}

function isFresh(c: Cached | undefined): c is Cached {
  if (!c) return false;
  const ttl = isActive(c.status.state) ? ACTIVE_TTL_MS : STATUS_TTL_MS;
  return Date.now() - c.at < ttl;
}

/**
 * Highest ancestor that still only links to this one model and is about the
 * size of the card link: the card box. The size check matters because
 * Civitai's virtualised grid renders off-screen neighbours as empty shells.
 */
function cardRoot(anchor: HTMLAnchorElement, modelId: number): HTMLElement {
  const hidden = anchor.closest<HTMLElement>('[data-lm-hidden]');
  if (hidden) return hidden;
  const base = anchor.getBoundingClientRect();
  let node: HTMLElement = anchor;
  for (let i = 0; i < MAX_CLIMB; i++) {
    const parent = node.parentElement;
    if (!parent || parent === document.body) break;
    if (!isCardSized(base, parent.getBoundingClientRect())) break;
    const links = parent.querySelectorAll<HTMLAnchorElement>('a[href*="/models/"]');
    const foreign = Array.from(links).some((a) => parseModelUrl(a.href)?.modelId !== modelId);
    if (foreign) break;
    node = parent;
  }
  return node;
}

function findCards(currentModelId: number | null): Array<{ anchor: HTMLAnchorElement; modelId: number; versionId: number | null }> {
  const out: Array<{ anchor: HTMLAnchorElement; modelId: number; versionId: number | null }> = [];
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>('a[href*="/models/"]')) {
    if (!anchor.querySelector('img, video')) continue;
    const ref = parseModelUrl(anchor.href);
    if (!ref || ref.modelId === currentModelId) continue;
    out.push({ anchor, ...ref });
  }
  return out;
}

function applyStatus(
  badge: HTMLElement,
  anchor: HTMLAnchorElement,
  modelId: number,
  versionId: number | null,
  opts: CardOptions,
): void {
  const state: LibraryState = cardState(statusCache.get(modelId)?.status, versionId);
  if (badge.dataset.state !== state) {
    badge.dataset.state = state;
    badge.querySelector('.lm-ext-label')!.textContent = state === 'none' ? '' : STATE_LABELS[state];
  }
  if (opts.hideInLibrary && state === 'in-library') {
    cardRoot(anchor, modelId).setAttribute('data-lm-hidden', '1');
  } else {
    anchor.closest('[data-lm-hidden]')?.removeAttribute('data-lm-hidden');
  }
}

function makeBadge(modelId: number, versionId: number | null): HTMLElement {
  const add = h(
    'button',
    {
      class: 'lm-ext-add',
      type: 'button',
      title: 'Add to LoRA Manager queue',
      onclick: (e: Event) => {
        // The badge lives inside the card link: do not navigate.
        e.preventDefault();
        e.stopPropagation();
        const btn = e.currentTarget as HTMLButtonElement;
        btn.disabled = true;
        btn.textContent = '…';
        // The card has no version list: the background fills the thumbnail
        // and names from its cached (or freshly fetched) version list.
        send({ type: 'enqueue', modelId, versionId, startNow: false })
          .then(() => {
            statusCache.set(modelId, { at: Date.now(), status: { state: 'queued' } });
            btn.textContent = '✓';
            // Show the new state now instead of after the next scan.
            const badge = btn.closest<HTMLElement>('.lm-ext-badge');
            if (badge) {
              badge.dataset.state = 'queued';
              badge.querySelector('.lm-ext-label')!.textContent = STATE_LABELS.queued;
            }
          })
          .catch((err: Error) => {
            btn.textContent = '!';
            btn.title = err.message;
          })
          .finally(() => setTimeout(() => {
            btn.disabled = false;
            btn.textContent = '+ LM';
          }, 2500));
      },
    },
    '+ LM',
  );
  return h('span', { class: 'lm-ext-badge', 'data-state': 'none' }, h('span', { class: 'lm-ext-label' }), add);
}

export function clearCards(): void {
  document.querySelectorAll('.lm-ext-badge').forEach((el) => el.remove());
  document.querySelectorAll('[data-lm-hidden]').forEach((el) => el.removeAttribute('data-lm-hidden'));
}

/** Idempotent: safe to call on every DOM mutation (debounced by the caller). */
export async function scanCards(opts: CardOptions): Promise<void> {
  if (!opts.enabled) return clearCards();
  requestScan = opts.requestScan;

  const cards = findCards(opts.currentModelId);
  for (const { anchor, modelId, versionId } of cards) {
    const current = bound.get(anchor);
    if (current && current.modelId === modelId && current.versionId === versionId && current.badge.isConnected) continue;
    current?.badge.remove();
    anchor.querySelectorAll(':scope > .lm-ext-badge').forEach((el) => el.remove());
    if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';
    const badge = makeBadge(modelId, versionId);
    anchor.append(badge);
    bound.set(anchor, { modelId, versionId, badge });
  }

  // A newer scan (e.g. after toggling hide-in-library) may start while this
  // one awaits the backend; only the newest scan applies its options.
  const gen = ++generation;
  const stale = [...new Set(cards.map((c) => c.modelId))].filter((id) => !isFresh(statusCache.get(id)));
  if (stale.length && inflight) {
    rescanAfterInflight = true;
  } else if (stale.length) {
    inflight = true;
    try {
      const res = await send({ type: 'cards-status', modelIds: stale });
      const now = Date.now();
      for (const [key, status] of Object.entries(res)) {
        statusCache.set(Number(key), { at: now, status });
      }
    } catch {
      // Backend offline: leave badges empty, retry on next (debounced) scan.
    } finally {
      inflight = false;
    }
    if (rescanAfterInflight) {
      rescanAfterInflight = false;
      requestScan?.();
    }
  }

  if (gen !== generation) return;
  if (!opts.hideInLibrary) {
    // Civitai empties cards that are out of view (display:none counts), so a
    // hidden card has no link left to find: un-hide by attribute instead.
    document.querySelectorAll('[data-lm-hidden]').forEach((el) => el.removeAttribute('data-lm-hidden'));
  }
  for (const { anchor, modelId, versionId } of cards) {
    const b = bound.get(anchor);
    if (b) applyStatus(b.badge, anchor, modelId, versionId, opts);
  }
}

/** True while some card shows a queue state that should be refreshed soon. */
export function hasActiveCards(): boolean {
  for (const c of statusCache.values()) if (isActive(c.status.state)) return true;
  return false;
}
