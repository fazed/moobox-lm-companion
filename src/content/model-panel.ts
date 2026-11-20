/**
 * LoRA Manager panel on Civitai model pages. Rendered in a shadow root so
 * Civitai's styles cannot leak in. The content script places the host inline
 * in Civitai's right sidebar when it can find a stable anchor there, and
 * falls back to a fixed floating panel otherwise.
 */
import type { ModelRef } from '@/lib/civitai-url';
import { h } from '@/lib/dom';
import { OWN_HOST_ATTR, type InsertionPoint } from '@/lib/sidebar-anchor';
import { send, type ModelStatus } from '@/lib/messages';
import { stateLabel, versionState } from '@/lib/state';
import { PANEL_CSS } from './styles';

const HOST_ID = 'lm-ext-model-panel';
const FAST_POLL_MS = 2000;
const SLOW_POLL_MS = 20_000;

let collapsed = false;

export type PanelMode = 'inline' | 'floating';

export class ModelPanel {
  private host: HTMLElement;
  private root: ShadowRoot;
  private status: ModelStatus | null = null;
  private selected: number | null;
  private message = '';
  private messageIsError = false;
  private working = false;
  private timer: number | undefined;
  private destroyed = false;

  constructor(private ref: ModelRef) {
    this.selected = ref.versionId;
    document.getElementById(HOST_ID)?.remove();
    // Not attached yet: the content script decides where it goes.
    this.host = h('div', { id: HOST_ID, [OWN_HOST_ATTR]: '' });
    this.root = this.host.attachShadow({ mode: 'open' });
    this.render();
    void this.load();
  }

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
    if (ref.versionId !== null && ref.versionId !== this.selected) {
      this.selected = ref.versionId;
      this.message = '';
      this.render();
    }
    this.ref = ref;
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.timer);
    this.host.remove();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (this.destroyed) return;
    const active = this.status && Object.keys(this.status.queue).length > 0;
    this.timer = window.setTimeout(() => void this.load(), active ? FAST_POLL_MS : SLOW_POLL_MS);
  }

  private async load(force = false): Promise<void> {
    if (document.hidden && !force) return this.schedule();
    try {
      const status = await send({ type: 'model-status', modelId: this.ref.modelId, force });
      if (this.destroyed) return;
      const hadQueue = this.status && Object.keys(this.status.queue).length > 0;
      this.status = status;
      if (this.selected === null) this.selected = status.versions[0]?.id ?? null;
      // A download just left the queue: fetch fresh library state once.
      if (hadQueue && !Object.keys(status.queue).length && !force) return this.load(true);
    } catch (err) {
      this.status = null;
      this.message = (err as Error).message;
      this.messageIsError = true;
    }
    this.render();
    this.schedule();
  }

  private async enqueue(startNow: boolean): Promise<void> {
    if (this.working) return;
    this.working = true;
    this.message = startNow ? 'Starting download…' : 'Adding to queue…';
    this.messageIsError = false;
    this.render();
    const version = this.status?.versions.find((v) => v.id === this.selected);
    try {
      const res = await send({
        type: 'enqueue',
        modelId: this.ref.modelId,
        versionId: this.selected,
        modelName: this.status?.modelName || undefined,
        versionName: version?.name,
        thumbnailUrl: version?.thumbnailUrl ?? undefined,
        startNow,
      });
      this.message = res.duplicate ? 'Already in the queue' : startNow ? 'Download started' : 'Added to queue';
    } catch (err) {
      this.message = (err as Error).message;
      this.messageIsError = true;
    } finally {
      this.working = false;
    }
    await this.load(true);
  }

  private render(): void {
    const st = this.status;
    const vs = st ? versionState(st, this.selected) : null;
    const offline = !st;

    const badge = offline
      ? h('span', { class: 'badge offline' }, 'Offline')
      : h('span', { class: `badge ${vs!.state}` }, stateLabel(vs!));

    const select = h(
      'select',
      {
        disabled: offline || !st.versions.length,
        title: 'Version',
        onchange: (e: Event) => {
          this.selected = Number((e.target as HTMLSelectElement).value) || null;
          this.message = '';
          this.render();
        },
      },
      ...(st?.versions.length
        ? st.versions.map((v) => {
            const mark = v.inLibrary ? ' ✓' : v.hasBeenDownloaded ? ' ↓' : '';
            const opt = h('option', { value: v.id }, `${v.name || `Version ${v.id}`}${mark}`);
            opt.selected = v.id === this.selected;
            return opt;
          })
        : [h('option', { value: this.selected ?? '' }, this.selected ? `Version ${this.selected}` : 'Latest version')]),
    );

    const unsupported = st && !st.supported;
    const busy = vs && (vs.state === 'queued' || vs.state === 'downloading' || vs.state === 'paused');
    const disabled = offline || this.working || !!unsupported || !!busy;

    const others =
      st && this.selected !== null && st.libraryVersionIds.some((id) => id !== this.selected)
        ? h('div', { class: 'msg' }, 'Another version of this model is already in the library.')
        : null;

    const panel = h(
      'div',
      { class: `panel${collapsed ? ' collapsed' : ''}` },
      h(
        'div',
        {
          class: 'head',
          title: collapsed ? 'Expand' : 'Collapse',
          onclick: () => {
            collapsed = !collapsed;
            this.render();
          },
        },
        h('b', {}, 'LoRA Manager'),
        badge,
        h('span', {}, collapsed ? '▴' : '▾'),
      ),
      h(
        'div',
        { class: 'body' },
        select,
        vs && (vs.state === 'downloading' || vs.state === 'paused')
          ? h('div', { class: 'bar' }, h('div', { style: `width:${vs.progress}%` }))
          : null,
        h(
          'div',
          { class: 'buttons' },
          h('button', { class: 'primary', disabled, onclick: () => void this.enqueue(true) }, 'Download via LM'),
          h('button', { disabled, onclick: () => void this.enqueue(false) }, 'Add to queue'),
        ),
        unsupported ? h('div', { class: 'msg err' }, `Type not supported by LoRA Manager (${st.reason ?? st.modelType ?? ''})`) : null,
        st?.error ? h('div', { class: 'msg' }, `Version list unavailable: ${st.error}`) : null,
        others,
        this.message ? h('div', { class: `msg${this.messageIsError ? ' err' : ''}` }, this.message) : null,
      ),
    );

    this.root.replaceChildren(h('style', {}, PANEL_CSS), panel);
  }
}
