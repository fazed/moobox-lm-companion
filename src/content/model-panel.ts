/**
 * LoRA Manager panel on Civitai model pages. Rendered in a shadow root so
 * Civitai's styles cannot leak in. The content script places the host inline
 * in Civitai's right sidebar when it can find a stable anchor there, and
 * falls back to a fixed floating panel otherwise.
 *
 * The panel is usable at once: queueing only needs the model id and the
 * version from the URL (or the page's own version list). The library/queue
 * state arrives quickly from the background; the backend's version list (a
 * Civitai lookup, slow when Civitai is) is merged in when it arrives.
 *
 * The model's versions are a checkbox list, so several versions can be
 * queued at once. The DOM is built once and updated in place on every
 * poll, so the list keeps its scroll position, focus and checked boxes.
 */
import type { ModelRef } from '@/lib/civitai-url';
import { h } from '@/lib/dom';
import { panelVersions, type PageModelInfo, type PanelVersion } from '@/lib/page-versions';
import { OWN_HOST_ATTR, type InsertionPoint } from '@/lib/sidebar-anchor';
import { send, type ModelStatus } from '@/lib/messages';
import { STATE_LABELS, stateLabel, versionState, type VersionState } from '@/lib/state';
import { tallyBatch } from '@/lib/enqueue-batch';
import {
  actionableIds,
  enqueueSummary,
  isSingleVersion,
  planEnqueue,
  type EnqueueOutcome,
} from '@/lib/version-selection';
import { PANEL_CSS } from './styles';

const HOST_ID = 'lm-ext-model-panel';
const FAST_POLL_MS = 2000;
const SLOW_POLL_MS = 20_000;
/** Download waits this long for a pending version list (thumbnails) before queueing anyway. */
const VERSIONS_WAIT_MS = 6_000;
/** Row key of "the version Civitai shows" when no version id is known yet. */
const LATEST = 0;

let collapsed = false;

export type PanelMode = 'inline' | 'floating';

/** One line of the version list. */
interface Target {
  /** Version id, or LATEST (enqueued without a version id). */
  id: number;
  label: string;
  /** Real version name (sent with the queue request), may be empty. */
  name: string;
  thumbnailUrl: string | null;
}

interface Row {
  li: HTMLLIElement;
  cb: HTMLInputElement;
  name: HTMLSpanElement;
  state: HTMLSpanElement;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Mantine's accordion chevron (the exact SVG Civitai renders on its
 * "Details" card). Points down; CSS rotates it up while the panel is open.
 */
function chevronIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 15 15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M3.13523 6.15803C3.3241 5.95657 3.64052 5.94637 3.84197 6.13523L7.5 9.56464L11.158 6.13523C11.3595 5.94637 11.6759 5.95657 11.8648 6.15803C12.0536 6.35949 12.0434 6.67591 11.842 6.86477L7.84197 10.6148C7.64964 10.7951 7.35036 10.7951 7.15803 10.6148L3.15803 6.86477C2.95657 6.67591 2.94637 6.35949 3.13523 6.15803Z',
  );
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('fill-rule', 'evenodd');
  path.setAttribute('clip-rule', 'evenodd');
  svg.append(path);
  return svg;
}

/**
 * Compact per-row state text (the full label is the tooltip). In-library and
 * downloaded-before rows show a Tabler icon instead (drawn by PANEL_CSS).
 */
function shortLabel(s: VersionState): string {
  switch (s.state) {
    case 'none':
    case 'in-library':
    case 'downloaded-before':
      return '';
    case 'downloading':
      return `${s.progress}%`;
    default:
      return STATE_LABELS[s.state];
  }
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function setMsg(el: HTMLElement, text: string | null, isError = false): void {
  el.hidden = !text;
  setText(el, text ?? '');
  el.classList.toggle('err', isError);
}

export class ModelPanel {
  private host: HTMLElement;
  private root: ShadowRoot;
  private status: ModelStatus | null = null;
  /** Set when the background/backend could not be reached at all. */
  private offline = false;
  private versionsLoading = true;
  /** Version shown on the page (URL, else Civitai's default: the newest). */
  private current: number | null;
  /** Checked rows (version ids, or LATEST). Survives polling. */
  private checked = new Set<number>();
  /** The user changed the checkboxes: page version changes no longer reset them. */
  private touched = false;
  private message = '';
  private messageIsError = false;
  private working = false;
  private opening = false;
  private timer: number | undefined;
  private destroyed = false;
  private loadSeq = 0;
  private rows = new Map<number, Row>();
  private el: {
    panel: HTMLDivElement;
    headBadge: HTMLSpanElement;
    arrow: HTMLSpanElement;
    list: HTMLUListElement;
    tools: HTMLDivElement;
    download: HTMLButtonElement;
    openLm: HTMLButtonElement;
    unsupported: HTMLDivElement;
    versionsError: HTMLDivElement;
    others: HTMLDivElement;
    message: HTMLDivElement;
  };

  constructor(
    private ref: ModelRef,
    private page: PageModelInfo | null = null,
  ) {
    // No version in the URL: Civitai shows the first (newest) one.
    this.current = ref.versionId ?? page?.versions[0]?.id ?? null;
    this.checked.add(this.current ?? LATEST);
    document.getElementById(HOST_ID)?.remove();
    // Not attached yet: the content script decides where it goes.
    this.host = h('div', { id: HOST_ID, [OWN_HOST_ATTR]: '' });
    this.root = this.host.attachShadow({ mode: 'open' });
    this.el = this.build();
    this.render();
    // Polling pauses in a hidden tab: load as soon as the tab is shown, not
    // after the next (slow) poll.
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.load();
  }

  private readonly onVisibility = (): void => {
    if (!document.hidden && !this.destroyed) void this.load();
  };

  get modelId(): number {
    return this.ref.modelId;
  }

  /** Current placement, or null while not attached to the page. */
  get mode(): PanelMode | null {
    if (!this.host.isConnected) return null;
    return this.host.dataset.mode === 'inline' ? 'inline' : 'floating';
  }

  /** Put the panel at `point` in the page (no-op when already there). */
  placeInline(point: InsertionPoint<Element>): void {
    const { parent, before } = point;
    this.host.dataset.mode = 'inline';
    if (this.host.parentElement === parent && this.host.nextElementSibling === before) return;
    parent.insertBefore(this.host, before);
  }

  /** Fixed panel in the bottom-right corner (no anchor found). */
  placeFloating(): void {
    this.host.dataset.mode = 'floating';
    if (this.host.parentElement !== document.documentElement) document.documentElement.append(this.host);
  }

  /** Same model, different ?modelVersionId (Civitai version tabs). */
  update(ref: ModelRef): void {
    if (ref.versionId !== null && ref.versionId !== this.current) {
      this.current = ref.versionId;
      // Until the user picks versions, the check follows the page's version.
      if (!this.touched) this.checked = new Set([ref.versionId]);
      this.message = '';
      this.render();
    }
    this.ref = ref;
  }

  destroy(): void {
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    clearTimeout(this.timer);
    this.host.remove();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (this.destroyed) return;
    const active = this.status && Object.keys(this.status.queue).length > 0;
    this.timer = window.setTimeout(() => void this.load(), active ? FAST_POLL_MS : SLOW_POLL_MS);
  }

  private apply(status: ModelStatus): void {
    this.status = status;
    this.offline = false;
    this.versionsLoading = !!status.versionsPending;
    if (this.current === null) this.current = status.versions[0]?.id ?? null;
  }

  private async load(force = false): Promise<void> {
    // A hidden tab skips polls, but the first load still runs so the
    // background starts fetching the version list (thumbnails) early.
    if (document.hidden && !force && (this.status || this.offline)) return this.schedule();
    const seq = ++this.loadSeq;
    let pending = false;
    try {
      // Fast answer first: library + queue, plus the version list if cached.
      const status = await send({ type: 'model-status', modelId: this.ref.modelId, force, wait: false });
      if (this.destroyed || seq !== this.loadSeq) return;
      const hadQueue = this.status && Object.keys(this.status.queue).length > 0;
      this.apply(status);
      pending = !!status.versionsPending;
      // A download just left the queue: fetch fresh library state once.
      if (hadQueue && !Object.keys(status.queue).length && !force) return this.load(true);
    } catch (err) {
      if (this.destroyed || seq !== this.loadSeq) return;
      this.status = null;
      this.offline = true;
      this.versionsLoading = false;
      this.message = (err as Error).message;
      this.messageIsError = true;
    }
    this.render();
    this.schedule();
    if (pending) void this.loadVersions(seq);
  }

  /** Wait for the backend's version list (one request per model, shared). */
  private async loadVersions(seq: number): Promise<void> {
    try {
      const status = await send({ type: 'model-status', modelId: this.ref.modelId, wait: true });
      // A newer load supersedes this answer; it reads the then-cached list.
      if (this.destroyed || seq !== this.loadSeq) return;
      this.apply(status);
    } catch {
      if (this.destroyed || seq !== this.loadSeq) return;
      this.versionsLoading = false;
    }
    this.render();
  }

  /** Rows of the list: the model's versions, plus the page's version when missing. */
  private targets(versions: PanelVersion[]): Target[] {
    const out: Target[] = versions.map((v) => ({
      id: v.id,
      label: v.name || `Version ${v.id}`,
      name: v.name,
      thumbnailUrl: v.thumbnailUrl,
    }));
    // URL version missing from the list (or no list yet): keep it queueable.
    if (!versions.some((v) => v.id === this.current)) {
      const loading = this.versionsLoading && !this.offline && !versions.length ? ' · loading versions…' : '';
      const label = this.current !== null ? `Version ${this.current}` : 'Latest version';
      out.unshift({ id: this.current ?? LATEST, label: label + loading, name: '', thumbnailUrl: null });
    }
    return out;
  }

  /** Rows to queue: the checked ones, or the only version (list hidden). */
  private selected(targets: Target[], versions: PanelVersion[]): Target[] {
    if (isSingleVersion(versions.length, targets.length)) return targets;
    return targets.filter((t) => this.checked.has(t.id));
  }

  private stateOf(id: number, versions: PanelVersion[]): VersionState {
    const st = this.status;
    if (!st) return { state: 'none', progress: 0 };
    const merged = { ...st, versions };
    return id === LATEST ? versionState(merged, null) : versionState(merged, id, { exact: true });
  }

  /**
   * The backend version list (with thumbnails) has not arrived but is on its
   * way: wait for it briefly, so the queue rows get thumbnails and names.
   * Gives up after VERSIONS_WAIT_MS and queues with what the page has.
   */
  private async awaitVersions(): Promise<void> {
    if (this.offline || this.status?.versions.length) return;
    if (this.status && !this.status.versionsPending) return; // lookup failed: nothing to wait for
    this.message = 'Loading versions…';
    this.messageIsError = false;
    this.render();
    try {
      const status = await send(
        { type: 'model-status', modelId: this.ref.modelId, wait: true },
        { timeoutMs: VERSIONS_WAIT_MS },
      );
      if (this.destroyed) return;
      this.apply(status);
      // Moves a "latest version" check onto the now known version.
      this.render();
    } catch {
      // Timed out or failed: queue anyway (the background fills what it can).
    }
  }

  /** Append the checked versions to the end of the backend queue. */
  private async enqueue(): Promise<void> {
    if (this.working) return;
    this.working = true;
    await this.awaitVersions();
    if (this.destroyed) return;
    const versions = panelVersions(this.status, this.page);
    const checked = this.selected(this.targets(versions), versions);
    const plan = planEnqueue(checked, (id) => this.stateOf(id ?? LATEST, versions).state);
    if (!plan.order.length) {
      this.working = false;
      ({ text: this.message, isError: this.messageIsError } = enqueueSummary(tallyBatch([], plan.skipped.length)));
      this.render();
      return;
    }
    this.messageIsError = false;
    const n = plan.order.length;
    this.message = n > 1 ? `Adding ${n} versions to the queue…` : 'Adding to queue…';
    this.render();
    const modelName = this.status?.modelName || this.page?.modelName || undefined;
    const items = plan.order.map((t) => ({
      modelId: this.ref.modelId,
      versionId: t.id === LATEST ? null : t.id,
      modelName,
      versionName: t.name || undefined,
      thumbnailUrl: t.thumbnailUrl ?? undefined,
      startNow: false,
    }));
    let outcome: EnqueueOutcome;
    try {
      const { results } = await send({ type: 'enqueue-many', items });
      outcome = tallyBatch(results, plan.skipped.length);
    } catch (err) {
      // The whole request failed (background unreachable): every item failed.
      outcome = tallyBatch(items.map(() => ({ error: (err as Error).message })), plan.skipped.length);
    }
    if (this.destroyed) return;
    this.working = false;
    ({ text: this.message, isError: this.messageIsError } = enqueueSummary(outcome));
    await this.load(true);
  }

  /**
   * Open this model in LoRA Manager (new tab, opened by the background).
   * The background finds the local file for the modern UI's detail drawer;
   * the version shown on the page is preferred when it is in the library.
   */
  private async openInLm(): Promise<void> {
    if (this.opening) return;
    this.opening = true;
    this.el.openLm.setAttribute('aria-busy', 'true');
    const lib = this.status?.libraryVersionIds ?? [];
    const versionId = this.current !== null && lib.includes(this.current) ? this.current : (lib[0] ?? null);
    try {
      await send({
        type: 'open-in-lm',
        modelId: this.ref.modelId,
        versionId,
        modelName: this.status?.modelName || this.page?.modelName || '',
      });
    } catch (err) {
      this.message = `Could not open LoRA Manager: ${(err as Error).message}`;
      this.messageIsError = true;
    } finally {
      this.opening = false;
      this.el.openLm.removeAttribute('aria-busy');
      this.render();
    }
  }

  private toggle(id: number, on: boolean): void {
    this.touched = true;
    if (on) this.checked.add(id);
    else this.checked.delete(id);
    if (!this.messageIsError) this.message = '';
    this.render();
  }

  private selectAll(): void {
    const versions = panelVersions(this.status, this.page);
    const ids = this.targets(versions).map((t) => t.id);
    this.touched = true;
    this.checked = new Set(actionableIds(ids, (id) => this.stateOf(id, versions).state));
    this.message = '';
    this.render();
  }

  private clearSelection(): void {
    this.touched = true;
    this.checked.clear();
    this.message = '';
    this.render();
  }

  /** The static skeleton; render() only updates it. */
  private build(): ModelPanel['el'] {
    const headBadge = h('span', { class: 'badge loading' }, 'Loading…');
    const arrow = h('span', { class: 'chevron' }, chevronIcon());
    const list = h('ul', { class: 'versions', 'aria-label': 'Versions' });
    const tools = h(
      'div',
      { class: 'tools' },
      h('button', { class: 'link', type: 'button', onclick: () => this.selectAll() }, 'Select all not in library'),
      h('button', { class: 'link', type: 'button', onclick: () => this.clearSelection() }, 'Clear'),
    );
    const download = h('button', { class: 'primary', type: 'button', onclick: () => void this.enqueue() });
    const openLm = h(
      'button',
      {
        class: 'link open-lm',
        type: 'button',
        hidden: true,
        title: 'Show this model in LoRA Manager (opens a new tab)',
        onclick: () => void this.openInLm(),
      },
      'Open in LoRA Manager',
    );
    const msg = () => h('div', { class: 'msg', hidden: true });
    const el = {
      panel: h('div', { class: 'panel' }),
      headBadge,
      arrow,
      list,
      tools,
      download,
      openLm,
      unsupported: msg(),
      versionsError: msg(),
      others: msg(),
      // Results of Download / Open in LoRA Manager are announced.
      message: h('div', { class: 'msg', hidden: true, role: 'status' }),
    };
    el.panel.append(
      h(
        'div',
        {
          class: 'head',
          onclick: () => {
            collapsed = !collapsed;
            this.render();
          },
        },
        h('b', {}, 'LoRA Manager'),
        headBadge,
        arrow,
      ),
      // Toolbar and rows run edge to edge with dividers (like Civitai's
      // Details card); the button and messages sit in a padded footer.
      h(
        'div',
        { class: 'body' },
        tools,
        list,
        h('div', { class: 'foot' }, download, openLm, el.unsupported, el.versionsError, el.others, el.message),
      ),
    );
    this.root.replaceChildren(h('style', {}, PANEL_CSS), el.panel);
    return el;
  }

  private createRow(id: number): Row {
    const cb = h('input', { type: 'checkbox' });
    cb.addEventListener('change', () => this.toggle(id, cb.checked));
    const name = h('span', { class: 'name' });
    const state = h('span', { class: 'state' });
    const li = h('li', {}, h('label', {}, cb, name, state));
    const row = { li, cb, name, state };
    this.rows.set(id, row);
    return row;
  }

  private renderRows(targets: Target[], stateOf: (id: number) => VersionState): void {
    const ids = new Set(targets.map((t) => t.id));
    for (const [id, row] of this.rows) {
      if (ids.has(id)) continue;
      row.li.remove();
      this.rows.delete(id);
    }
    for (const t of targets) {
      const row = this.rows.get(t.id) ?? this.createRow(t.id);
      const vs = stateOf(t.id);
      const isCurrent = t.id === (this.current ?? LATEST);
      row.li.classList.toggle('current', isCurrent);
      row.li.title = isCurrent ? 'The version shown on this page' : '';
      setText(row.name, t.label);
      const on = this.checked.has(t.id);
      if (row.cb.checked !== on) row.cb.checked = on;
      row.li.dataset.state = vs.state;
      row.state.title = vs.state === 'none' ? '' : stateLabel(vs);
      setText(row.state, shortLabel(vs));
    }
    // Reorder only when needed: moving nodes would drop focus.
    const want = targets.map((t) => this.rows.get(t.id)!.li);
    const list = this.el.list;
    if (want.length !== list.children.length || want.some((li, i) => list.children[i] !== li)) list.replaceChildren(...want);
  }

  private render(): void {
    const st = this.status;
    const versions = panelVersions(st, this.page);
    const offline = this.offline && !st;
    const el = this.el;

    // A known page version replaces the "latest version" placeholder.
    if (this.current !== null && this.checked.delete(LATEST)) this.checked.add(this.current);

    const stateOf = (id: number) => this.stateOf(id, versions);
    const targets = this.targets(versions);

    el.panel.classList.toggle('collapsed', collapsed);
    el.panel.firstElementChild?.setAttribute('title', collapsed ? 'Expand' : 'Collapse');
    const headState = st ? versionState({ ...st, versions }, this.current) : null;
    el.headBadge.className = `badge ${offline ? 'offline' : headState ? headState.state : 'loading'}`;
    setText(el.headBadge, offline ? 'Offline' : headState ? stateLabel(headState) : 'Loading…');

    this.renderRows(targets, stateOf);
    // A single-version model needs no checklist: Download queues that version.
    el.list.hidden = isSingleVersion(versions.length, targets.length);
    el.tools.hidden = targets.length < 2;

    const checked = this.selected(targets, versions);
    const n = planEnqueue(checked, (id) => stateOf(id ?? LATEST).state).order.length;
    setText(el.download, n > 1 ? `Download (${n})` : 'Download');
    const unsupported = st && !st.supported;
    // Never disabled just because the version list is still loading.
    const disabled = offline || this.working || !!unsupported || n === 0;
    el.download.disabled = disabled;
    const nothing = el.list.hidden ? 'This version is already in the library or queue' : 'Check a version that is not in the library or queue';
    el.download.title = n === 0 && !offline ? nothing : 'Add to the end of the LoRA Manager queue';
    // Only for models with local files: there is something to show.
    el.openLm.hidden = offline || !st || st.libraryVersionIds.length === 0;

    setMsg(el.unsupported, unsupported ? `Type not supported by LoRA Manager (${st.reason ?? st.modelType ?? ''})` : null, true);
    setMsg(
      el.versionsError,
      st?.error && !versions.length ? `Version list unavailable (${st.error}); using the version from the URL.` : null,
    );
    // With a version list the rows show this themselves.
    setMsg(
      el.others,
      st && !versions.length && this.current !== null && st.libraryVersionIds.some((id) => id !== this.current)
        ?'Another version of this model is already in the library.'
        : null,
    );
    setMsg(el.message, this.message || null, this.messageIsError);
  }
}
