/**
 * The extension version shown in the UI (options page heading, popup).
 *
 * The version is read at runtime from the manifest
 * (`browser.runtime.getManifest().version`), which WXT derives from
 * package.json at build time; src/ never hard-codes it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { extensionVersion, formatVersion } from '@/lib/version';
import { listSources, readSource } from './helpers/read-source';

describe('formatVersion', () => {
  it('prefixes the manifest version with "v"', () => {
    expect(formatVersion({ version: '0.2.0' })).toBe('v0.2.0');
    expect(formatVersion({ version: '1.10.3' })).toBe('v1.10.3');
  });

  it('prefers a version_name when the manifest has one', () => {
    expect(formatVersion({ version: '0.2.0', version_name: '0.2.0-beta.1' })).toBe('v0.2.0-beta.1');
  });

  it('trims whitespace and does not double the "v" prefix', () => {
    expect(formatVersion({ version: ' 0.2.0 ' })).toBe('v0.2.0');
    expect(formatVersion({ version: '0.2.0', version_name: 'v0.2.0' })).toBe('v0.2.0');
  });

  it('returns an empty string without a usable version', () => {
    expect(formatVersion(undefined)).toBe('');
    expect(formatVersion(null)).toBe('');
    expect(formatVersion({})).toBe('');
    expect(formatVersion({ version: '' })).toBe('');
    expect(formatVersion({ version: '   ', version_name: '' })).toBe('');
  });
});

describe('extensionVersion', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('reads the version from browser.runtime.getManifest()', () => {
    const spy = vi
      .spyOn(fakeBrowser.runtime, 'getManifest')
      .mockReturnValue({ manifest_version: 3, name: 'x', version: '0.2.0' } as ReturnType<typeof fakeBrowser.runtime.getManifest>);
    expect(extensionVersion()).toBe('v0.2.0');
    expect(spy).toHaveBeenCalled();
  });

  it('returns an empty string when the manifest cannot be read', () => {
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockImplementation(() => {
      throw new Error('not available');
    });
    expect(extensionVersion()).toBe('');
  });
});

describe('version in the UI (static)', () => {
  it('the options page has a version element next to the heading', async () => {
    const html = await readSource('src/entrypoints/options/index.html');
    expect(html).toMatch(/<h1>[^<]*settings<\/h1>\s*<p[^>]*id="ext-version"/);
  });

  it('the options page fills the version from the manifest helper', async () => {
    const main = await readSource('src/entrypoints/options/main.ts');
    expect(main).toMatch(/import \{[^}]*\bextensionVersion\b[^}]*\} from '@\/lib\/version'/);
    expect(main).toMatch(/ext-version/);
  });

  it('the popup shows the version from the manifest helper', async () => {
    const main = await readSource('src/entrypoints/popup/main.ts');
    expect(main).toMatch(/import \{[^}]*\bextensionVersion\b[^}]*\} from '@\/lib\/version'/);
    expect(main).toMatch(/extensionVersion\(\)/);
    expect(main).toMatch(/class: 'version'/);
  });

  it('the version helper reads browser.runtime.getManifest()', async () => {
    const lib = await readSource('src/lib/version.ts');
    expect(lib).toMatch(/browser\.runtime\.getManifest\(\)/);
  });

  it('src/ contains no hard-coded version literal', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { version: string };
    const escaped = pkg.version.replace(/\./g, '\\.');
    // The package version as a standalone token (not part of e.g. an IP address).
    const exact = new RegExp(`(?<![\\d.])v?${escaped}(?![\\d.])`);
    // Any quoted semver-like literal such as '1.2.3' or "v1.2.3".
    const quoted = /['"`]v?\d+\.\d+\.\d+(?:-[\w.]+)?['"`]/;
    const files = (await listSources()).filter((f) => /\.(ts|html|css)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = await readSource(`src/${file}`);
      expect(exact.test(text), `${file} contains the version ${pkg.version}`).toBe(false);
      expect(quoted.test(text), `${file} contains a quoted version literal`).toBe(false);
    }
  });
});
