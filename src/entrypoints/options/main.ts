import { browser } from 'wxt/browser';
import { needsRuntimePermission, normalizeBackendAddress, originPattern, PORT_PRESETS } from '@/lib/address';
import { h } from '@/lib/dom';
import { send } from '@/lib/messages';
import { getSettings, updateSettings, type Settings } from '@/lib/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('backend-form');
const address = $<HTMLInputElement>('address');
const statusDot = $<HTMLSpanElement>('status-dot');
const statusText = $<HTMLSpanElement>('status-text');
const permRow = $<HTMLDivElement>('perm-row');
const permText = $<HTMLSpanElement>('perm-text');
const concurrency = $<HTMLSelectElement>('concurrency');
const linkOrigin = $<HTMLSelectElement>('linkOrigin');
const toggles = ['showModelPanel', 'showCardBadges', 'hideInLibrary', 'hideCreateButton'] as const;

const CIVITAI_ORIGINS = ['https://civitai.com/*', 'https://civitai.red/*', 'https://civitai.green/*'];

function setStatus(state: 'ok' | 'err' | 'idle', text: string): void {
  statusDot.className = `dot ${state === 'idle' ? '' : state}`;
  statusText.className = state === 'err' ? 'err' : '';
  statusText.textContent = text;
}

/** Origins we need but do not have (backend host; civitai for content scripts). */
async function missingOrigins(backendUrl: string): Promise<string[]> {
  const wanted = [originPattern(backendUrl), ...CIVITAI_ORIGINS];
  const missing: string[] = [];
  for (const origin of wanted) {
    if (!(await browser.permissions.contains({ origins: [origin] }))) missing.push(origin);
  }
  return missing;
}

async function refreshPermissionRow(backendUrl: string): Promise<void> {
  const missing = await missingOrigins(backendUrl);
  permRow.hidden = missing.length === 0;
  permText.textContent = missing.length ? `Missing permission for: ${missing.join(', ')}` : '';
  $<HTMLButtonElement>('perm-grant').onclick = () => {
    // Must be called synchronously from the click (user gesture).
    void browser.permissions.request({ origins: missing }).then(() => refreshPermissionRow(backendUrl));
  };
}

async function testConnection(): Promise<void> {
  setStatus('idle', 'Testing…');
  try {
    const res = await send({ type: 'health' });
    if (res.ok) setStatus('ok', `Connected to ${res.backendUrl}`);
    else setStatus('err', res.error ?? 'Unreachable');
  } catch (err) {
    setStatus('err', (err as Error).message);
  }
}

function saveAddress(raw: string): void {
  const norm = normalizeBackendAddress(raw);
  if (!norm.ok) {
    setStatus('err', norm.error);
    return;
  }
  address.value = norm.url;
  // permissions.request needs the user gesture, so call it before any await.
  const granted = needsRuntimePermission(norm.url)
    ? browser.permissions.request({ origins: [originPattern(norm.url)] })
    : Promise.resolve(true);
  void granted.then(async (ok) => {
    if (!ok) {
      setStatus('err', `Permission for ${originPattern(norm.url)} denied; address not saved.`);
      return;
    }
    await updateSettings({ backendUrl: norm.url });
    await refreshPermissionRow(norm.url);
    await testConnection();
  });
}

async function init(): Promise<void> {
  const settings = await getSettings();
  address.value = settings.backendUrl;
  concurrency.value = String(settings.maxConcurrent);
  for (const key of toggles) {
    const el = $<HTMLInputElement>(key);
    el.checked = settings[key];
    el.addEventListener('change', () => void updateSettings({ [key]: el.checked } as Partial<Settings>));
  }
  concurrency.addEventListener('change', () => void updateSettings({ maxConcurrent: Number(concurrency.value) }));
  linkOrigin.value = settings.linkOrigin;
  linkOrigin.addEventListener('change', () => void updateSettings({ linkOrigin: linkOrigin.value }));

  const presets = $<HTMLDivElement>('presets');
  for (const preset of PORT_PRESETS) {
    presets.append(h('button', { type: 'button', onclick: () => saveAddress(preset.value) }, preset.label));
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    saveAddress(address.value);
  });
  $<HTMLButtonElement>('test').addEventListener('click', () => void testConnection());

  await refreshPermissionRow(settings.backendUrl);
  await testConnection();
}

void init();
