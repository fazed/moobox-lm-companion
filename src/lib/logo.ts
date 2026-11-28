/**
 * The MooBox LM logo: one source for the inline logo in the popup and the
 * settings page, the SVG files in assets/ and the extension icons
 * (scripts/make-icons.ts, `bun run icons`).
 *
 * The mark is a cow face whose square head is the box: side ears, short
 * horns, two eyes and a muzzle panel with two nostrils. It is drawn on a
 * 12x12 pixel grid (one unit = one pixel of the 16 px icon), mapped to the
 * 32-unit grid as u = 2 + p * 7/3, so the glyph spans 2..30 and its stems and
 * holes land on whole pixels at 16, 32, 48, 96 and 128 px. Single colour,
 * even-odd fill (the muzzle panel and the eyes are holes).
 */

/** The mark on a 32x32 grid: head with ears and horns, muzzle panel, nostrils, eyes. */
export const MARK_PATH =
  'M16 7.6H20.667C22.067 5.5 24.4 3.4 28.133 2.467C28.133 5.733 27.2 8.3 25.333 9.933V11.8C27.667 10.867 30 11.8 30 14.133C30 16.467 27.667 17.4 25.333 16.7V26.5Q25.333 30 21.833 30H10.167Q6.667 30 6.667 26.5V16.7C4.333 17.4 2 16.467 2 14.133C2 11.8 4.333 10.867 6.667 11.8V9.933C4.8 8.3 3.867 5.733 3.867 2.467C7.6 3.4 9.933 5.5 11.333 7.6ZM11.8 19.733H20.2Q23 19.733 23 22.533V24.867Q23 27.667 20.2 27.667H11.8Q9 27.667 9 24.867V22.533Q9 19.733 11.8 19.733ZM12.5 21.95C13.272 21.95 13.9 22.734 13.9 23.7C13.9 24.666 13.272 25.45 12.5 25.45C11.728 25.45 11.1 24.666 11.1 23.7C11.1 22.734 11.728 21.95 12.5 21.95ZM19.5 21.95C20.272 21.95 20.9 22.734 20.9 23.7C20.9 24.666 20.272 25.45 19.5 25.45C18.728 25.45 18.1 24.666 18.1 23.7C18.1 22.734 18.728 21.95 19.5 21.95ZM12.5 12.267C13.272 12.267 13.9 12.894 13.9 13.667C13.9 14.439 13.272 15.067 12.5 15.067C11.728 15.067 11.1 14.439 11.1 13.667C11.1 12.894 11.728 12.267 12.5 12.267ZM19.5 12.267C20.272 12.267 20.9 12.894 20.9 13.667C20.9 14.439 20.272 15.067 19.5 15.067C18.728 15.067 18.1 14.439 18.1 13.667C18.1 12.894 18.728 12.267 19.5 12.267Z';

/** The square the glyph fills on the 32 grid (x and y from `min` to `min + size`). */
export const MARK_GLYPH_BOX = { min: 2, size: 28 } as const;

/** LoRA Manager modern UI, default theme: `--lm-color-accent` (default-light.css). */
export const LOGO_ACCENT = '#4f46e5';
/** LoRA Manager modern UI, default theme: `--lm-color-on-accent`. */
export const LOGO_ON_ACCENT = '#ffffff';
/** Tile corner radius on the 32 grid (the UI's 32 px header tile uses `--lm-radius-sm`, 6px). */
export const LOGO_TILE_RADIUS = 6;
/** Share of the tile the glyph takes: 12 of 16 px, 24 of 32 (a 2 px margin at 16 px). */
export const LOGO_MARK_RATIO = 0.75;

/**
 * Where the 32-unit mark goes in a tile of `size` units (px for the icons):
 * the glyph box centred at LOGO_MARK_RATIO of the tile. At 16 px one grid
 * unit is one pixel, at 32 px two, so the icons need no pixel snapping.
 */
export function markPlacement(size: number): { scale: number; offset: number } {
  const scale = (size * LOGO_MARK_RATIO) / MARK_GLYPH_BOX.size;
  const offset = (size - size * LOGO_MARK_RATIO) / 2 - MARK_GLYPH_BOX.min * scale;
  return { scale, offset };
}

/** The mark as a standalone SVG: currentColor, no size (assets/logo-mark.svg). */
export function markSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="currentColor" fill-rule="evenodd"><path d="${MARK_PATH}"/></svg>\n`;
}

/** The app tile: the mark in on-accent on an accent rounded square (assets/logo-tile.svg). */
export function tileSvg(): string {
  const { scale, offset } = markPlacement(32);
  const n = (v: number) => +v.toFixed(4);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="${LOGO_TILE_RADIUS}" fill="${LOGO_ACCENT}"/>` +
    `<path transform="translate(${n(offset)} ${n(offset)}) scale(${n(scale)})" fill="${LOGO_ON_ACCENT}" fill-rule="evenodd" d="${MARK_PATH}"/>` +
    `</svg>\n`
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The inline SVG shows only the glyph box, so CSS sizes the glyph itself (75% of the tile). */
const GLYPH_VIEWBOX = `${MARK_GLYPH_BOX.min} ${MARK_GLYPH_BOX.min} ${MARK_GLYPH_BOX.size} ${MARK_GLYPH_BOX.size}`;

/** The logo tile as a decorative element for the extension's own pages. */
export function logoTile(): HTMLSpanElement {
  const tile = document.createElement('span');
  tile.className = 'logo-tile';
  tile.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', GLYPH_VIEWBOX);
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('fill-rule', 'evenodd');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', MARK_PATH);
  svg.append(path);
  tile.append(svg);
  return tile;
}
