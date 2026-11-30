/**
 * The MooBox LM logo, shared with the MooBox LM web UI: one source for the
 * inline logo in the popup and the settings page, the SVG files in assets/
 * and the extension icons (scripts/make-icons.ts, `bun run icons`).
 *
 * The mark is an outline box with ears and two eyes on a 24x24 grid, drawn
 * with a 1.75 stroke (round joins; the eyes are two dots with round caps).
 * The tile is the web UI's favicon: the mark in white on a #111111 rounded
 * square, the 24 grid scaled by 4/3 to fill the 32 grid (the box spans 4..28).
 */

/** The box with ears (open stroke, round joins). */
export const MARK_BOX_PATH = 'M3 9 5.5 4 9 7h6l3.5-3L21 9v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z';
/** The two eyes: zero-length-ish segments that the round caps turn into dots. */
export const MARK_EYES_PATH = 'M9 13h.01M15 13h.01';
export const MARK_STROKE = 1.75;
export const MARK_EYES_STROKE = 2.4;
/** The mark's grid: 24 units. */
export const MARK_GRID = 24;

export const LOGO_BG = '#111111';
export const LOGO_FG = '#ffffff';
/** Tile corner radius on the 32 grid. */
export const LOGO_TILE_RADIUS = 6;
/** Tile size in grid units. */
export const LOGO_TILE_SIZE = 32;
/** The 24 grid is scaled by this to fill the 32 tile (translate(16 16) scale(4/3) translate(-12 -12)). */
export const LOGO_MARK_SCALE = LOGO_TILE_SIZE / MARK_GRID;

/** The mark as a standalone SVG: currentColor stroke, no size (assets/logo-mark.svg). */
export function markSvg(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${MARK_STROKE}" stroke-linejoin="round">` +
    `<path d="${MARK_BOX_PATH}"/><path d="${MARK_EYES_PATH}" stroke-linecap="round" stroke-width="${MARK_EYES_STROKE}"/></svg>\n`
  );
}

/** The app tile: the web UI's favicon (assets/logo-tile.svg). */
export function tileSvg(): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="${LOGO_TILE_RADIUS}" fill="${LOGO_BG}"/>` +
    `<g transform="translate(16 16) scale(1.3333) translate(-12 -12)" fill="none" stroke="${LOGO_FG}" stroke-width="${MARK_STROKE}" stroke-linejoin="round">` +
    `<path d="${MARK_BOX_PATH}"/><path d="${MARK_EYES_PATH}" stroke-linecap="round" stroke-width="${MARK_EYES_STROKE}"/></g></svg>\n`
  );
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The logo tile as a decorative element for the extension's own pages. */
export function logoTile(): HTMLSpanElement {
  const tile = document.createElement('span');
  tile.className = 'logo-tile';
  tile.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${MARK_GRID} ${MARK_GRID}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(MARK_STROKE));
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('focusable', 'false');
  const box = document.createElementNS(SVG_NS, 'path');
  box.setAttribute('d', MARK_BOX_PATH);
  const eyes = document.createElementNS(SVG_NS, 'path');
  eyes.setAttribute('d', MARK_EYES_PATH);
  eyes.setAttribute('stroke-linecap', 'round');
  eyes.setAttribute('stroke-width', String(MARK_EYES_STROKE));
  svg.append(box, eyes);
  tile.append(svg);
  return tile;
}
