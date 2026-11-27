/**
 * `bun run icons`: regenerate the logo files from src/lib/logo.ts.
 *
 * Writes assets/logo-mark.svg, assets/logo-tile.svg and the extension icons
 * public/icon/{16,32,48,96,128}.png (the tile, rasterized by scripts/raster.ts).
 * The PNGs are committed, so builds never need an image library.
 */
import { ICON_SIZES } from '../config/manifest';
import { LOGO_ACCENT, LOGO_MARK_RATIO, LOGO_ON_ACCENT, LOGO_TILE_RADIUS, MARK_PATH, markSvg, tileSvg } from '../src/lib/logo';
import { compose, coverage, encodePng, hex, parsePath, roundedRect } from './raster';

// No @types/node in this project: load node modules untyped (runs under Bun).
type Fs = { writeFileSync(p: URL, data: string | Uint8Array): void; mkdirSync(p: URL, o: { recursive: true }): void };
type Zlib = { deflateSync(b: Uint8Array, o: { level: number }): Uint8Array };
const fsName = 'node:fs';
const zlibName = 'node:zlib';
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const zlib = (await import(/* @vite-ignore */ zlibName)) as Zlib;

const ROOT = new URL('../', import.meta.url);

/**
 * Where the 32-unit mark goes in a tile of `size` px: scale and offset.
 * At 16 and 32 px the mark is larger (80% of the tile instead of the UI's
 * 62.5%) and pixel-snapped vertically, so the gap under the lid falls on
 * whole pixel rows (16 px: row 9; 32 px: rows 17-18) and stays crisp.
 */
function markPlacement(size: number): { scale: number; dx: number; dy: number } {
  if (size === 16) return { scale: 0.4, dx: 1.6, dy: 2 };
  if (size === 32) return { scale: 0.8, dx: 3.2, dy: 3 };
  const scale = (size * LOGO_MARK_RATIO) / 32;
  const offset = (size - 32 * scale) / 2;
  return { scale, dx: offset, dy: offset };
}

function renderTile(size: number): Uint8Array {
  const tile = coverage(parsePath(roundedRect(0, 0, 32, 32, LOGO_TILE_RADIUS)), size, size / 32);
  const { scale, dx, dy } = markPlacement(size);
  const mark = coverage(parsePath(MARK_PATH), size, scale, dx, dy);
  return compose(size, hex(LOGO_ACCENT), hex(LOGO_ON_ACCENT), mark, tile);
}

const deflate = (b: Uint8Array) => new Uint8Array(zlib.deflateSync(b, { level: 9 }));

fs.mkdirSync(new URL('assets/', ROOT), { recursive: true });
fs.mkdirSync(new URL('public/icon/', ROOT), { recursive: true });
fs.writeFileSync(new URL('assets/logo-mark.svg', ROOT), markSvg());
fs.writeFileSync(new URL('assets/logo-tile.svg', ROOT), tileSvg());
for (const size of ICON_SIZES) {
  fs.writeFileSync(new URL(`public/icon/${size}.png`, ROOT), encodePng(size, size, renderTile(size), deflate));
}
console.log(`Wrote assets/logo-mark.svg, assets/logo-tile.svg and public/icon/{${ICON_SIZES.join(',')}}.png`);
