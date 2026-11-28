/**
 * The MooBox LM logo: one source for the inline logo in the popup and the
 * settings page, the SVG files in assets/ and the extension icons
 * (scripts/make-icons.ts, `bun run icons`).
 *
 * The mark is the LoRA Manager modern UI brand mark (ui/src/components/
 * BrandMark.vue): a box with two ear points and two eyes, drawn as an
 * outline on a 24x24 grid. It is always a monochrome `currentColor` stroke
 * with no fill and no colours of its own, so the surrounding element themes
 * it (white on the accent tile here).
 *
 * The SVGs and the inline logo use the mark exactly as the UI draws it
 * (1.75 stroke, 2.4 eye dots). The 16, 32 and 48 px toolbar icons use the
 * same shape, but a 1.75/24 stroke is under one pixel at 16 px, so those
 * sizes get a larger glyph in the tile, a slightly thicker stroke and bolder
 * eyes, placed so the box sides and bottom land on the pixel grid
 * (SMALL_ICON_GRID). The 96 and 128 px icons use the SVG placement.
 */

/** The box with its two ear points (BrandMark.vue BOX_PATH). */
export const MARK_BOX_PATH = 'M3 9 5.5 4 9 7h6l3.5-3L21 9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z';
/** The two eyes: zero-length round-capped strokes, i.e. dots (BrandMark.vue EYES_PATH). */
export const MARK_EYES_PATH = 'M9 13h.01M15 13h.01';
/** The mark's grid: viewBox 0 0 24 24. */
export const MARK_VIEWBOX = 24;
/** Outline width on the 24 grid. */
export const MARK_STROKE_WIDTH = 1.75;
/** Eye dot diameter on the 24 grid (round caps). */
export const MARK_EYE_WIDTH = 2.4;

/** LoRA Manager modern UI, default theme: `--lm-color-accent` (default-light.css). */
export const LOGO_ACCENT = '#4f46e5';
/** LoRA Manager modern UI, default theme: `--lm-color-on-accent`. */
export const LOGO_ON_ACCENT = '#ffffff';
/** Tile corner radius on the 32 grid (the UI's 32 px header tile uses `--lm-radius-sm`, 6px). */
export const LOGO_TILE_RADIUS = 6;
/**
 * Share of the tile the mark's 24-unit box takes: 26 of 32 px, the size the
 * LoRA Manager rail shows the mark at. The visible outline is a bit smaller
 * (the mark has about 2 units of padding in its viewBox).
 */
export const LOGO_MARK_RATIO = 13 / 16;

/**
 * Pixel-grid placement for the small toolbar icons, in px: the box's side
 * strokes are centred `side` px from the left and right edges, its bottom
 * stroke is centred at `bottom`, and `stroke` / `eyes` are the outline width
 * and eye dot diameter. Thicker than the UI's mark (at 16 px it would be
 * 1.07 px wide with 1.5 px eyes, and smaller in the tile), so it stays
 * legible on the toolbar.
 */
export const SMALL_ICON_GRID: Readonly<Record<number, { side: number; bottom: number; stroke: number; eyes: number }>> = {
  16: { side: 2.5, bottom: 13.5, stroke: 1.25, eyes: 2.2 },
  32: { side: 5.5, bottom: 25.5, stroke: 2.5, eyes: 3.5 },
  48: { side: 9.5, bottom: 36.5, stroke: 3, eyes: 4.5 },
};

/** How the 24-unit mark is drawn in a tile: scale and offsets (px), stroke and eye widths in mark units. */
export type MarkPlacement = { scale: number; dx: number; dy: number; stroke: number; eyes: number };

/**
 * The vector placement in a tile of `size` units (assets/logo-tile.svg, the
 * popup tile, the 96 and 128 px icons): the 24-unit box centred at
 * LOGO_MARK_RATIO of the tile, with the UI's stroke widths.
 */
export function tilePlacement(size: number): MarkPlacement {
  const scale = (size * LOGO_MARK_RATIO) / MARK_VIEWBOX;
  const offset = (size - size * LOGO_MARK_RATIO) / 2;
  return { scale, dx: offset, dy: offset, stroke: MARK_STROKE_WIDTH, eyes: MARK_EYE_WIDTH };
}

/**
 * Where the mark goes in the toolbar icon of `size` px: SMALL_ICON_GRID for
 * 16, 32 and 48 px, tilePlacement(size) otherwise.
 */
export function markPlacement(size: number): MarkPlacement {
  const grid = SMALL_ICON_GRID[size];
  if (!grid) return tilePlacement(size);
  // the box's sides are at x = 3 and 21, its bottom at y = 20
  const scale = (size - 2 * grid.side) / 18;
  return { scale, dx: grid.side - 3 * scale, dy: grid.bottom - 20 * scale, stroke: grid.stroke / scale, eyes: grid.eyes / scale };
}

/** The mark's paths, with the stroke attributes the UI puts on the eyes. */
const MARK_PATHS = `<path d="${MARK_BOX_PATH}"/><path d="${MARK_EYES_PATH}" stroke-linecap="round" stroke-width="${MARK_EYE_WIDTH}"/>`;

/** The mark as a standalone SVG: currentColor outline, no fill, no size (assets/logo-mark.svg). */
export function markSvg(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MARK_VIEWBOX} ${MARK_VIEWBOX}" fill="none" stroke="currentColor" ` +
    `stroke-width="${MARK_STROKE_WIDTH}" stroke-linejoin="round">${MARK_PATHS}</svg>\n`
  );
}

/** The app tile: the mark in on-accent on an accent rounded square (assets/logo-tile.svg). */
export function tileSvg(): string {
  const { scale, dx } = tilePlacement(32);
  const n = (v: number) => +v.toFixed(4);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="${LOGO_TILE_RADIUS}" fill="${LOGO_ACCENT}"/>` +
    `<g transform="translate(${n(dx)} ${n(dx)}) scale(${n(scale)})" fill="none" stroke="${LOGO_ON_ACCENT}" ` +
    `stroke-width="${MARK_STROKE_WIDTH}" stroke-linejoin="round">${MARK_PATHS}</g>` +
    `</svg>\n`
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The logo tile as a decorative element for the extension's own pages (the glyph takes the tile's `color`). */
export function logoTile(): HTMLSpanElement {
  const tile = document.createElement('span');
  tile.className = 'logo-tile';
  tile.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${MARK_VIEWBOX} ${MARK_VIEWBOX}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(MARK_STROKE_WIDTH));
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('focusable', 'false');
  const box = document.createElementNS(SVG_NS, 'path');
  box.setAttribute('d', MARK_BOX_PATH);
  const eyes = document.createElementNS(SVG_NS, 'path');
  eyes.setAttribute('d', MARK_EYES_PATH);
  eyes.setAttribute('stroke-linecap', 'round');
  eyes.setAttribute('stroke-width', String(MARK_EYE_WIDTH));
  svg.append(box, eyes);
  tile.append(svg);
  return tile;
}
