/**
 * The extension icon as RGBA pixels: the logo tile of src/lib/logo.ts (the
 * MooBox LM web UI's favicon), rasterized by scripts/raster.ts. No side
 * effects, so the tests can compare the committed PNGs with a fresh render;
 * `bun run icons` writes the files.
 */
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
} from '../src/lib/logo';
import { compose, coverage, hex, parsePath, parseSubpaths, roundedRect, strokeCoverage } from './raster';

/** The icon at `size` px: the white outline mark on the #111111 rounded square. */
export function renderIcon(size: number): Uint8Array {
  const tileScale = size / LOGO_TILE_SIZE;
  const tile = coverage(parsePath(roundedRect(0, 0, LOGO_TILE_SIZE, LOGO_TILE_SIZE, LOGO_TILE_RADIUS)), size, tileScale);
  // translate(16 16) scale(4/3) translate(-12 -12) in pixels
  const scale = tileScale * LOGO_MARK_SCALE;
  const offset = size / 2 - (MARK_GRID / 2) * scale;
  const box = strokeCoverage(parseSubpaths(MARK_BOX_PATH), MARK_STROKE, size, scale, offset, offset);
  const eyes = strokeCoverage(parseSubpaths(MARK_EYES_PATH), MARK_EYES_STROKE, size, scale, offset, offset);
  const mark = box.map((c, i) => Math.max(c, eyes[i]!));
  return compose(size, hex(LOGO_BG), hex(LOGO_FG), mark, tile);
}
