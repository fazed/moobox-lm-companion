/** Pure helpers for locating a model card's box (unit tested). */

export interface Size {
  width: number;
  height: number;
}

/**
 * True when `container` is still roughly the size of the card link, i.e. it is
 * the card box and not a grid row or list. Civitai renders off-screen cards as
 * empty shells, so "contains no other model link" alone can climb up to a
 * whole row; the size check stops that. Without measurements (element not
 * rendered) we cannot tell and answer false, which keeps the climb short.
 */
export function isCardSized(link: Size, container: Size): boolean {
  if (link.width <= 0 || link.height <= 0) return false;
  return container.width <= link.width * 1.5 && container.height <= link.height * 2;
}
