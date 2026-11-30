/**
 * Branding: the product name "MooBox LM", the logo mark and tile, the
 * extension icons (committed PNGs made by `bun run icons`) and the zip names.
 */
import { describe, expect, it } from 'vitest';
import { ICON_SIZES, PRODUCT_NAME, ZIP_ARTIFACT_TEMPLATE, ZIP_PREFIX, ZIP_SOURCES_TEMPLATE, extensionManifest } from '../config/manifest';
import {
  LOGO_BG,
  LOGO_FG,
  LOGO_MARK_SCALE,
  LOGO_TILE_RADIUS,
  LOGO_TILE_SIZE,
  MARK_BOX_PATH,
  MARK_EYES_PATH,
  MARK_EYES_STROKE,
  MARK_GRID,
  MARK_STROKE,
  markSvg,
  tileSvg,
} from '@/lib/logo';
import { renderIcon } from '../scripts/icon-render';
import { coverage, crc32, encodePng, parsePath, parseSubpaths, strokeCoverage } from '../scripts/raster';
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
  it('is MooBox LM Companion in both manifests (the backend is MooBox LM)', () => {
    expect(PRODUCT_NAME).toBe('MooBox LM Companion');
    for (const browser of ['chrome', 'firefox']) {
      const m = extensionManifest(browser) as Manifest;
      expect(m.name).toBe('MooBox LM Companion');
      expect(m.action?.default_title).toBe('MooBox LM Companion: MooBox LM downloads');
    }
  });

  it('names the toolbar button (WXT takes action.default_title from the popup <title>)', async () => {
    const html = await readSource('src/entrypoints/popup/index.html');
    expect(html).toMatch(/<title>MooBox LM Companion: MooBox LM downloads<\/title>/);
  });

  it('names the settings page', async () => {
    const html = await readSource('src/entrypoints/options/index.html');
    expect(html).toMatch(/<title>MooBox LM Companion settings<\/title>/);
    expect(html).toMatch(/<h1>MooBox LM Companion settings<\/h1>/);
  });

  it('the old name is gone from src/, config and the README title', async () => {
    for (const file of (await listSources()).filter((f) => /\.(ts|html|css)$/.test(f))) {
      expect(await readSource(`src/${file}`), file).not.toMatch(/LM Civitai/);
    }
    expect(await readSource('config/manifest.ts')).not.toMatch(/LM Civitai/);
    const readme = await readSource('README.md');
    expect(readme.split('\n')[0]).toBe('# MooBox LM Companion');
    expect(readme).not.toMatch(/LM Civitai \(private\)/);
  });
});

const BOX_PATH = 'M3 9 5.5 4 9 7h6l3.5-3L21 9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z';
const EYES_PATH = 'M9 13h.01M15 13h.01';

/** Glyph coverage (0..1) of an icon pixel, from the red channel: #111111 background, white mark. */
function glyphCoverage(rgba: Uint8Array, width: number) {
  return (x: number, y: number) => (rgba[(y * width + x) * 4]! - 0x11) / (0xff - 0x11);
}

describe('logo (shared with the MooBox LM web UI)', () => {
  it('is the web UI favicon: white mark on a #111111 rounded square', () => {
    expect(LOGO_BG).toBe('#111111');
    expect(LOGO_FG).toBe('#ffffff');
    expect(LOGO_TILE_RADIUS).toBe(6);
    expect(LOGO_TILE_SIZE).toBe(32);
    expect(MARK_GRID).toBe(24);
    expect(MARK_STROKE).toBe(1.75);
    expect(MARK_EYES_STROKE).toBe(2.4);
    expect(LOGO_MARK_SCALE).toBeCloseTo(4 / 3, 9);
  });

  it('the mark is the outline box with ears and two eye dots', () => {
    expect(MARK_BOX_PATH).toBe(BOX_PATH);
    expect(MARK_EYES_PATH).toBe(EYES_PATH);
    const box = parseSubpaths(MARK_BOX_PATH);
    expect(box).toHaveLength(1);
    expect(box[0]!.closed).toBe(true);
    const pts = box[0]!.pts;
    expect(Math.min(...pts.map(([x]) => x))).toBeCloseTo(3, 6);
    expect(Math.max(...pts.map(([x]) => x))).toBeCloseTo(21, 6);
    expect(Math.min(...pts.map(([, y]) => y))).toBeCloseTo(4, 6);
    expect(Math.max(...pts.map(([, y]) => y))).toBeCloseTo(20, 6);
    // the rounded bottom corners (arcs) stay inside the 3..21 box
    const eyes = parseSubpaths(MARK_EYES_PATH);
    expect(eyes.map((e) => e.closed)).toEqual([false, false]);
    expect(eyes.map((e) => e.pts[0])).toEqual([[9, 13], [15, 13]]);
  });

  it('assets/logo-mark.svg is the currentColor outline mark without a size', async () => {
    const svg = await readSource('assets/logo-mark.svg');
    expect(svg.trim()).toBe(markSvg().trim());
    expect(svg.trim()).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="${BOX_PATH}"/><path d="${EYES_PATH}" stroke-linecap="round" stroke-width="2.4"/></svg>`,
    );
    expect(svg).not.toMatch(/\s(width|height)=/);
  });

  it('assets/logo-tile.svg equals the MooBox LM web UI favicon', async () => {
    const svg = await readSource('assets/logo-tile.svg');
    expect(svg.trim()).toBe(tileSvg().trim());
    expect(svg.trim()).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#111111"/>' +
        '<g transform="translate(16 16) scale(1.3333) translate(-12 -12)" fill="none" stroke="#ffffff" stroke-width="1.75" stroke-linejoin="round">' +
        `<path d="${BOX_PATH}"/><path d="${EYES_PATH}" stroke-linecap="round" stroke-width="2.4"/></g></svg>`,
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

  it('the inline logo is decorative (aria-hidden) and uses the 24 grid with round joins and caps', async () => {
    const src = await readSource('src/lib/logo.ts');
    expect(src).toMatch(/'aria-hidden', 'true'/);
    expect(src).toMatch(/setAttribute\('viewBox', `0 0 \$\{MARK_GRID\} \$\{MARK_GRID\}`\)/);
    expect(src).toMatch(/'stroke-linejoin', 'round'/);
    expect(src).toMatch(/'stroke-linecap', 'round'/);
  });

  it('the UI tile is 32 px with a 6 px radius and the mark filling it (scale 4/3 of the 24 grid)', async () => {
    const popup = await readSource('src/entrypoints/popup/style.css');
    const tile = popup.match(/\.logo-tile \{[^}]*\}/)?.[0] ?? '';
    expect(tile).toMatch(/width: 32px;/);
    expect(tile).toMatch(/height: 32px;/);
    expect(tile).toMatch(/border-radius: 6px;/);
    expect(tile).toMatch(/background: #111111;/);
    expect(popup).toMatch(/\.logo-tile svg \{ width: 32px; height: 32px;/);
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

  it('16 px: a left-right symmetric outline mark on a #111111 tile with transparent corners', async () => {
    const { readFileSync } = await fs();
    const { width, rgba } = await pngPixels(readFileSync(new URL('public/icon/16.png', ROOT)));
    const cov = glyphCoverage(rgba, width);
    let solid = 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const c = cov(x, y);
        if (c >= 0.5) solid++;
        expect(Math.abs(c - cov(15 - x, y)), `mirror of ${x},${y}`).toBeLessThan(0.02);
      }
    }
    // an outline, not a filled head: well under the 144 px of the box
    expect(solid).toBeGreaterThan(25);
    expect(solid).toBeLessThan(75);
    expect(rgba[3], "corner pixel is nearly transparent").toBeLessThan(30);
    expect(rgba[(8 * width + 0) * 4 + 3], 'edge middle is opaque').toBe(255);
    // hollow box interior, solid left wall (x = 3 maps to 2 px)
    expect(cov(8, 11)).toBeLessThan(0.05);
    expect(cov(2, 12)).toBeGreaterThan(0.5);
  });

  it('16 px: the eyes are two dots (round caps) at y = 13 of the 24 grid', async () => {
    const { readFileSync } = await fs();
    const { width, rgba } = await pngPixels(readFileSync(new URL('public/icon/16.png', ROOT)));
    const cov = glyphCoverage(rgba, width);
    // x = 9 and 15 map to 6 and 10 px, y = 13 to 8.67 px
    expect(cov(5, 8) + cov(6, 8)).toBeGreaterThan(0.8);
    expect(cov(9, 8) + cov(10, 8)).toBeGreaterThan(0.8);
    expect(cov(8, 8)).toBeLessThan(0.05);
  });

  it('bun run icons regenerates them with the same placement as the SVG tile', async () => {
    const pkg = JSON.parse(await readSource('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.icons).toBe('bun scripts/make-icons.ts');
    expect(await readSource('scripts/icon-render.ts')).toMatch(/LOGO_MARK_SCALE/);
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

  it('strokes a segment with round caps and the given width', () => {
    const sub = parseSubpaths('M1 2H5');
    expect(sub).toEqual([{ pts: [[1, 2], [5, 2]], closed: false }]);
    const cov = strokeCoverage(sub, 2, 6, 1);
    // pixels 1..4 of rows 1 and 2 are inside the 2-unit-wide stroke, the cap rounds the ends
    expect(cov[1 * 6 + 2]).toBeCloseTo(1);
    expect(cov[2 * 6 + 3]).toBeCloseTo(1);
    expect(cov[0 * 6 + 3]).toBe(0);
    expect(cov[3 * 6 + 3]).toBe(0);
    expect(cov[1 * 6 + 0]).toBeGreaterThan(0);
    expect(cov[1 * 6 + 0]).toBeLessThan(0.9);
  });

  it('flattens circular arcs (the rounded corner of the mark)', () => {
    const [arc] = parsePath('M20 19a1 1 0 0 1-1 1');
    const mid = arc![Math.floor(arc!.length / 2)]!;
    // quarter circle around (19, 19) from (20, 19) to (19, 20), bulging to the lower right
    expect(arc![0]).toEqual([20, 19]);
    expect(arc![arc!.length - 1]![0]).toBeCloseTo(19, 6);
    expect(arc![arc!.length - 1]![1]).toBeCloseTo(20, 6);
    expect(Math.hypot(mid[0] - 19, mid[1] - 19)).toBeCloseTo(1, 6);
    expect(mid[0]).toBeGreaterThan(19.5);
    expect(mid[1]).toBeGreaterThan(19.5);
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
