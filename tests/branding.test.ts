/**
 * Branding: the product name "MooBox LM", the logo mark and tile, the
 * extension icons (committed PNGs made by `bun run icons`) and the zip names.
 */
import { describe, expect, it } from 'vitest';
import { ICON_SIZES, PRODUCT_NAME, ZIP_ARTIFACT_TEMPLATE, ZIP_PREFIX, ZIP_SOURCES_TEMPLATE, extensionManifest } from '../config/manifest';
import {
  LOGO_BG,
  LOGO_FG,
  LOGO_MARK_RATIO,
  LOGO_TILE_RADIUS,
  MARK_BOX_PATH,
  MARK_EYE_WIDTH,
  MARK_EYES_PATH,
  MARK_STROKE_WIDTH,
  MARK_VIEWBOX,
  SMALL_ICON_GRID,
  markPlacement,
  markSvg,
  tilePlacement,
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

  it('the old name is gone from src/, config, the README title and docs/DEVELOPMENT.md', async () => {
    for (const file of (await listSources()).filter((f) => /\.(ts|html|css)$/.test(f))) {
      expect(await readSource(`src/${file}`), file).not.toMatch(/LM Civitai/);
    }
    expect(await readSource('config/manifest.ts')).not.toMatch(/LM Civitai/);
    const readme = await readSource('README.md');
    expect(readme.split('\n')[0]).toBe('# MooBox LM Companion');
    expect(readme).not.toMatch(/LM Civitai \(private\)/);
    expect(await readSource('docs/DEVELOPMENT.md')).not.toMatch(/LM Civitai \(private\)/);
  });
});

/**
 * The mark: the MooBox LM web UI brand mark, ui/src/components/BrandMark.vue
 * (comfyui-moobox 38d6987): a box with two ear points and two eyes, a 24x24
 * outline glyph in currentColor. The tile is that UI's ui/public/favicon.svg.
 */
const BRAND_BOX_PATH = 'M3 9 5.5 4 9 7h6l3.5-3L21 9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z';
const BRAND_EYES_PATH = 'M9 13h.01M15 13h.01';
const BRAND_PATHS = `<path d="${BRAND_BOX_PATH}"/><path d="${BRAND_EYES_PATH}" stroke-linecap="round" stroke-width="2.4"/>`;
const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#111111"/>' +
  '<g transform="translate(16 16) scale(1.3333) translate(-12 -12)" fill="none" stroke="#ffffff" stroke-width="1.75" stroke-linejoin="round">' +
  `${BRAND_PATHS}</g></svg>`;

/** Glyph coverage (0..1) of an icon pixel, from the red channel: tile 0x11, mark 0xff. */
function glyphCoverage(rgba: Uint8Array, width: number) {
  return (x: number, y: number) => (rgba[(y * width + x) * 4]! - 0x11) / (0xff - 0x11);
}

describe('logo', () => {
  it('uses the MooBox LM favicon colours: white mark on #111111', () => {
    expect(LOGO_BG).toBe('#111111');
    expect(LOGO_FG).toBe('#ffffff');
    expect(LOGO_TILE_RADIUS).toBe(6);
  });

  it('the mark is the MooBox LM web UI BrandMark (box with ears and eyes, 1.75 outline, 2.4 eyes)', () => {
    expect(MARK_BOX_PATH).toBe(BRAND_BOX_PATH);
    expect(MARK_EYES_PATH).toBe(BRAND_EYES_PATH);
    expect(MARK_VIEWBOX).toBe(24);
    expect(MARK_STROKE_WIDTH).toBe(1.75);
    expect(MARK_EYE_WIDTH).toBe(2.4);
  });

  it('the box is one closed outline spanning x 3..21 and y 4..20; the eyes are two open dots', () => {
    const box = parseSubpaths(MARK_BOX_PATH);
    expect(box).toHaveLength(1);
    expect(box[0]!.closed).toBe(true);
    const xs = box[0]!.pts.map(([x]) => x);
    const ys = box[0]!.pts.map(([, y]) => y);
    expect(Math.min(...xs)).toBeCloseTo(3, 6);
    expect(Math.max(...xs)).toBeCloseTo(21, 6);
    expect(Math.min(...ys)).toBeCloseTo(4, 6);
    expect(Math.max(...ys)).toBeCloseTo(20, 6);
    const eyes = parseSubpaths(MARK_EYES_PATH);
    expect(eyes.map((s) => s.closed)).toEqual([false, false]);
    expect(eyes.map((s) => s.pts[0])).toEqual([
      [9, 13],
      [15, 13],
    ]);
  });

  it('the mark is left-right symmetric', () => {
    const size = 64;
    const box = strokeCoverage(parseSubpaths(MARK_BOX_PATH), size, size / 24, 0, 0, MARK_STROKE_WIDTH, 4);
    const eyes = strokeCoverage(parseSubpaths(MARK_EYES_PATH), size, size / 24, 0, 0, MARK_EYE_WIDTH, 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size / 2; x++) {
        const m = (i: number) => Math.max(box[i]!, eyes[i]!);
        expect(Math.abs(m(y * size + x) - m(y * size + size - 1 - x)), `${x},${y}`).toBeLessThan(0.07);
      }
    }
  });

  it('the tile fills with the 24-unit box (scale 4/3 at 32, as the favicon)', () => {
    expect(LOGO_MARK_RATIO).toBe(1);
    expect(tilePlacement(32)).toEqual({ scale: 32 / 24, dx: 0, dy: 0, stroke: 1.75, eyes: 2.4 });
    for (const size of [96, 128]) expect(markPlacement(size), `${size}`).toEqual(tilePlacement(size));
  });

  it('the 16, 32 and 48 px icons snap the box to the pixel grid with a thicker stroke and bolder eyes', () => {
    expect(Object.keys(SMALL_ICON_GRID).map(Number)).toEqual([16, 32, 48]);
    for (const size of [16, 32, 48]) {
      const grid = SMALL_ICON_GRID[size]!;
      const p = markPlacement(size);
      // box sides (x 3 and 21) and bottom (y 20) on pixel centres, symmetric in the tile
      expect(3 * p.scale + p.dx, `left side at ${size}`).toBeCloseTo(grid.side, 9);
      expect(21 * p.scale + p.dx, `right side at ${size}`).toBeCloseTo(size - grid.side, 9);
      expect(20 * p.scale + p.dy, `bottom at ${size}`).toBeCloseTo(grid.bottom, 9);
      expect((grid.side * 2) % 2, `side on a pixel centre at ${size}`).toBe(1);
      expect((grid.bottom * 2) % 2, `bottom on a pixel centre at ${size}`).toBe(1);
      // same shape, heavier than the UI mark at that scale, and close to the favicon's size (at least 90%)
      expect(p.stroke, `stroke at ${size}`).toBeGreaterThan(MARK_STROKE_WIDTH);
      expect(p.eyes, `eyes at ${size}`).toBeGreaterThan(MARK_EYE_WIDTH);
      expect(p.scale, `scale at ${size}`).toBeGreaterThan(tilePlacement(size).scale * 0.9);
      expect(p.scale, `scale at ${size}`).toBeLessThanOrEqual(tilePlacement(size).scale);
      expect(p.stroke * p.scale, `stroke px at ${size}`).toBeCloseTo(grid.stroke, 9);
      expect(p.eyes * p.scale, `eye px at ${size}`).toBeCloseTo(grid.eyes, 9);
    }
    // at 16 px the outline is at least 1.25 px and the eyes 2.2 px wide
    expect(SMALL_ICON_GRID[16]).toEqual({ side: 2.5, bottom: 13.5, stroke: 1.25, eyes: 2.2 });
  });

  it('assets/logo-mark.svg is the monochrome currentColor outline mark without a size', async () => {
    const svg = await readSource('assets/logo-mark.svg');
    expect(svg.trim()).toBe(markSvg().trim());
    expect(svg.trim()).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round">' +
        `${BRAND_PATHS}</svg>`,
    );
    expect(svg).not.toMatch(/\s(width|height)=/);
    expect(svg).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  it('assets/logo-tile.svg equals the MooBox LM web UI favicon', async () => {
    const svg = await readSource('assets/logo-tile.svg');
    expect(svg.trim()).toBe(tileSvg().trim());
    expect(svg.trim()).toBe(FAVICON_SVG);
  });

  it('the popup header and the settings heading show the logo tile', async () => {
    const popup = await readSource('src/entrypoints/popup/main.ts');
    expect(popup).toMatch(/import \{[^}]*\blogoTile\b[^}]*\} from '@\/lib\/logo'/);
    expect(popup).toMatch(/logoTile\(\)/);
    const options = await readSource('src/entrypoints/options/main.ts');
    expect(options).toMatch(/import \{[^}]*\blogoTile\b[^}]*\} from '@\/lib\/logo'/);
    expect(options).toMatch(/logoTile\(\)/);
  });

  it('the inline logo is decorative (aria-hidden) and a currentColor outline with no colours of its own', async () => {
    const src = await readSource('src/lib/logo.ts');
    const inline = src.slice(src.indexOf('export function logoTile'));
    expect(inline).toMatch(/'aria-hidden', 'true'/);
    expect(inline).toMatch(/setAttribute\('viewBox', `0 0 \$\{MARK_VIEWBOX\} \$\{MARK_VIEWBOX\}`\)/);
    expect(inline).toMatch(/setAttribute\('fill', 'none'\)/);
    expect(inline).toMatch(/setAttribute\('stroke', 'currentColor'\)/);
    expect(inline).toMatch(/setAttribute\('stroke-linejoin', 'round'\)/);
    expect(inline).toMatch(/setAttribute\('stroke-linecap', 'round'\)/);
    expect(inline).not.toMatch(/#[0-9a-f]{3,6}\b|LOGO_BG|LOGO_FG/i);
  });

  it('the UI tiles are 32 px #111111 squares with a 32 px glyph box that takes the tile colour', async () => {
    const popup = await readSource('src/entrypoints/popup/style.css');
    const tile = popup.match(/\.logo-tile \{[^}]*\}/)?.[0] ?? '';
    expect(tile).toMatch(/width: 32px;/);
    expect(tile).toMatch(/height: 32px;/);
    expect(tile).toMatch(/border-radius: 6px;/);
    expect(tile).toMatch(/background: #111111;/);
    expect(tile).toMatch(/color: #ffffff;/);
    expect(popup).toMatch(/\.logo-tile svg \{ width: 32px; height: 32px;/);
    expect(32 * LOGO_MARK_RATIO).toBe(32);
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

  it('16 px: a symmetric white outline glyph with a margin', async () => {
    const { readFileSync } = await fs();
    const { width, rgba } = await pngPixels(readFileSync(new URL('public/icon/16.png', ROOT)));
    const cov = glyphCoverage(rgba, width);
    let solid = 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const c = cov(x, y);
        if (x < 1 || x > 14 || y < 3 || y > 14) expect(c, `margin pixel ${x},${y}`).toBeCloseTo(0, 2);
        if (c >= 0.5) solid++;
        expect(Math.abs(c - cov(15 - x, y)), `mirror of ${x},${y}`).toBeLessThan(0.02);
      }
    }
    // an outline with two eyes: far less than the filled 12x11 box
    expect(solid).toBeGreaterThan(35);
    expect(solid).toBeLessThan(70);
  });

  it('16 px: the box sides and bottom are crisp one-pixel lines, the inside is empty, the eyes are solid', async () => {
    const { readFileSync } = await fs();
    const { width, rgba } = await pngPixels(readFileSync(new URL('public/icon/16.png', ROOT)));
    const cov = glyphCoverage(rgba, width);
    for (let y = 7; y <= 12; y++) {
      expect(cov(2, y), `left side 2,${y}`).toBeGreaterThan(0.95);
      expect(cov(13, y), `right side 13,${y}`).toBeGreaterThan(0.95);
      expect(cov(4, y), `inside 4,${y}`).toBeLessThan(0.15);
      expect(cov(0, y), `outside 0,${y}`).toBeLessThan(0.05);
    }
    for (let x = 3; x <= 12; x++) expect(cov(x, 13), `bottom ${x},13`).toBeGreaterThan(0.95);
    // eyes at about (6.2, 9.2) and (9.8, 9.2), with a gap between them
    expect(cov(6, 9)).toBeGreaterThan(0.95);
    expect(cov(9, 9)).toBeGreaterThan(0.95);
    expect(cov(7, 10)).toBeLessThan(0.05);
    expect(cov(8, 10)).toBeLessThan(0.05);
    // ear points rise above the top bar (row 5)
    expect(cov(3, 3) + cov(4, 3)).toBeGreaterThan(0.9);
    expect(cov(7, 3)).toBeLessThan(0.05);
  });

  it('bun run icons regenerates them from the same placement as the code', async () => {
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

  it('parses relative line-tos after M and elliptical arcs', () => {
    const [sub] = parseSubpaths('M0 0 2 0a1 1 0 0 1 1 1v1');
    expect(sub!.closed).toBe(false);
    expect(sub!.pts[1]).toEqual([2, 0]);
    expect(sub!.pts.at(-1)).toEqual([3, 2]);
    // the arc is the quarter circle around (2, 1)
    for (const [x, y] of sub!.pts.slice(1, -1)) expect(Math.hypot(x - 2, y - 1)).toBeCloseTo(1, 9);
  });

  it('strokes a line and a zero-length round-capped dot', () => {
    // a 2-unit wide horizontal line along y = 2 covers rows 1 and 2 fully, nothing else
    const line = strokeCoverage(parseSubpaths('M0 2H4'), 4, 1, 0, 0, 2);
    expect([...line.subarray(4, 12)].every((c) => c > 0.99)).toBe(true);
    expect([...line.subarray(0, 4), ...line.subarray(12)].every((c) => c < 0.01)).toBe(true);
    // a dot of diameter 2 centred on (2, 2): about pi of the 4 middle pixels
    const dot = strokeCoverage(parseSubpaths('M2 2h0'), 4, 1, 0, 0, 2);
    const total = dot.reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(Math.PI, 1);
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
