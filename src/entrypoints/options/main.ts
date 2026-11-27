import { browser } from 'wxt/browser';
import { hostCheckHint, needsRuntimePermission, normalizeBackendAddress, originPattern, PORT_PRESETS } from '@/lib/address';
import { h } from '@/lib/dom';
import {
  interfaceStatusText,
  lmLinks,
  organizeHint,
  sanitizeInterfacePref,
  settingsHint,
  type LmInterface,
  type LmLinks,
} from '@/lib/lm-links';
import { CIVITAI_MATCH_PATTERNS } from '@/lib/civitai-origin';
import { send } from '@/lib/messages';
import { openBackendLink } from '@/lib/open-link';
import { connectionStatusLine, errorMessage, settle } from '@/lib/popup-state';
import { DEFAULT_SETTINGS, getSettings, updateSettings, type Settings } from '@/lib/settings';
import { logoTile } from '@/lib/logo';
import { extensionVersion } from '@/lib/version';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('backend-form');
const address = $<HTMLInputElement>('address');
const hostHint = $<HTMLParagraphElement>('host-hint');
const statusDot = $<HTMLSpanElement>('status-dot');
const statusText = $<HTMLSpanElement>('status-text');
const permRow = $<HTMLDivElement>('perm-row');
const permText = $<HTMLSpanElement>('perm-text');
const linkOrigin = $<HTMLSelectElement>('linkOrigin');
const interfaceSelect = $<HTMLSelectElement>('lmInterface');
const interfaceStatus = $<HTMLParagraphElement>('lm-interface-status');
const toggles = ['showModelPanel', 'showCardBadges', 'hideInLibrary', 'hideCreateButton'] as const;

/** The background health check itself times out after 4 s. */
const HEALTH_TIMEOUT_MS = 6000;

function setStatus(state: 'ok' | 'warn' | 'err' | 'idle', text: string): void {
  statusDot.className = `dot ${state === 'idle' ? '' : state}`;
  statusText.className = state === 'err' || state === 'warn' ? state : '';
  statusText.textContent = text;
}

/** Hint about LoRA Manager's Host check, only for an address with a hostname (not an IP or localhost). */
function updateHostHint(): void {
  const text = hostCheckHint(address.value);
  hostHint.textContent = text ?? '';
  hostHint.hidden = !text;
}

/** Origins we need but do not have (backend host; civitai for content scripts). */
async function missingOrigins(backendUrl: string): Promise<string[]> {
  const wanted = [originPattern(backendUrl), ...CIVITAI_MATCH_PATTERNS];
  const missing: string[] = [];
  for (const origin of wanted) {
    if (!(await browser.permissions.contains({ origins: [origin] }))) missing.push(origin);
  }
  return missing;
}

async function refreshPermissionRow(backendUrl: string): Promise<void> {
  let missing: string[];
  try {
    missing = await missingOrigins(backendUrl);
  } catch (err) {
    permRow.hidden = false;
    permText.textContent = `Could not check permissions: ${errorMessage(err)}`;
    missing = [];
  }
  permRow.hidden = missing.length === 0;
  permText.textContent = missing.length ? `Missing permission for: ${missing.join(', ')}` : '';
  $<HTMLButtonElement>('perm-grant').onclick = () => {
    // Must be called synchronously from the click (user gesture).
    void browser.permissions
      .request({ origins: missing })
      .catch(() => false)
      .then(() => refreshPermissionRow(backendUrl));
  };
}

let testRun = 0;

/**
 * Health check through the background; never blocks the page (short
 * timeout). "Not connected" only for real connection failures; HTTP errors
 * read "Connected to …, but …".
 */
async function testConnection(): Promise<void> {
  const run = ++testRun;
  const configured = normalizeBackendAddress(address.value);
  const where = configured.ok ? configured.url : address.value;
  setStatus('idle', `Checking ${where}…`);
  const health = await settle(send({ type: 'health' }, { timeoutMs: HEALTH_TIMEOUT_MS }));
  const line = connectionStatusLine(health, where);
  // A newer check (e.g. after saving a new address) owns the status line.
  if (run === testRun) setStatus(line.cls, line.text);
  // An explicit check also re-probes the interface (the backend may have been updated).
  if (run === testRun) await refreshInterface(true);
}

function saveAddress(raw: string): void {
  const norm = normalizeBackendAddress(raw);
  if (!norm.ok) {
    setStatus('err', norm.error);
    return;
  }
  address.value = norm.url;
  updateHostHint();
  // permissions.request needs the user gesture, so call it before any await.
  const granted = needsRuntimePermission(norm.url)
    ? browser.permissions.request({ origins: [originPattern(norm.url)] })
    : Promise.resolve(true);
  void granted
    .catch(() => false)
    .then(async (ok) => {
      if (!ok) {
        setStatus('err', `Permission for ${originPattern(norm.url)} denied; address not saved.`);
        return;
      }
      try {
        await updateSettings({ backendUrl: norm.url });
      } catch (err) {
        setStatus('err', `Could not save the address: ${errorMessage(err)}`);
        return;
      }
      void refreshPermissionRow(norm.url);
      await testConnection();
    });
}

function saveSetting(patch: Partial<Settings>): void {
  void updateSettings(patch).catch((err: unknown) => setStatus('err', `Could not save the setting: ${errorMessage(err)}`));
}

/**
 * Wire every control first, then fill in the stored values. Nothing here
 * waits for the backend: the connection check runs last, in the background.
 */
async function init(): Promise<void> {
  renderLogo();
  renderVersion();
  const presets = $<HTMLDivElement>('presets');
  for (const preset of PORT_PRESETS) {
    presets.append(h('button', { type: 'button', onclick: () => saveAddress(preset.value) }, preset.label));
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveAddress(address.value);
  });
  address.addEventListener('input', updateHostHint);
  $<HTMLButtonElement>('test').addEventListener('click', () => void testConnection());

  // Links open the interface chosen above (see refreshInterface); the
  // classic UI has no deep links for settings or organize, so a hint says
  // where to click.
  renderInterfaceHints();
  const openLm = (which: keyof LmLinks) => async () => {
    const { backendUrl } = await getSettings().catch(() => DEFAULT_SETTINGS);
    await openBackendLink(lmLinks(backendUrl, lmUi)[which]);
  };
  for (const [id, which] of [
    ['open-lm-library', 'library'],
    ['open-lm-downloads', 'downloads'],
    ['open-lm-settings', 'settings'],
    ['open-lm-organize', 'organize'],
  ] as const) {
    $<HTMLButtonElement>(id).addEventListener('click', () => void openLm(which)().catch(() => undefined));
  }

  let settings: Settings;
  try {
    settings = await getSettings();
  } catch (err) {
    settings = DEFAULT_SETTINGS;
    setStatus('err', `Could not read the stored settings: ${errorMessage(err)}`);
  }
  address.value = settings.backendUrl;
  updateHostHint();
  for (const key of toggles) {
    const el = $<HTMLInputElement>(key);
    el.checked = settings[key];
    el.addEventListener('change', () => saveSetting({ [key]: el.checked } as Partial<Settings>));
  }
  linkOrigin.value = settings.linkOrigin;
  linkOrigin.addEventListener('change', () => saveSetting({ linkOrigin: linkOrigin.value }));
  interfaceSelect.value = settings.lmInterface;
  interfaceSelect.addEventListener('change', () => {
    const pref = sanitizeInterfacePref(interfaceSelect.value);
    void updateSettings({ lmInterface: pref })
      .then(() => refreshInterface(false))
      .catch((err: unknown) => setStatus('err', `Could not save the setting: ${errorMessage(err)}`));
  });

  void refreshPermissionRow(settings.backendUrl);
  void testConnection();
}

/** The logo tile in front of the heading (decorative). */
function renderLogo(): void {
  document.querySelector('h1')?.prepend(logoTile());
}

/** Small muted version line under the heading, read from the manifest. */
function renderVersion(): void {
  const el = $<HTMLParagraphElement>('ext-version');
  const version = extensionVersion();
  el.replaceChildren(h('span', { class: 'sr-only' }, 'Extension version '), version);
  el.title = `Extension version ${version}`;
  el.hidden = !version;
}

let lmUi: LmInterface = 'classic';

function renderInterfaceHints(): void {
  $<HTMLParagraphElement>('lm-settings-hint').textContent = `LoRA Manager settings: ${settingsHint(lmUi)}`;
  $<HTMLParagraphElement>('lm-organize-hint').textContent = `Auto organize: ${organizeHint(lmUi)}`;
  // Only the modern UI has a downloads page.
  $<HTMLButtonElement>('open-lm-downloads').hidden = lmUi !== 'modern';
}

/** Ask the background which UI the links use (probes /lm-ui/; `force` skips its cache). */
async function refreshInterface(force: boolean): Promise<void> {
  const res = await settle(send({ type: 'lm-interface', force }, { timeoutMs: HEALTH_TIMEOUT_MS }));
  if (!res.ok) {
    interfaceStatus.textContent = `Could not check the interfaces: ${res.error.message}. Links open the classic pages.`;
    lmUi = 'classic';
  } else {
    lmUi = res.value.ui;
    interfaceStatus.textContent = interfaceStatusText(res.value.pref, res.value.availability, lmUi);
  }
  renderInterfaceHints();
}

void init();
