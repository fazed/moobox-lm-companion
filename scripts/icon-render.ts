/**
 * The extension icon as RGBA pixels: the logo tile of src/lib/logo.ts,
 * rasterized by scripts/raster.ts. No side effects, so the tests can compare
 * the committed PNGs with a fresh render; `bun run icons` writes the files.
 */
import { LOGO_ACCENT, LOGO_ON_ACCENT, LOGO_TILE_RADIUS, MARK_BOX_PATH, MARK_EYES_PATH, markPlacement } from '../src/lib/logo';
import { compose, coverage, hex, parsePath, parseSubpaths, roundedRect, strokeCoverage } from './raster';

/**
 * The icon at `size` px: the accent rounded square with the white outline
 * mark. markPlacement(size) gives the 16, 32 and 48 px icons their
 * pixel-snapped, thicker-stroked placement; 96 and 128 px use the same
 * placement and stroke as assets/logo-tile.svg.
 */
export function renderIcon(size: number): Uint8Array {
  const tile = coverage(parsePath(roundedRect(0, 0, 32, 32, LOGO_TILE_RADIUS)), size, size / 32);
  const { scale, dx, dy, stroke, eyes } = markPlacement(size);
  const box = strokeCoverage(parseSubpaths(MARK_BOX_PATH), size, scale, dx, dy, stroke);
  const dots = strokeCoverage(parseSubpaths(MARK_EYES_PATH), size, scale, dx, dy, eyes);
  const mark = box.map((c, i) => Math.max(c, dots[i]!));
  return compose(size, hex(LOGO_ACCENT), hex(LOGO_ON_ACCENT), mark, tile);
}
