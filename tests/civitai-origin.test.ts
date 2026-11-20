import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  AUTO_LINK_ORIGIN,
  civitaiOriginOf,
  DEFAULT_CIVITAI_ORIGIN,
  keysFor,
  modelPageUrl,
  rememberOrigin,
  resolveOrigin,
  sanitizeEntries,
  sanitizeLinkOrigin,
  type OriginEntries,
} from '@/lib/civitai-origin';
import { loadOrigins, recordDownloadOrigin, recordLastOrigin } from '@/lib/origin-store';
import { DEFAULT_SETTINGS, getSettings, normalizeSettings, updateSettings } from '@/lib/settings';

describe('link domain override', () => {
  const entries: OriginEntries = [
    ['m:1', 'https://civitai.green'],
    ['v:10', 'https://civitai.com'],
  ];

  it('a fixed domain wins over remembered and last origins', () => {
    expect(resolveOrigin(entries, 1, 10, 'https://civitai.green', 'https://civitai.red')).toBe('https://civitai.red');
    expect(resolveOrigin([], null, null, null, 'https://civitai.red')).toBe('https://civitai.red');
  });

  it('automatic falls back to remembered, last, then default origin', () => {
    expect(resolveOrigin(entries, 1, 10, 'https://civitai.red', AUTO_LINK_ORIGIN)).toBe('https://civitai.com');
    expect(resolveOrigin(entries, 1, 99, 'https://civitai.red', AUTO_LINK_ORIGIN)).toBe('https://civitai.green');
    expect(resolveOrigin(entries, 2, null, 'https://civitai.red', AUTO_LINK_ORIGIN)).toBe('https://civitai.red');
    expect(resolveOrigin([], 2, null, null, AUTO_LINK_ORIGIN)).toBe(DEFAULT_CIVITAI_ORIGIN);
    expect(resolveOrigin(entries, 1, 10, null, null)).toBe('https://civitai.com');
  });

  it('an invalid override is ignored (automatic)', () => {
    expect(resolveOrigin(entries, 1, 10, null, 'https://evil.example')).toBe('https://civitai.com');
  });

  it('sanitizeLinkOrigin keeps only known origins', () => {
    expect(sanitizeLinkOrigin('https://civitai.red')).toBe('https://civitai.red');
    for (const bad of ['auto', 'civitai.red', 'https://evil.example', 'https://civitai.red/', 42, null, undefined, {}]) {
      expect(sanitizeLinkOrigin(bad)).toBe(AUTO_LINK_ORIGIN);
    }
  });
});

describe('link domain setting', () => {
  beforeEach(() => fakeBrowser.reset());

  it('defaults to automatic', async () => {
    expect(DEFAULT_SETTINGS.linkOrigin).toBe(AUTO_LINK_ORIGIN);
    expect((await getSettings()).linkOrigin).toBe(AUTO_LINK_ORIGIN);
  });

  it('round-trips a fixed domain', async () => {
    await updateSettings({ linkOrigin: 'https://civitai.red' });
    expect((await getSettings()).linkOrigin).toBe('https://civitai.red');
  });

  it('an invalid stored value reads as automatic', async () => {
    await fakeBrowser.storage.local.set({ settings: { linkOrigin: 'https://evil.example' } });
    expect((await getSettings()).linkOrigin).toBe(AUTO_LINK_ORIGIN);
    expect(normalizeSettings({ linkOrigin: 7 }).linkOrigin).toBe(AUTO_LINK_ORIGIN);
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('civitaiOriginOf', () => {
  it('accepts only the known Civitai origins', () => {
    expect(civitaiOriginOf('https://civitai.com/models/1')).toBe('https://civitai.com');
    expect(civitaiOriginOf('https://civitai.red/models/1?x=1')).toBe('https://civitai.red');
    expect(civitaiOriginOf('https://civitai.green/')).toBe('https://civitai.green');
  });

  it('rejects other hosts, schemes, ports and garbage', () => {
    for (const url of [
      'http://civitai.red/models/1',
      'https://evil.civitai.red/models/1',
      'https://civitai.red.evil.com/',
      'https://civitai.red:8443/',
      'https://notcivitai.com/',
      'javascript:alert(1)',
      'chrome-extension://abc/popup.html',
      'not a url',
      '',
      undefined,
    ]) {
      expect(civitaiOriginOf(url)).toBeNull();
    }
  });
});

describe('rememberOrigin', () => {
  it('moves re-remembered keys to the end with the new origin', () => {
    let e: OriginEntries = [];
    e = rememberOrigin(e, ['m:1'], 'https://civitai.com');
    e = rememberOrigin(e, ['m:2'], 'https://civitai.com');
    e = rememberOrigin(e, ['m:1'], 'https://civitai.red');
    expect(e).toEqual([
      ['m:2', 'https://civitai.com'],
      ['m:1', 'https://civitai.red'],
    ]);
  });

  it('evicts the oldest entries beyond the cap', () => {
    let e: OriginEntries = [];
    for (let i = 1; i <= 5; i++) e = rememberOrigin(e, [`m:${i}`], 'https://civitai.red', 3);
    expect(e.map(([k]) => k)).toEqual(['m:3', 'm:4', 'm:5']);
  });

  it('ignores unknown origins', () => {
    const e: OriginEntries = [['m:1', 'https://civitai.com']];
    expect(rememberOrigin(e, ['m:1'], 'https://evil.example')).toBe(e);
  });

  it('builds model and version keys', () => {
    expect(keysFor(1, null)).toEqual(['m:1']);
    expect(keysFor(1, 2)).toEqual(['m:1', 'v:2']);
  });
});

describe('resolveOrigin / modelPageUrl', () => {
  const e: OriginEntries = [
    ['m:1', 'https://civitai.green'],
    ['v:10', 'https://civitai.red'],
  ];

  it('prefers version, then model, then last origin, then civitai.com', () => {
    expect(resolveOrigin(e, 1, 10, 'https://civitai.com')).toBe('https://civitai.red');
    expect(resolveOrigin(e, 1, 11, 'https://civitai.com')).toBe('https://civitai.green');
    expect(resolveOrigin(e, 2, null, 'https://civitai.red')).toBe('https://civitai.red');
    expect(resolveOrigin(e, 2, null, null)).toBe(DEFAULT_CIVITAI_ORIGIN);
    expect(resolveOrigin(e, 2, null, 'https://evil.example')).toBe(DEFAULT_CIVITAI_ORIGIN);
  });

  it('builds model page links', () => {
    expect(modelPageUrl('https://civitai.red', 5, 6)).toBe('https://civitai.red/models/5?modelVersionId=6');
    expect(modelPageUrl('https://civitai.red', 5, null)).toBe('https://civitai.red/models/5');
    expect(modelPageUrl('https://evil.example', 5, null)).toBe('https://civitai.com/models/5');
    expect(modelPageUrl('https://civitai.red', null, 6)).toBeNull();
  });

  it('sanitizes stored entries', () => {
    expect(sanitizeEntries(null)).toEqual([]);
    expect(sanitizeEntries([['m:1', 'https://civitai.red'], ['m:2', 'https://evil.example'], 'x', ['m:3']])).toEqual([
      ['m:1', 'https://civitai.red'],
    ]);
  });
});

describe('origin store', () => {
  beforeEach(() => fakeBrowser.reset());

  it('records the sender origin of an enqueue and the last origin', async () => {
    await recordDownloadOrigin('https://civitai.red/models/5?modelVersionId=6', 5, 6);
    const s = await loadOrigins();
    expect(s.lastOrigin).toBe('https://civitai.red');
    expect(resolveOrigin(s.entries, 5, 6, s.lastOrigin)).toBe('https://civitai.red');
  });

  it('ignores senders that are not Civitai', async () => {
    await recordDownloadOrigin('https://evil.example/models/5', 5, null);
    await recordLastOrigin('chrome-extension://abc/popup.html');
    expect(await loadOrigins()).toEqual({ entries: [], lastOrigin: null });
  });

  it('records the last used origin', async () => {
    await recordLastOrigin('https://civitai.green/models');
    expect((await loadOrigins()).lastOrigin).toBe('https://civitai.green');
  });
});
