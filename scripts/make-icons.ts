/**
 * `bun run icons`: regenerate the logo files from src/lib/logo.ts.
 *
 * Writes assets/logo-mark.svg, assets/logo-tile.svg (the MooBox LM favicon) and
 * the extension icons public/icon/{16,32,48,96,128}.png (the tile, rendered by
 * scripts/icon-render.ts).
 * The PNGs are committed, so builds never need an image library.
 */
import { ICON_SIZES } from '../config/manifest';
import { markSvg, tileSvg } from '../src/lib/logo';
import { renderIcon } from './icon-render';
import { encodePng } from './raster';

// No @types/node in this project: load node modules untyped (runs under Bun).
type Fs = { writeFileSync(p: URL, data: string | Uint8Array): void; mkdirSync(p: URL, o: { recursive: true }): void };
type Zlib = { deflateSync(b: Uint8Array, o: { level: number }): Uint8Array };
const fsName = 'node:fs';
const zlibName = 'node:zlib';
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const zlib = (await import(/* @vite-ignore */ zlibName)) as Zlib;

const ROOT = new URL('../', import.meta.url);
const deflate = (b: Uint8Array) => new Uint8Array(zlib.deflateSync(b, { level: 9 }));

fs.mkdirSync(new URL('assets/', ROOT), { recursive: true });
fs.mkdirSync(new URL('public/icon/', ROOT), { recursive: true });
fs.writeFileSync(new URL('assets/logo-mark.svg', ROOT), markSvg());
fs.writeFileSync(new URL('assets/logo-tile.svg', ROOT), tileSvg());
for (const size of ICON_SIZES) {
  fs.writeFileSync(new URL(`public/icon/${size}.png`, ROOT), encodePng(size, size, renderIcon(size), deflate));
}
console.log(`Wrote assets/logo-mark.svg, assets/logo-tile.svg and public/icon/{${ICON_SIZES.join(',')}}.png`);
