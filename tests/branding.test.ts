/**
 * Branding: the product name "MooBox LM", the logo mark and tile, the
 * extension icons (committed PNGs made by `bun run icons`) and the zip names.
 */
import { describe, expect, it } from 'vitest';
import { ICON_SIZES, PRODUCT_NAME, ZIP_ARTIFACT_TEMPLATE, ZIP_PREFIX, ZIP_SOURCES_TEMPLATE, extensionManifest } from '../config/manifest';
import {
  LOGO_ACCENT,
  LOGO_MARK_RATIO,
  LOGO_ON_ACCENT,
  LOGO_TILE_RADIUS,
  MARK_GLYPH_BOX,
  MARK_PATH,
  markPlacement,
  markSvg,
  tileSvg,
} from '@/lib/logo';
import { renderIcon } from '../scripts/icon-render';
import { coverage, crc32, encodePng, parsePath } from '../scripts/raster';
import { expectedZipNames } from '../scripts/release-checks';
import { ROOT, listSources, readSource } from './helpers/read-source';

type Fs = { readFileSync(p: URL): Uint8Array; existsSync(p: URL): boolean };
async function fs(): Promise<Fs> {
  const name = 'node:fs';
  return (await import(/* @vite-ignore */ name)) as Fs;
}
type Zlib = { inflateSync(b: Uint8Array): Uint8Array };
async function zlib(): Promise<Zlib> {
  const name = 'node:zlib';
  return (await import(/* @vite-ignore */ name)) as Zlib;
}

/** RGBA pixels of an 8-bit RGBA, non-interlaced PNG whose rows all use filter 0 (what scripts/raster.ts writes). */
async function pngPixels(bytes: Uint8Array): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = v.getUint32(16);
  const height = v.getUint32(20);
  const idat: Uint8Array[] = [];
  for (let o = 8; o < bytes.length; ) {
    const len = v.getUint32(o);
    if (String.fromCharCode(...bytes.subarray(o + 4, o + 8)) === 'IDAT') idat.push(bytes.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of idat) {
    joined.set(c, p);
    p += c.length;
  }
  const raw = (await zlib()).inflateSync(joined);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    if (raw[row] !== 0) throw new Error(`row ${y}: PNG filter ${raw[row]} not supported`);
    rgba.set(raw.subarray(row + 1, row + 1 + width * 4), y * width * 4);
  }
  return { width, height, rgba };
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

/**
 * The chosen design (v0.3.1, "box cow"): a square cow head (the head is the
 * box) with side ears, short horns, two eyes and a muzzle panel with two
 * nostrils. Drawn on a 12x12 pixel grid (one unit = one pixel of the 16 px
 * icon) and mapped to the 32 grid as u = 2 + p * 7/3, so the glyph spans 2..30.
 */
const BOX_COW_PATH =
  'M16 7.6H20.667C22.067 5.5 24.4 3.4 28.133 2.467C28.133 5.733 27.2 8.3 25.333 9.933V11.8C27.667 10.867 30 11.8 30 14.133C30 16.467 27.667 17.4 25.333 16.7V26.5Q25.333 30 21.833 30H10.167Q6.667 30 6.667 26.5V16.7C4.333 17.4 2 16.467 2 14.133C2 11.8 4.333 10.867 6.667 11.8V9.933C4.8 8.3 3.867 5.733 3.867 2.467C7.6 3.4 9.933 5.5 11.333 7.6ZM11.8 19.733H20.2Q23 19.733 23 22.533V24.867Q23 27.667 20.2 27.667H11.8Q9 27.667 9 24.867V22.533Q9 19.733 11.8 19.733ZM12.5 21.95C13.272 21.95 13.9 22.734 13.9 23.7C13.9 24.666 13.272 25.45 12.5 25.45C11.728 25.45 11.1 24.666 11.1 23.7C11.1 22.734 11.728 21.95 12.5 21.95ZM19.5 21.95C20.272 21.95 20.9 22.734 20.9 23.7C20.9 24.666 20.272 25.45 19.5 25.45C18.728 25.45 18.1 24.666 18.1 23.7C18.1 22.734 18.728 21.95 19.5 21.95ZM12.5 12.267C13.272 12.267 13.9 12.894 13.9 13.667C13.9 14.439 13.272 15.067 12.5 15.067C11.728 15.067 11.1 14.439 11.1 13.667C11.1 12.894 11.728 12.267 12.5 12.267ZM19.5 12.267C20.272 12.267 20.9 12.894 20.9 13.667C20.9 14.439 20.272 15.067 19.5 15.067C18.728 15.067 18.1 14.439 18.1 13.667C18.1 12.894 18.728 12.267 19.5 12.267Z';

/** Glyph coverage (0..1) of an icon pixel, from the red channel: accent 0x4f, on-accent 0xff. */
function glyphCoverage(rgba: Uint8Array, width: number) {
  return (x: number, y: number) => (rgba[(y * width + x) * 4]! - 0x4f) / (0xff - 0x4f);
}

describe('logo', () => {
  it('uses the default LoRA Manager theme accent (--lm-color-accent / --lm-color-on-accent)', () => {
    expect(LOGO_ACCENT).toBe('#4f46e5');
    expect(LOGO_ON_ACCENT).toBe('#ffffff');
    expect(LOGO_TILE_RADIUS).toBe(6);
  });

  it('the mark is the box cow (design E)', () => {
    expect(MARK_PATH).toBe(BOX_COW_PATH);
    // head, muzzle panel, two nostrils, two eyes
    expect(MARK_PATH.match(/M/g)).toHaveLength(6);
  });

  it('the mark path uses only absolute M/L/H/V/C/Q/Z commands and spans the glyph box 2..30', () => {
    expect(MARK_PATH).toMatch(/^M[\d. MLHVCQZ]+Z$/);
    expect(MARK_GLYPH_BOX).toEqual({ min: 2, size: 28 });
    const pts = parsePath(MARK_PATH).flat();
    const xs = pts.map(([x]) => x);
    const ys = pts.map(([, y]) => y);
    expect(Math.min(...xs)).toBeCloseTo(2, 2);
    expect(Math.max(...xs)).toBeCloseTo(30, 2);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(2);
    expect(Math.min(...ys)).toBeLessThan(2.5);
    expect(Math.max(...ys)).toBeCloseTo(30, 2);
  });

  it('the mark is left-right symmetric', () => {
    const size = 64;
    const cov = coverage(parsePath(MARK_PATH), size, 2);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size / 2; x++) {
        expect(Math.abs(cov[y * size + x]! - cov[y * size + size - 1 - x]!), `${x},${y}`).toBeLessThan(0.02);
      }
    }
  });

  it('the glyph takes 75% of the tile (12 of 16 px, 24 of 32)', () => {
    expect(LOGO_MARK_RATIO).toBe(0.75);
    for (const size of [16, 32, 48, 96, 128]) {
      const { scale, offset } = markPlacement(size);
      expect(offset + 2 * scale, `left edge at ${size}`).toBeCloseTo(size / 8, 9);
      expect(offset + 30 * scale, `right edge at ${size}`).toBeCloseTo((size * 7) / 8, 9);
    }
    // one 12-grid unit (7/3 mark units) is a whole pixel at 16 px and two at 32 px
    expect(markPlacement(16).scale * (7 / 3)).toBeCloseTo(1, 9);
    expect(markPlacement(32).scale * (7 / 3)).toBeCloseTo(2, 9);
    expect(markPlacement(32).scale).toBeCloseTo(6 / 7, 9);
    expect(markPlacement(32).offset).toBeCloseTo(16 / 7, 9);
  });

  it('assets/logo-mark.svg is the currentColor even-odd mark without a size', async () => {
    const svg = await readSource('assets/logo-mark.svg');
    expect(svg.trim()).toBe(markSvg().trim());
    expect(svg.trim()).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="currentColor" fill-rule="evenodd"><path d="${BOX_COW_PATH}"/></svg>`,
    );
    expect(svg).not.toMatch(/\b(width|height)=/);
  });

  it('assets/logo-tile.svg is the white mark at 75% on the accent tile', async () => {
    const svg = await readSource('assets/logo-tile.svg');
    expect(svg.trim()).toBe(tileSvg().trim());
    expect(svg.trim()).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#4f46e5"/>' +
        `<path transform="translate(2.2857 2.2857) scale(0.8571)" fill="#ffffff" fill-rule="evenodd" d="${BOX_COW_PATH}"/></svg>`,
    );
  });

  it('the popup header and the settings heading show the logo tile', async () => {
    const popup = await readSource('src/entrypoints/popup/main.ts');
    expect(popup).toMatch(/import \{[^}]*\blogoTile\b[^}]*\} from '@\/lib\/logo'/);
    expect(popup).toMatch(/logoTile\(\)/);
    const options = await readSource('src/entrypoints/options/main.ts');
    expect(options).toMatch(/import \{[^}]*\blogoTile\b[^}]*\} from '@\/lib\/logo'/);
    expect(options).toMatch(/logoTile\(\)/);
  });

  it('the inline logo is decorative (aria-hidden), even-odd and cropped to the glyph box', async () => {
    const src = await readSource('src/lib/logo.ts');
    expect(src).toMatch(/'aria-hidden', 'true'/);
    expect(src).toMatch(/'fill-rule', 'evenodd'/);
    expect(src).toMatch(/setAttribute\('viewBox', GLYPH_VIEWBOX\)/);
    expect(src).toMatch(/const GLYPH_VIEWBOX = `\$\{MARK_GLYPH_BOX\.min\} \$\{MARK_GLYPH_BOX\.min\} \$\{MARK_GLYPH_BOX\.size\} \$\{MARK_GLYPH_BOX\.size\}`/);
  });

  it('the UI tiles are 32 px with a 24 px glyph (75%, two pixels per grid unit)', async () => {
    const popup = await readSource('src/entrypoints/popup/style.css');
    const tile = popup.match(/\.logo-tile \{[^}]*\}/)?.[0] ?? '';
    expect(tile).toMatch(/width: 32px;/);
    expect(tile).toMatch(/height: 32px;/);
    expect(tile).toMatch(/border-radius: 6px;/);
    expect(popup).toMatch(/\.logo-tile svg \{ width: 24px; height: 24px;/);
    const options = await readSource('src/entrypoints/options/style.css');
    // the settings page uses the shared tile rule from the popup stylesheet, no override
    expect(options).not.toMatch(/\.logo-tile/);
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

  it('are up to date: the committed PNGs equal a fresh render of src/lib/logo.ts', async () => {
    const { readFileSync } = await fs();
    for (const size of ICON_SIZES) {
      const { rgba } = await pngPixels(readFileSync(new URL(`public/icon/${size}.png`, ROOT)));
      const fresh = renderIcon(size);
      expect(rgba.length, `${size}.png`).toBe(fresh.length);
      expect(rgba.every((b, i) => b === fresh[i]), `${size}.png differs: run bun run icons`).toBe(true);
    }
  });

  it('16 px: a symmetric white glyph inside the 12 px glyph box', async () => {
    const { readFileSync } = await fs();
    const { width, rgba } = await pngPixels(readFileSync(new URL('public/icon/16.png', ROOT)));
    const cov = glyphCoverage(rgba, width);
    let solid = 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const c = cov(x, y);
        if (x < 2 || x > 13 || y < 2 || y > 13) expect(c, `margin pixel ${x},${y}`).toBeCloseTo(0, 2);
        if (c >= 0.5) solid++;
        expect(Math.abs(c - cov(15 - x, y)), `mirror of ${x},${y}`).toBeLessThan(0.02);
      }
    }
    // a cow head with holes for the eyes and the muzzle: well under the 144 px of the box
    expect(solid).toBeGreaterThan(55);
    expect(solid).toBeLessThan(115);
  });

  it('16 px: the head sides sit on whole pixels (columns 4 and 11 solid, 3 and 12 empty at the muzzle rows)', async () => {
    const { readFileSync } = await fs();
    const { width, rgba } = await pngPixels(readFileSync(new URL('public/icon/16.png', ROOT)));
    const cov = glyphCoverage(rgba, width);
    // head sides at p = 2 and 10 (pixels 4 and 11), rows 9-11 (p 7..10)
    for (const y of [9, 10, 11]) {
      expect(cov(4, y), `4,${y}`).toBeGreaterThan(0.95);
      expect(cov(11, y), `11,${y}`).toBeGreaterThan(0.95);
      expect(cov(3, y), `3,${y}`).toBeLessThan(0.05);
      expect(cov(12, y), `12,${y}`).toBeLessThan(0.05);
    }
  });

  it('bun run icons regenerates them with the same placement as the SVG tile', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.icons).toBe('bun scripts/make-icons.ts');
    expect(await readSource('scripts/icon-render.ts')).toMatch(/markPlacement\(size\)/);
    expect(await readSource('scripts/make-icons.ts')).toMatch(/renderIcon\(size\)/);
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
