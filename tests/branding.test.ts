/**
 * Branding: the product name "MooBox LM", the logo mark and tile, the
 * extension icons (committed PNGs made by `bun run icons`) and the zip names.
 */
import { describe, expect, it } from 'vitest';
import { ICON_SIZES, PRODUCT_NAME, ZIP_ARTIFACT_TEMPLATE, ZIP_PREFIX, ZIP_SOURCES_TEMPLATE, extensionManifest } from '../config/manifest';
import { LOGO_ACCENT, LOGO_ON_ACCENT, LOGO_TILE_RADIUS, MARK_PATH, markSvg, tileSvg } from '@/lib/logo';
import { coverage, crc32, encodePng, parsePath } from '../scripts/raster';
import { expectedZipNames } from '../scripts/release-checks';
import { ROOT, listSources, readSource } from './helpers/read-source';

type Fs = { readFileSync(p: URL): Uint8Array; existsSync(p: URL): boolean };
async function fs(): Promise<Fs> {
  const name = 'node:fs';
  return (await import(/* @vite-ignore */ name)) as Fs;
}

/** Width, height, bit depth and colour type from a PNG's IHDR chunk. */
function pngHeader(bytes: Uint8Array) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => bytes[i] === b)) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = String.fromCharCode(...bytes.subarray(12, 16));
  return { type, width: v.getUint32(16), height: v.getUint32(20), depth: bytes[24], colour: bytes[25] };
}

type Manifest = {
  name?: string;
  action?: { default_title?: string; default_icon?: Record<string, string> };
  icons?: Record<string, string>;
};

describe('product name', () => {
  it('is MooBox LM in both manifests', () => {
    expect(PRODUCT_NAME).toBe('MooBox LM');
    for (const browser of ['chrome', 'firefox']) {
      const m = extensionManifest(browser) as Manifest;
      expect(m.name).toBe('MooBox LM');
      expect(m.action?.default_title).toMatch(/^MooBox LM\b/);
    }
  });

  it('names the toolbar button (WXT takes action.default_title from the popup <title>)', async () => {
    const html = await readSource('src/entrypoints/popup/index.html');
    expect(html).toMatch(/<title>MooBox LM: LoRA Manager downloads<\/title>/);
  });

  it('names the settings page', async () => {
    const html = await readSource('src/entrypoints/options/index.html');
    expect(html).toMatch(/<title>MooBox LM settings<\/title>/);
    expect(html).toMatch(/<h1>MooBox LM settings<\/h1>/);
  });

  it('the old name is gone from src/, config and the README title', async () => {
    for (const file of (await listSources()).filter((f) => /\.(ts|html|css)$/.test(f))) {
      expect(await readSource(`src/${file}`), file).not.toMatch(/LM Civitai/);
    }
    expect(await readSource('config/manifest.ts')).not.toMatch(/LM Civitai/);
    const readme = await readSource('README.md');
    expect(readme.split('\n')[0]).toBe('# MooBox LM');
    expect(readme).not.toMatch(/LM Civitai \(private\)/);
  });
});

describe('logo', () => {
  it('uses the default LoRA Manager theme accent (--lm-color-accent / --lm-color-on-accent)', () => {
    expect(LOGO_ACCENT).toBe('#4f46e5');
    expect(LOGO_ON_ACCENT).toBe('#ffffff');
    expect(LOGO_TILE_RADIUS).toBe(6);
  });

  it('the mark path uses only absolute M/L/H/V/C/Q/Z commands on a 32 grid', () => {
    expect(MARK_PATH).toMatch(/^M[\d. MLHVCQZ]+Z$/);
    for (const poly of parsePath(MARK_PATH)) {
      for (const [x, y] of poly) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(32);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(32);
      }
    }
  });

  it('assets/logo-mark.svg is the currentColor mark without a size', async () => {
    const svg = await readSource('assets/logo-mark.svg');
    expect(svg.trim()).toBe(markSvg().trim());
    expect(svg).toMatch(/viewBox="0 0 32 32"/);
    expect(svg).toMatch(/fill="currentColor"/);
    expect(svg).not.toMatch(/\b(width|height)=/);
    expect(svg).toContain(`d="${MARK_PATH}"`);
  });

  it('assets/logo-tile.svg is the white mark on the accent tile', async () => {
    const svg = await readSource('assets/logo-tile.svg');
    expect(svg.trim()).toBe(tileSvg().trim());
    expect(svg).toMatch(/<rect width="32" height="32" rx="6" fill="#4f46e5"\/>/);
    expect(svg).toContain(`d="${MARK_PATH}"`);
    expect(svg).toMatch(/fill="#ffffff"/);
  });

  it('the popup header and the settings heading show the logo tile', async () => {
    const popup = await readSource('src/entrypoints/popup/main.ts');
    expect(popup).toMatch(/import \{[^}]*\blogoTile\b[^}]*\} from '@\/lib\/logo'/);
    expect(popup).toMatch(/logoTile\(\)/);
    const options = await readSource('src/entrypoints/options/main.ts');
    expect(options).toMatch(/import \{[^}]*\blogoTile\b[^}]*\} from '@\/lib\/logo'/);
    expect(options).toMatch(/logoTile\(\)/);
  });

  it('the inline logo is decorative (aria-hidden)', async () => {
    expect(await readSource('src/lib/logo.ts')).toMatch(/'aria-hidden', 'true'/);
  });
});

describe('extension icons', () => {
  it('are declared for 16, 32, 48, 96 and 128 px (icons and action.default_icon)', () => {
    expect(ICON_SIZES).toEqual([16, 32, 48, 96, 128]);
    const expected = Object.fromEntries(ICON_SIZES.map((s) => [String(s), `icon/${s}.png`]));
    for (const browser of ['chrome', 'firefox']) {
      const m = extensionManifest(browser) as Manifest;
      expect(m.icons).toEqual(expected);
      expect(m.action?.default_icon).toEqual(expected);
    }
  });

  it('exist in public/icon as RGBA PNGs of the declared size', async () => {
    const { existsSync, readFileSync } = await fs();
    for (const size of ICON_SIZES) {
      const url = new URL(`public/icon/${size}.png`, ROOT);
      expect(existsSync(url), `public/icon/${size}.png`).toBe(true);
      expect(pngHeader(readFileSync(url))).toEqual({ type: 'IHDR', width: size, height: size, depth: 8, colour: 6 });
    }
  });

  it('bun run icons regenerates them', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.icons).toBe('bun scripts/make-icons.ts');
  });
});

describe('rasterizer', () => {
  it('computes the PNG CRC-32', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
  });

  it('writes a PNG header with the requested size', () => {
    const png = encodePng(3, 2, new Uint8Array(3 * 2 * 4), (b) => b);
    expect(pngHeader(png)).toEqual({ type: 'IHDR', width: 3, height: 2, depth: 8, colour: 6 });
  });

  it('covers a filled square fully and half-covers a pixel on an edge', () => {
    const full = coverage(parsePath('M0 0H4V4H0Z'), 4, 1);
    expect([...full].every((c) => Math.abs(c - 1) < 1e-6)).toBe(true);
    const half = coverage(parsePath('M0 0H1.5V1H0Z'), 2, 1);
    expect(half[0]).toBeCloseTo(1);
    expect(half[1]).toBeCloseTo(0.5);
  });

  it('cuts holes with the even-odd rule', () => {
    const ring = coverage(parsePath('M0 0H3V3H0ZM1 1H2V2H1Z'), 3, 1);
    expect(ring[4]).toBeCloseTo(0);
    expect(ring[0]).toBeCloseTo(1);
  });
});

describe('zip names', () => {
  it('carry the brand: moobox-lm-<version>-<browser>.zip and -sources.zip', () => {
    expect(ZIP_PREFIX).toBe('moobox-lm');
    expect(ZIP_ARTIFACT_TEMPLATE).toBe('moobox-lm-{{packageVersion}}-{{browser}}.zip');
    expect(ZIP_SOURCES_TEMPLATE).toBe('moobox-lm-{{packageVersion}}-sources.zip');
    expect(expectedZipNames(ZIP_PREFIX, '1.2.3')).toEqual([
      'moobox-lm-1.2.3-chrome.zip',
      'moobox-lm-1.2.3-firefox.zip',
      'moobox-lm-1.2.3-sources.zip',
    ]);
  });

  it('wxt.config.ts passes the templates to WXT', async () => {
    const config = await readSource('wxt.config.ts');
    expect(config).toMatch(/artifactTemplate: ZIP_ARTIFACT_TEMPLATE/);
    expect(config).toMatch(/sourcesTemplate: ZIP_SOURCES_TEMPLATE/);
  });
});
