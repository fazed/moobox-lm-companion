import { browser } from 'wxt/browser';
import {
  AUTO_LINK_ORIGIN,
  CIVITAI_MATCH_PATTERNS,
  classifyTabSite,
  modelPageUrl,
  resolveOrigin,
  type TabSiteStatus,
} from '@/lib/civitai-origin';
import { h } from '@/lib/dom';
import { lmLinks, organizeHint, settingsHint, type LmInterface } from '@/lib/lm-links';
import { formatAgo, formatBytes, statusLabel } from '@/lib/format';
import { send, type QueueAction, type QueueSnapshot } from '@/lib/messages';
import { backendLinkHandler } from '@/lib/open-link';
import { loadOrigins, type OriginState } from '@/lib/origin-store';
import { classifyError } from '@/lib/error-kind';
import {
  describeFailure,
  errorMessage,
  queueStatsLine,
  settle,
  stateFromPoll,
  statusIndicator,
  workerNotices,
  type ConnectionState,
} from '@/lib/popup-state';
import { getSettings, onSettingsChanged, updateSettings, type Settings } from '@/lib/settings';
import { stillThumbnailUrl, thumbnailKind } from '@/lib/thumbnail';
import type { HistoryItem, QueueItem } from '@/lib/types';
import { logoTile } from '@/lib/logo';
import { extensionVersion } from '@/lib/version';

const POLL_MS = 1500;
/** The background health check itself times out after 4 s. */
const HEALTH_TIMEOUT_MS = 6000;
const SNAPSHOT_TIMEOUT_MS = 15_000;
const ACTION_TIMEOUT_MS = 30_000;

const app = document.getElementById('app')!;

let state: ConnectionState = { phase: 'loading', backendUrl: '' };
let siteStatus: TabSiteStatus = 'unknown';
let busy = false;
let retrying = false;
let actionError = '';
let origins: OriginState = { entries: [], lastOrigin: null };
/** Fixed Civitai origin chosen in the settings, or 'auto'. */
let linkOrigin = AUTO_LINK_ORIGIN;
/** Configured backend address, read from storage (known without the background). */
let backendUrl = '';
/** LoRA Manager UI the links open (classic until the background says otherwise). */
let lmUi: LmInterface = 'classic';
/** A click is in progress; DOM swaps wait until it ends. */
let pointerDown = false;
let renderPending = false;

/** Link to the model on the chosen Civitai site, or the one it was downloaded from. */
function modelLink(modelId: number | null, versionId: number | null): string | null {
  return modelPageUrl(resolveOrigin(origins.entries, modelId, versionId, origins.lastOrigin, linkOrigin), modelId, versionId);
}

/** Neutral placeholder; shown for missing or broken previews. */
function placeholder(): HTMLElement {
  return h('div', { class: 'ph', title: 'No preview' });
}

/** Swap a failed preview for the placeholder instead of leaving an empty box. */
function onBroken(event: Event): void {
  (event.currentTarget as Element | null)?.replaceWith(placeholder());
}

/**
 * Row thumbnail. Video previews (stored that way by older versions too) are
 * turned into a still frame from the Civitai CDN; a video elsewhere shows its
 * first frame via <video>; anything that fails to load becomes the placeholder.
 */
function thumb(raw: string | null | undefined): Node {
  const url = stillThumbnailUrl(raw);
  switch (thumbnailKind(url)) {
    case 'image':
      return h('img', { src: url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: onBroken });
    case 'video': {
      const video = h('video', { src: url, muted: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true', onerror: onBroken });
      video.muted = true;
      return video;
    }
    default:
      return placeholder();
  }
}

function titleOf(item: { model_name: string; version_name: string; model_id: number | null; model_version_id: number | null }): Node {
  const text = item.model_name || `Model ${item.model_id ?? '?'}`;
  // Civitai model page (not the backend), so a plain link is fine.
  const civitaiHref = modelLink(item.model_id, item.model_version_id);
  return h('div', { class: 'title', title: text }, civitaiHref ? h('a', { href: civitaiHref, target: '_blank' }, text) : text);
}

async function act(action: QueueAction, downloadId: string | null, historyId?: number): Promise<void> {
  await run(() => send({ type: 'queue-action', action, downloadId, historyId }, { timeoutMs: ACTION_TIMEOUT_MS }));
}

async function run(fn: () => Promise<unknown>): Promise<void> {
  if (busy) return;
  busy = true;
  actionError = '';
  try {
    await fn();
  } catch (err) {
    actionError = errorMessage(err);
  } finally {
    busy = false;
    renderDynamic();
    void poll();
  }
}

function btn(label: string, title: string, onClick: () => void, cls = 'icon'): HTMLButtonElement {
  // Icon-only buttons (⏸ ✕ 🗑 …) get their title as accessible name; text
  // buttons keep their visible label as name and the title as description.
  const name = cls === 'icon' ? { 'aria-label': title } : {};
  return h('button', { class: cls, title, type: 'button', ...name, onclick: () => onClick() }, label);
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

function openSettings(): void {
  void Promise.resolve()
    .then(() => browser.runtime.openOptionsPage())
    .catch(() => undefined);
}

/** Click / middle click on a LoRA Manager link: open via tabs.create (see open-link.ts). */
const onLmLink = backendLinkHandler((err) => {
  actionError = `Could not open LoRA Manager: ${errorMessage(err)}`;
  renderDynamic();
});

/**
 * Link into LoRA Manager's web UI, styled like the small buttons; `name`
 * starts with the visible text (label in name). The <a href> stays (hover
 * URL, copy link, link semantics), but activation opens the tab through
 * browser.tabs.create: a link navigation from the popup would be
 * `Sec-Fetch-Site: cross-site` in Chrome, which ComfyUI answers with 403.
 */
function lmLink(text: string, href: string, name: string, description: string): HTMLAnchorElement {
  return h('a', { class: 'lm-link', href, rel: 'noreferrer', 'aria-label': name, title: description, onclick: onLmLink, onauxclick: onLmLink }, text);
}

function renderHeader(): HTMLElement {
  const dot = statusIndicator(state);
  const url = state.backendUrl || backendUrl;
  const links = url ? lmLinks(url, lmUi) : null;
  const where = lmUi === 'modern' ? 'opens the modern LoRA Manager UI' : 'opens LoRA Manager';
  return h(
    'header',
    {},
    logoTile(),
    h(
      'h1',
      {},
      'MooBox LM',
      h(
        'div',
        { class: 'addr', title: url },
        h('span', { class: `dot ${dot.cls}`, title: dot.label }),
        url ? `${dot.label} · ${url}` : dot.label,
      ),
    ),
    links ? lmLink('Library', links.library, 'Library: open the LoRA library in LoRA Manager', `LoRA library (${where}).`) : null,
    links
      ? lmLink('LM ⚙', links.settings, 'LM settings: open the LoRA Manager settings', `LoRA Manager settings (${where}): ${settingsHint(lmUi)}`)
      : null,
    links
      ? lmLink('Organize', links.organize, 'Organize: open LoRA Manager to auto organize', `Auto organize (${where}): ${organizeHint(lmUi)}`)
      : null,
    btn('⚙', 'Extension settings', openSettings),
  );
}

function siteNotice(): Node | null {
  if (siteStatus !== 'unsupported') return null;
  return h(
    'div',
    { class: 'banner info', id: 'site-notice' },
    'This page is not supported. Open civitai.com, civitai.red or civitai.green to use the download panel.',
  );
}

function offlineNotice(s: Extract<ConnectionState, { phase: 'failed' }>): Node {
  const url = s.backendUrl || backendUrl;
  const view = describeFailure(s.failure, url, s.healthOk);
  return h(
    'div',
    { class: `banner ${view.tone} offline`, id: 'offline-notice', 'data-kind': s.failure.kind },
    h('strong', {}, view.heading),
    view.summary ? h('div', { class: 'summary' }, view.summary) : null,
    view.detail ? h('div', { class: 'reason' }, view.detail) : null,
    h('div', { class: 'addr' }, `Configured address: ${url || 'unknown'}`),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'primary', id: 'retry', disabled: retrying, onclick: () => void retry() }, retrying ? 'Retrying…' : 'Retry'),
      h('button', { id: 'open-settings', onclick: openSettings }, 'Open settings'),
    ),
    h('div', { class: 'hint' }, view.hint),
  );
}

function queueView(snap: QueueSnapshot): Node[] {
  const out: Node[] = [];
  const s = snap.stats;
  const worker = snap.worker;
  const paused = worker?.paused ?? false;
  out.push(
    h(
      'div',
      { class: 'toolbar' },
      worker
        ? h(
            'button',
            {
              class: paused ? 'primary' : '',
              title: paused
                ? 'Resume queue: LoRA Manager starts waiting downloads again'
                : 'Pause queue: LoRA Manager starts no new downloads (running ones continue)',
              onclick: () => run(() => send({ type: 'set-queue-paused', paused: !paused }, { timeoutMs: ACTION_TIMEOUT_MS })),
            },
            paused ? '▶ Resume queue' : '⏸ Pause queue',
          )
        : null,
      // The modern UI has a full downloads page (queue, history, filters).
      lmUi === 'modern' && (state.backendUrl || backendUrl)
        ? lmLink(
            'Downloads page',
            lmLinks(state.backendUrl || backendUrl, 'modern').downloads,
            'Downloads page: open the download queue in LoRA Manager',
            'Download queue and history in the modern LoRA Manager UI.',
          )
        : null,
      h('span', { class: 'stats' }, queueStatsLine(snap)),
    ),
  );
  const active = snap.queue.filter((q) => q.status !== 'queued');
  const waiting = snap.queue.filter((q) => q.status === 'queued');
  for (const notice of workerNotices(worker, waiting.length)) {
    out.push(h('div', { class: `banner ${notice.tone}`, role: 'status' }, notice.text));
  }
  const t = ACTION_TIMEOUT_MS;

  out.push(
    h('section', {}, h('h2', {}, `Active (${active.length})`), ...(active.length ? active.map(activeRow) : [h('div', { class: 'empty' }, 'No active downloads')])),
    h(
      'section',
      {},
      h(
        'h2',
        {},
        `Waiting (${waiting.length})`,
        h('span', { class: 'spacer' }),
        waiting.length ? btn('Clear waiting', 'Remove all waiting items', () => run(() => send({ type: 'clear-queue', status: 'queued' }, { timeoutMs: t })), '') : null,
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
        s.failed + s.canceled > 0 ? btn('↻ Retry failed', 'Re-queue all failed/canceled items', () => run(() => send({ type: 'retry-all' }, { timeoutMs: t })), '') : null,
        snap.history.length ? btn('Clear done', 'Remove completed items from history', () => run(() => send({ type: 'clear-history', status: 'completed' }, { timeoutMs: t })), '') : null,
        snap.history.length ? btn('Clear all', 'Clear entire history', () => run(() => send({ type: 'clear-history' }, { timeoutMs: t })), '') : null,
      ),
      ...(snap.history.length ? snap.history.map(historyRow) : [h('div', { class: 'empty' }, 'No history yet')]),
    ),
  );
  return out;
}

// --- quick (local) settings: built once, never depend on the backend --------

const QUICK_TOGGLES: Array<{ key: 'showModelPanel' | 'showCardBadges' | 'hideInLibrary' | 'hideCreateButton'; label: string }> = [
  { key: 'showModelPanel', label: 'Download panel on model pages' },
  { key: 'showCardBadges', label: 'Status badges on model cards' },
  { key: 'hideInLibrary', label: 'Hide cards already in the library' },
  { key: 'hideCreateButton', label: 'Hide the Create button' },
];
const quickInputs = new Map<string, HTMLInputElement>();

function buildQuickSettings(): HTMLElement {
  const rows = QUICK_TOGGLES.map(({ key, label }) => {
    const input = h('input', { type: 'checkbox', id: `quick-${key}`, disabled: true });
    input.addEventListener('change', () => {
      void updateSettings({ [key]: input.checked } as Partial<Settings>).catch((err: unknown) => {
        actionError = `Could not save the setting: ${errorMessage(err)}`;
        renderDynamic();
      });
    });
    quickInputs.set(key, input);
    return h('label', { class: 'check' }, input, label);
  });
  // The extension version (from the manifest), small and muted next to "All settings".
  const version = extensionVersion();
  const versionTag = version
    ? h('span', { class: 'version', id: 'ext-version', title: `Extension version ${version}` }, h('span', { class: 'sr-only' }, 'Extension version '), version)
    : null;
  return h(
    'section',
    { class: 'quick', id: 'quick-settings' },
    h(
      'h2',
      {},
      'Civitai page options',
      h('span', { class: 'spacer' }),
      versionTag,
      btn('All settings', 'Open the extension settings', openSettings, 'small'),
    ),
    h('div', { class: 'quick-grid' }, ...rows),
  );
}

function applyQuickSettings(s: Settings): void {
  for (const { key } of QUICK_TOGGLES) {
    const input = quickInputs.get(key);
    if (!input) continue;
    input.checked = s[key];
    input.disabled = false;
  }
}

// --- rendering ----------------------------------------------------------------

const headerSlot = h('div', { id: 'header-slot' });
const noticeSlot = h('div', { class: 'notices' });
const contentSlot = h('main', {});
const quickSettings = buildQuickSettings();
app.replaceChildren(headerSlot, contentSlot, quickSettings);
contentSlot.before(noticeSlot);

let lastHeaderKey = '';
let lastNoticeKey = '';
let lastContentKey = '';

/** Re-render the parts that depend on connection/site state (skipped while a click is in progress). */
function renderDynamic(): void {
  if (pointerDown) {
    renderPending = true;
    return;
  }
  renderPending = false;
  try {
    const headerKey = JSON.stringify([statusIndicator(state), state.backendUrl, backendUrl, lmUi]);
    if (headerKey !== lastHeaderKey) {
      lastHeaderKey = headerKey;
      headerSlot.replaceChildren(renderHeader());
    }

    const noticeKey = JSON.stringify([siteStatus, actionError]);
    if (noticeKey !== lastNoticeKey) {
      lastNoticeKey = noticeKey;
      noticeSlot.replaceChildren(
        ...[siteNotice(), actionError ? h('div', { class: 'banner err' }, actionError) : null].filter((n): n is Node => !!n),
      );
    }

    const contentKey = JSON.stringify([state, retrying, origins, linkOrigin, backendUrl, lmUi]);
    if (contentKey !== lastContentKey) {
      lastContentKey = contentKey;
      if (state.phase === 'loading') {
        const url = state.backendUrl || backendUrl;
        contentSlot.replaceChildren(h('div', { class: 'empty loading', id: 'loading' }, url ? `Connecting to LoRA Manager at ${url}…` : 'Connecting to LoRA Manager…'));
      } else if (state.phase === 'failed') {
        contentSlot.replaceChildren(offlineNotice(state));
      } else {
        contentSlot.replaceChildren(...queueView(state.snapshot));
      }
    }
  } catch (err) {
    // Never leave the popup empty because of a rendering bug.
    contentSlot.replaceChildren(h('div', { class: 'banner err' }, `Could not render the popup: ${errorMessage(err)}`));
  }
}

// --- polling ------------------------------------------------------------------

let currentPoll: Promise<void> | null = null;

function poll(): Promise<void> {
  currentPoll ??= pollOnce().finally(() => {
    currentPoll = null;
  });
  return currentPoll;
}

async function pollOnce(): Promise<void> {
  try {
    const settings = await settle(getSettings());
    if (settings.ok) {
      backendUrl = settings.value.backendUrl;
      linkOrigin = settings.value.linkOrigin;
      applyQuickSettings(settings.value);
      renderDynamic();
    }
    const stored = await settle(loadOrigins());
    if (stored.ok) origins = stored.value;

    const health = await settle(send({ type: 'health' }, { timeoutMs: HEALTH_TIMEOUT_MS }));
    if (health.ok && health.value.ok) {
      // Cached in the background (one small /lm-ui/ probe every few minutes).
      const ui = await settle(send({ type: 'lm-interface' }, { timeoutMs: HEALTH_TIMEOUT_MS }));
      if (ui.ok) lmUi = ui.value.ui;
    }
    let next = stateFromPoll(backendUrl, health);
    if (next.phase === 'loading') {
      // Healthy: keep showing the previous queue while the snapshot loads.
      if (state.phase === 'failed') {
        state = next;
        renderDynamic();
      }
      const snap = await settle(send({ type: 'snapshot' }, { timeoutMs: SNAPSHOT_TIMEOUT_MS }));
      next = stateFromPoll(backendUrl, health, snap);
    }
    state = next;
  } catch (err) {
    state = { phase: 'failed', backendUrl, failure: classifyError(err), healthOk: false };
  }
  renderDynamic();
}

async function retry(): Promise<void> {
  if (retrying) return;
  retrying = true;
  actionError = '';
  renderDynamic();
  try {
    await poll();
  } finally {
    retrying = false;
    renderDynamic();
  }
}

/**
 * Notice for the active tab. Opening the popup from the toolbar grants
 * activeTab, so the URL is visible on any site without the `tabs` permission.
 */
async function detectSite(): Promise<void> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || (tab as { pendingUrl?: string } | undefined)?.pendingUrl;
    const canSee = url
      ? false
      : await browser.permissions.contains({ origins: [...CIVITAI_MATCH_PATTERNS] }).catch(() => false);
    siteStatus = classifyTabSite(url, canSee);
  } catch {
    siteStatus = 'unknown';
  }
  renderDynamic();
}

// Apply changed settings right away (link domain, quick toggles, address).
onSettingsChanged((s) => {
  applyQuickSettings(s);
  const addressChanged = s.backendUrl !== backendUrl;
  backendUrl = s.backendUrl;
  linkOrigin = s.linkOrigin;
  renderDynamic();
  if (addressChanged) void poll();
});

// Do not swap the DOM between mousedown and mouseup, or the click is lost.
document.addEventListener('pointerdown', () => (pointerDown = true), true);
document.addEventListener(
  'pointerup',
  () =>
    setTimeout(() => {
      pointerDown = false;
      if (renderPending) renderDynamic();
    }, 0),
  true,
);

renderDynamic();
void detectSite();
void poll();
setInterval(() => {
  if (!busy && !pointerDown) void poll();
}, POLL_MS);
