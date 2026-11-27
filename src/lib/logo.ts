/**
 * The MooBox LM logo: one source for the inline logo in the popup and the
 * settings page, the SVG files in assets/ and the extension icons
 * (scripts/make-icons.ts, `bun run icons`).
 *
 * The mark is a box whose lid rises into two short horns; the notch between
 * them draws an "M", and the gap under the lid makes it read as a box.
 * 32x32 grid, single colour, no detail thinner than 2 units.
 */

/** The mark on a 32x32 grid: horned lid, then the box body. */
export const MARK_PATH =
  'M4 17.5V10.5C4 8.4 3.4 6.2 2.3 4.6Q1.8 3.7 2.9 3.9C5 4.4 6.4 5.8 7.2 7.7L16 13.2L24.8 7.7C25.6 5.8 27 4.4 29.1 3.9Q30.2 3.7 29.7 4.6C28.6 6.2 28 8.4 28 10.5V17.5ZM4 20H28V24Q28 27.5 24.5 27.5H7.5Q4 27.5 4 24Z';

/** LoRA Manager modern UI, default theme: `--lm-color-accent` (default-light.css). */
export const LOGO_ACCENT = '#4f46e5';
/** LoRA Manager modern UI, default theme: `--lm-color-on-accent`. */
export const LOGO_ON_ACCENT = '#ffffff';
/** Tile corner radius on the 32 grid (the UI's 32 px header tile uses `--lm-radius-sm`, 6px). */
export const LOGO_TILE_RADIUS = 6;
/** Share of the tile the 32-unit mark box takes (the UI header: a 20 px glyph in a 32 px tile). */
export const LOGO_MARK_RATIO = 0.625;

/** The mark as a standalone SVG: currentColor, no size (assets/logo-mark.svg). */
export function markSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="currentColor"><path d="${MARK_PATH}"/></svg>\n`;
}

/** The app tile: the mark in on-accent on an accent rounded square (assets/logo-tile.svg). */
export function tileSvg(): string {
  const s = 32 * LOGO_MARK_RATIO;
  const o = (32 - s) / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="${LOGO_TILE_RADIUS}" fill="${LOGO_ACCENT}"/>` +
    `<path transform="translate(${o} ${o}) scale(${LOGO_MARK_RATIO})" fill="${LOGO_ON_ACCENT}" d="${MARK_PATH}"/>` +
    `</svg>\n`
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The logo tile as a decorative element for the extension's own pages. */
export function logoTile(): HTMLSpanElement {
  const tile = document.createElement('span');
  tile.className = 'logo-tile';
  tile.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', MARK_PATH);
  svg.append(path);
  tile.append(svg);
  return tile;
}
