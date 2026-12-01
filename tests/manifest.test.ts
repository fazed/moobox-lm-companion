/**
 * Manifest requirements for Mozilla signing (AMO, unlisted / self-distributed).
 *
 * The manifest fields live in config/manifest.ts so they can be tested without
 * a build; wxt.config.ts only passes them to WXT. WXT adds `version` from
 * package.json at build time (both browsers), so the config must not set it.
 */
import { describe, expect, it } from 'vitest';
import { FIREFOX_MIN_VERSION, GECKO_ID, extensionManifest } from '../config/manifest';
import { readSource } from './helpers/read-source';

type Gecko = {
  id?: string;
  strict_min_version?: string;
  update_url?: string;
  data_collection_permissions?: { required?: string[]; optional?: string[] };
};
type Manifest = Record<string, unknown> & { browser_specific_settings?: { gecko?: Gecko } };

const firefox = extensionManifest('firefox') as Manifest;
const chrome = extensionManifest('chrome') as Manifest;

describe('Firefox manifest (AMO signing)', () => {
  it('keeps the add-on id stable (changing it orphans installs and stored settings)', () => {
    // The one place outside config/manifest.ts that names the id literally:
    // changing the id is a deliberate two-line edit (config + this line).
    expect(GECKO_ID).toBe('moobox-lm@local');
    expect(firefox.browser_specific_settings?.gecko?.id).toBe(GECKO_ID);
  });

  it('names the current id in the docs/DEVELOPMENT.md fact about the add-on id', async () => {
    const dev = (await readSource('docs/DEVELOPMENT.md')).replace(/\s+/g, ' ');
    expect(dev).toContain(`(currently \`${GECKO_ID}\``);
  });

  it('keeps the old 0.3.x id only in history and in the docs/DEVELOPMENT.md migration section', async () => {
    // Built from parts so this test file does not contain the literal itself.
    const OLD_ID = ['lm-civitai', 'private@local'].join('-');
    expect(GECKO_ID).not.toBe(OLD_ID);
    const { readdirSync } = (await import(/* @vite-ignore */ 'node:fs'.toString())) as {
      readdirSync(p: URL, o: { recursive: true }): string[];
    };
    const root = new URL('../', import.meta.url);
    const files = ['wxt.config.ts', 'package.json', 'README.md'];
    for (const dir of ['config', 'scripts', 'src', 'store', 'tests', '.github', 'public', 'docs']) {
      for (const f of readdirSync(new URL(`${dir}/`, root), { recursive: true })) {
        const path = `${dir}/${f.replace(/\\/g, '/')}`;
        // docs/DEVELOPMENT.md is checked section by section below.
        if (path === 'docs/DEVELOPMENT.md') continue;
        if (/\.(ts|js|json|ya?ml|txt|md|html|css)$/.test(path)) files.push(path);
      }
    }
    for (const file of files) expect(await readSource(file), file).not.toContain(OLD_ID);

    // docs/DEVELOPMENT.md: only inside the migration subsection.
    const sections = (await readSource('docs/DEVELOPMENT.md')).split(/\n(?=#{2,3} )/);
    const withOld = sections.filter((s) => s.includes(OLD_ID)).map((s) => s.split('\n')[0]);
    expect(withOld).toEqual([`### Migrating from \`${OLD_ID}\` (0.3.x) to \`${GECKO_ID}\` (0.4.0)`]);
  });

  it('uses a valid email-style add-on id (MDN: 80 characters or less)', () => {
    expect(GECKO_ID).toMatch(/^[a-zA-Z0-9-._]*@[a-zA-Z0-9-._]+$/);
    expect(GECKO_ID.length).toBeLessThanOrEqual(80);
  });

  it('declares data_collection_permissions: no data collected', () => {
    expect(firefox.browser_specific_settings?.gecko?.data_collection_permissions).toEqual({ required: ['none'] });
  });

  it('requires Firefox 140+, the first version with built-in data consent', () => {
    expect(FIREFOX_MIN_VERSION).toBe('140.0');
    expect(firefox.browser_specific_settings?.gecko?.strict_min_version).toBe(FIREFOX_MIN_VERSION);
  });

  it('has no update_url (the repository is private; upgrades are manual)', () => {
    expect(firefox.browser_specific_settings?.gecko).not.toHaveProperty('update_url');
  });

  it('does not override the version: WXT copies it from package.json', () => {
    expect(firefox).not.toHaveProperty('version');
    expect(firefox).not.toHaveProperty('version_name');
  });
});

describe('Chrome manifest', () => {
  it('has no browser_specific_settings', () => {
    expect(chrome).not.toHaveProperty('browser_specific_settings');
  });

  it('does not override the version', () => {
    expect(chrome).not.toHaveProperty('version');
    expect(chrome).not.toHaveProperty('version_name');
  });

  it('differs from the Firefox manifest only by browser_specific_settings', () => {
    const { browser_specific_settings: _ignored, ...rest } = firefox;
    expect(rest).toEqual(chrome);
  });
});

describe('Both manifests', () => {
  it('keep the permissions unchanged', () => {
    for (const m of [firefox, chrome]) {
      expect(m.permissions).toEqual(['storage', 'alarms', 'activeTab']);
      expect(m.host_permissions).toEqual(['http://127.0.0.1/*', 'http://localhost/*']);
      expect(m.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
    }
  });
});

describe('Extension page CSP', () => {
  it('does not upgrade http:// requests (Firefox MV3 default does; LAN backends are http only)', () => {
    for (const m of [firefox, chrome]) {
      const csp = (m.content_security_policy as { extension_pages?: string }).extension_pages;
      expect(csp).toBe("script-src 'self'; object-src 'self';");
      expect(csp).not.toContain('upgrade-insecure-requests');
    }
  });
});

describe('wxt.config.ts (static)', () => {
  it('builds the manifest with extensionManifest from config/manifest', async () => {
    const config = await readSource('wxt.config.ts');
    expect(config).toMatch(/import \{[^}]*\bextensionManifest\b[^}]*\} from '\.\/config\/manifest'/);
    expect(config).toMatch(/manifest: \(\{ browser \}\) => extensionManifest\(browser\)/);
  });

  it('does not hard-code an add-on id or version', async () => {
    const config = await readSource('wxt.config.ts');
    expect(config).not.toMatch(/gecko|strict_min_version|\bversion\s*:/);
  });
});
