/**
 * The extension icon as RGBA pixels: the logo tile of src/lib/logo.ts,
 * rasterized by scripts/raster.ts. No side effects, so the tests can compare
 * the committed PNGs with a fresh render; `bun run icons` writes the files.
 */
import { LOGO_ACCENT, LOGO_ON_ACCENT, LOGO_TILE_RADIUS, MARK_PATH, markPlacement } from '../src/lib/logo';
import { compose, coverage, hex, parsePath, roundedRect } from './raster';

/**
 * The icon at `size` px: the accent rounded square with the white mark at
 * 75% (the same placement as assets/logo-tile.svg). The mark's 12-unit grid
 * lands on whole pixels at 16 px and its multiples, so nothing is snapped.
 */
export function renderIcon(size: number): Uint8Array {
  const tile = coverage(parsePath(roundedRect(0, 0, 32, 32, LOGO_TILE_RADIUS)), size, size / 32);
  const { scale, offset } = markPlacement(size);
  const mark = coverage(parsePath(MARK_PATH), size, scale, offset, offset);
  return compose(size, hex(LOGO_ACCENT), hex(LOGO_ON_ACCENT), mark, tile);
}
