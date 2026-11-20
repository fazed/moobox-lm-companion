/**
 * Locates stable spots in the right sidebar of a Civitai model page.
 *
 * Civitai is a Next.js app with hashed CSS-module class names, so nothing
 * here relies on those. The traits used, in order of preference:
 *  - `data-tour="model:download"` / `data-tour="model:create"` (onboarding
 *    tour hooks on the Download card and the Create button);
 *  - a card (Mantine's static `mantine-Card-root` class) that contains a
 *    `/api/download/models/` link;
 *  - a button/link whose visible text is exactly "Create", outside the
 *    site header/navigation.
 *
 * Only a tiny element interface is used (no selectors), so the logic can be
 * unit-tested with plain objects instead of a DOM implementation.
 */
export interface ElementLike {
  tagName: string;
  className?: unknown;
  textContent: string | null;
  parentElement: ElementLike | null;
  children: ArrayLike<ElementLike>;
  getAttribute(name: string): string | null;
}

export interface InsertionPoint<E extends ElementLike = ElementLike> {
  parent: E;
  /** Insert before this child; null appends. */
  before: E | null;
}

/** Subtrees never searched: site chrome, non-content nodes, our own UI. */
const SKIP_TAGS = new Set(['HEADER', 'NAV', 'FOOTER', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE', 'IFRAME']);
export const OWN_HOST_ATTR = 'data-lm-ext-host';

const norm = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();
const tag = (el: ElementLike) => el.tagName.toUpperCase();

function hasClass(el: ElementLike, name: string): boolean {
  const cls = typeof el.className === 'string' ? el.className : '';
  return cls.split(/\s+/).includes(name);
}

/** Depth-first search, skipping site chrome and our own nodes. */
function find<E extends ElementLike>(root: E, pred: (el: E) => boolean): E | null {
  const stack: E[] = [root];
  while (stack.length) {
    const el = stack.pop()!;
    if (el !== root && (SKIP_TAGS.has(tag(el)) || el.getAttribute(OWN_HOST_ATTR) !== null)) continue;
    if (pred(el)) return el;
    const kids = el.children;
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i] as E);
  }
  return null;
}

function closest<E extends ElementLike>(el: E, pred: (el: E) => boolean, maxDepth = 12): E | null {
  let cur: E | null = el;
  for (let i = 0; cur && i <= maxDepth; i++) {
    if (pred(cur)) return cur;
    cur = cur.parentElement as E | null;
  }
  return null;
}

const isCard = (el: ElementLike) => hasClass(el, 'mantine-Card-root') || hasClass(el, 'mantine-Paper-root');
const isClickable = (el: ElementLike) => tag(el) === 'BUTTON' || tag(el) === 'A';
const isDownloadLink = (el: ElementLike) =>
  tag(el) === 'A' && (el.getAttribute('href') ?? '').includes('/api/download/models/');

function nextSibling<E extends ElementLike>(el: E): E | null {
  const kids = el.parentElement?.children;
  if (!kids) return null;
  for (let i = 0; i < kids.length - 1; i++) if (kids[i] === el) return kids[i + 1] as E;
  return null;
}

/** The sidebar card holding Civitai's file list and Download button. */
export function findDownloadCard<E extends ElementLike>(root: E): E | null {
  const tour = find(root, (el) => el.getAttribute('data-tour') === 'model:download');
  if (tour) return tour;
  const link = find(root, isDownloadLink);
  return link ? closest(link, isCard) : null;
}

/** The big "Create" (generate) button in the sidebar, if present. */
export function findCreateButton<E extends ElementLike>(root: E): E | null {
  const tour = find(root, (el) => el.getAttribute('data-tour') === 'model:create');
  if (tour) return tour;
  return find(root, (el) => isClickable(el) && norm(el.textContent) === 'Create' && !!closest(el, isCard));
}

/**
 * The element to hide for "hide the Create button": the button's wrapper when
 * it only holds that button (plus decorations such as the "Recently loaded"
 * badge), otherwise the button itself. Never the row of icon buttons.
 */
export function createHideTarget<E extends ElementLike>(button: E): E {
  const parent = button.parentElement as E | null;
  if (!parent || isCard(parent)) return button;
  let clickables = 0;
  find(parent, (el) => {
    if (isClickable(el)) clickables++;
    return false;
  });
  return clickables === 1 ? parent : button;
}

/**
 * Where the inline panel goes: directly before the Download card (i.e.
 * between the Create card and the Download card), or else directly after the
 * card holding the Create button. Null when neither is on the page.
 */
export function findPanelAnchor<E extends ElementLike>(root: E): InsertionPoint<E> | null {
  const download = findDownloadCard(root);
  if (download?.parentElement) return { parent: download.parentElement as E, before: download };
  const create = findCreateButton(root);
  if (!create) return null;
  const block = closest(create, isCard) ?? createHideTarget(create);
  if (!block.parentElement) return null;
  return { parent: block.parentElement as E, before: nextSibling(block) };
}
