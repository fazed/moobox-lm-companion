import { browser } from 'wxt/browser';
import { AUTO_LINK_ORIGIN, modelPageUrl, resolveOrigin } from '@/lib/civitai-origin';
import { h } from '@/lib/dom';
import { formatAgo, formatBytes, statusLabel } from '@/lib/format';
import { send, type QueueAction, type QueueSnapshot } from '@/lib/messages';
import { loadOrigins, type OriginState } from '@/lib/origin-store';
import { getSettings, onSettingsChanged } from '@/lib/settings';
import type { HistoryItem, QueueItem } from '@/lib/types';

const POLL_MS = 1500;
const app = document.getElementById('app')!;

let lastRenderKey = '';
let busy = false;
let actionError = '';
let origins: OriginState = { entries: [], lastOrigin: null };
/** Fixed Civitai origin chosen in the settings, or 'auto'. */
let linkOrigin = AUTO_LINK_ORIGIN;

/** Link to the model on the chosen Civitai site, or the one it was downloaded from. */
function modelLink(modelId: number | null, versionId: number | null): string | null {
  return modelPageUrl(resolveOrigin(origins.entries, modelId, versionId, origins.lastOrigin, linkOrigin), modelId, versionId);
}

function thumb(url: string): Node {
  return url ? h('img', { src: url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'ph' });
}

function titleOf(item: { model_name: string; version_name: string; model_id: number | null; model_version_id: number | null }): Node {
  const text = item.model_name || `Model ${item.model_id ?? '?'}`;
  const href = modelLink(item.model_id, item.model_version_id);
  const title = h('div', { class: 'title', title: text }, href ? h('a', { href, target: '_blank' }, text) : text);
  return title;
}

async function act(action: QueueAction, downloadId: string | null, historyId?: number): Promise<void> {
  await run(() => send({ type: 'queue-action', action, downloadId, historyId }));
}

async function run(fn: () => Promise<unknown>): Promise<void> {
  if (busy) return;
  busy = true;
  actionError = '';
  try {
    await fn();
  } catch (err) {
    actionError = (err as Error).message;
  } finally {
    busy = false;
    lastRenderKey = '';
    void poll();
  }
}

function btn(label: string, title: string, onClick: () => void, cls = 'icon'): HTMLButtonElement {
  return h('button', { class: cls, title, onclick: () => onClick() }, label);
}

function activeRow(item: QueueSnapshot['queue'][number]): Node {
  const live = item.live;
  const pct = Math.round(live?.progress ?? item.progress ?? 0);
  const paused = item.status === 'paused';
  const speed = !paused && live?.bytes_per_second ? ` · ${formatBytes(live.bytes_per_second)}/s` : '';
  const size = live?.total_bytes ? ` · ${formatBytes(live.bytes_downloaded)} / ${formatBytes(live.total_bytes)}` : '';
  const stage = live?.stage ? ` · ${live.stage}` : '';
  return h(
    'div',
    { class: 'item' },
    thumb(item.thumbnail_url),
    h(
      'div',
      { class: 'info' },
      titleOf(item),
      h('div', { class: 'meta' }, `${item.version_name || ''} · ${statusLabel(paused ? 'paused' : item.status)} ${pct}%${size}${speed}${stage}`),
      h('div', { class: 'bar' }, h('div', { style: `width:${pct}%` })),
    ),
    h(
      'div',
      { class: 'actions' },
      paused
        ? btn('▶', 'Resume', () => act('resume', item.download_id))
        : btn('⏸', 'Pause', () => act('pause', item.download_id)),
      btn('✕', 'Cancel', () => act('cancel', item.download_id)),
    ),
  );
}

function queuedRow(item: QueueItem): Node {
  return h(
    'div',
    { class: 'item' },
    thumb(item.thumbnail_url),
    h(
      'div',
      { class: 'info' },
      titleOf(item),
      h('div', { class: 'meta' }, `${item.version_name || 'Unknown version'} · added ${formatAgo(item.added_at)}`),
      item.error ? h('div', { class: 'meta err' }, item.error) : null,
    ),
    h(
      'div',
      { class: 'actions' },
      btn('▶', 'Start now', () => act('start', item.download_id)),
      btn('⤒', 'Move to top', () => act('top', item.download_id)),
      btn('⤓', 'Move to end', () => act('end', item.download_id)),
      btn('✕', 'Cancel (move to history)', () => act('cancel', item.download_id)),
      btn('🗑', 'Remove from queue', () => act('remove', item.download_id)),
    ),
  );
}

function historyRow(item: HistoryItem): Node {
  const retryable = item.status === 'failed' || item.status === 'canceled';
  return h(
    'div',
    { class: 'item' },
    thumb(item.thumbnail_url),
    h(
      'div',
      { class: 'info' },
      titleOf(item),
      h(
        'div',
        { class: 'meta' },
        h('span', { class: `pill ${item.status}` }, statusLabel(item.status)),
        ` ${item.version_name || ''} · ${formatAgo(item.completed_at)}`,
      ),
      item.error ? h('div', { class: 'meta err' }, item.error) : null,
    ),
    h(
      'div',
      { class: 'actions' },
      retryable ? btn('↻', 'Retry', () => act('retry', item.download_id, item.id)) : null,
      btn('🗑', 'Remove from history', () => act('delete-history', item.download_id, item.id)),
    ),
  );
}

function render(snap: QueueSnapshot | null, health: { ok: boolean; backendUrl: string; error?: string }): void {
  const key = JSON.stringify([snap, health, actionError, origins, linkOrigin]);
  if (key === lastRenderKey) return;
  lastRenderKey = key;

  const header = h(
    'header',
    {},
    h('span', { class: `dot ${health.ok ? 'ok' : 'err'}`, title: health.ok ? 'Connected' : 'Not connected' }),
    h('h1', {}, 'LoRA Manager', h('div', { class: 'addr' }, health.backendUrl)),
    btn('⚙', 'Settings', () => void browser.runtime.openOptionsPage()),
  );

  const main = h('main', {});
  if (!health.ok) {
    main.append(h('div', { class: 'banner err' }, health.error ?? 'Backend unreachable', h('br'), 'Check the address in the settings.'));
  }
  if (actionError) main.append(h('div', { class: 'banner err' }, actionError));

  if (snap) {
    const s = snap.stats;
    const paused = snap.queuePaused;
    main.append(
      h(
        'div',
        { class: 'toolbar' },
        h(
          'button',
          {
            class: paused ? 'primary' : '',
            title: paused ? 'Resume queue: new downloads will start again' : 'Do not start new downloads',
            onclick: () => run(() => send({ type: 'set-queue-paused', paused: !paused })),
          },
          paused ? '▶ Resume queue' : '⏸ Pause queue',
        ),
        h('span', { class: 'stats' }, `${s.downloading} active · ${s.queued} waiting · ${s.completed} done · ${s.failed} failed`),
      ),
    );
    if (snap.rateLimitedUntil > Date.now()) {
      const secs = Math.ceil((snap.rateLimitedUntil - Date.now()) / 1000);
      main.append(h('div', { class: 'banner warn' }, `Civitai rate limit: queue resumes in ~${secs}s.`));
    }

    const active = snap.queue.filter((q) => q.status !== 'queued');
    const waiting = snap.queue.filter((q) => q.status === 'queued');

    main.append(
      h('section', {}, h('h2', {}, `Active (${active.length})`), ...(active.length ? active.map(activeRow) : [h('div', { class: 'empty' }, 'No active downloads')])),
      h(
        'section',
        {},
        h(
          'h2',
          {},
          `Waiting (${waiting.length})`,
          h('span', { class: 'spacer' }),
          waiting.length ? btn('Clear waiting', 'Remove all waiting items', () => run(() => send({ type: 'clear-queue', status: 'queued' })), '') : null,
        ),
        ...(waiting.length ? waiting.map(queuedRow) : [h('div', { class: 'empty' }, 'Queue is empty')]),
      ),
      h(
        'section',
        {},
        h(
          'h2',
          {},
          'History',
          h('span', { class: 'spacer' }),
          s.failed + s.canceled > 0 ? btn('↻ Retry failed', 'Re-queue all failed/canceled items', () => run(() => send({ type: 'retry-all' })), '') : null,
          snap.history.length ? btn('Clear done', 'Remove completed items from history', () => run(() => send({ type: 'clear-history', status: 'completed' })), '') : null,
          snap.history.length ? btn('Clear all', 'Clear entire history', () => run(() => send({ type: 'clear-history' })), '') : null,
        ),
        ...(snap.history.length ? snap.history.map(historyRow) : [h('div', { class: 'empty' }, 'No history yet')]),
      ),
    );
  }

  app.replaceChildren(header, main);
}

type Health = { ok: boolean; backendUrl: string; error?: string };
let lastSnap: QueueSnapshot | null = null;
let lastHealth: Health | null = null;

async function poll(): Promise<void> {
  origins = await loadOrigins().catch(() => origins);
  linkOrigin = await getSettings()
    .then((s) => s.linkOrigin)
    .catch(() => linkOrigin);
  const health = await send({ type: 'health' }).catch((err: Error) => ({ ok: false, backendUrl: '', error: err.message }));
  let snap: QueueSnapshot | null = null;
  if (health.ok) {
    try {
      snap = await send({ type: 'snapshot' });
    } catch (err) {
      health.ok = false;
      health.error = (err as Error).message;
    }
  }
  lastSnap = snap;
  lastHealth = health;
  render(snap, health);
}

// Apply a changed link domain right away by re-rendering the last data.
onSettingsChanged((s) => {
  if (s.linkOrigin === linkOrigin) return;
  linkOrigin = s.linkOrigin;
  if (lastHealth && !pointerDown) render(lastSnap, lastHealth);
});

// Do not swap the DOM between mousedown and mouseup, or the click is lost.
let pointerDown = false;
document.addEventListener('pointerdown', () => (pointerDown = true), true);
document.addEventListener('pointerup', () => setTimeout(() => (pointerDown = false), 0), true);

void poll();
setInterval(() => {
  if (!busy && !pointerDown) void poll();
}, POLL_MS);
