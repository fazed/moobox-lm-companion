/**
 * A tiny, dependency-free vector rasterizer and PNG encoder for the logo.
 *
 * Fills SVG path data (M/L/H/V/C/Q/A/Z, absolute and relative) with the
 * even-odd rule and anti-aliases it: exact horizontal span coverage per
 * pixel, 16 sub-rows per pixel row. Strokes paths analytically (distance to
 * the flattened outline, round joins and caps, 16x16 samples on edge
 * pixels) for the outline logo. Deterministic: the same input always
 * gives the same bytes. Used by scripts/make-icons.ts (`bun run icons`).
 */

export type Pt = [number, number];
export type Rgb = [number, number, number];

/** A flattened subpath: its points and whether it ends with Z (closed). */
export type Subpath = { pts: Pt[]; closed: boolean };

/** Points of an SVG elliptical arc from `s` (endpoint parameterization, SVG 1.1 F.6.5), excluding `s`. */
function arcPoints(s: Pt, rx: number, ry: number, rot: number, large: boolean, sweep: boolean, e: Pt, steps: number): Pt[] {
  if (rx === 0 || ry === 0 || (s[0] === e[0] && s[1] === e[1])) return [e];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const phi = (rot * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const hx = (s[0] - e[0]) / 2;
  const hy = (s[1] - e[1]) / 2;
  const x1 = cos * hx + sin * hy;
  const y1 = -sin * hx + cos * hy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const coef = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1) / ry;
  const cyp = (-coef * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (s[0] + e[0]) / 2;
  const cy = sin * cxp + cos * cyp + (s[1] + e[1]) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(2, Math.ceil((Math.abs(dt) / (Math.PI / 2)) * (steps / 2)));
  const out: Pt[] = [];
  for (let k = 1; k < n; k++) {
    const t = t1 + (dt * k) / n;
    out.push([cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos]);
  }
  out.push(e);
  return out;
}

/**
 * Flatten SVG path data (M/L/H/V/C/Q/A/Z, absolute and relative; extra
 * coordinate pairs after M are line-tos) into subpaths, each with its points
 * and whether it was closed with Z.
 */
export function parseSubpaths(d: string, curveSteps = 24): Subpath[] {
  const tokens = d.match(/[MLHVCQAZmlhvcqaz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const subs: Subpath[] = [];
  let cur: Pt[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let i = 0;
  const num = () => Number(tokens[i++]);
  const flush = (closed: boolean) => {
    if (cur.length > 0) subs.push({ pts: cur, closed });
    cur = [];
  };
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (/[A-Za-z]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        flush(true);
        x = sx;
        y = sy;
        continue;
      }
    }
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        flush(false);
        x = ox + num();
        y = oy + num();
        sx = x;
        sy = y;
        cur.push([x, y]);
        cmd = rel ? 'l' : 'L'; // further pairs are line-tos
        break;
      }
      case 'L':
        x = ox + num();
        y = oy + num();
        cur.push([x, y]);
        break;
      case 'H':
        x = (rel ? x : 0) + num();
        cur.push([x, y]);
        break;
      case 'V':
        y = (rel ? y : 0) + num();
        cur.push([x, y]);
        break;
      case 'C': {
        const c1: Pt = [ox + num(), oy + num()];
        const c2: Pt = [ox + num(), oy + num()];
        const e: Pt = [ox + num(), oy + num()];
        const s: Pt = [x, y];
        for (let k = 1; k <= curveSteps; k++) {
          const u = k / curveSteps;
          const v = 1 - u;
          cur.push([
            v * v * v * s[0] + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u * u * u * e[0],
            v * v * v * s[1] + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u * u * u * e[1],
          ]);
        }
        [x, y] = e;
        break;
      }
      case 'Q': {
        const c: Pt = [ox + num(), oy + num()];
        const e: Pt = [ox + num(), oy + num()];
        const s: Pt = [x, y];
        for (let k = 1; k <= curveSteps; k++) {
          const u = k / curveSteps;
          const v = 1 - u;
          cur.push([
            v * v * s[0] + 2 * v * u * c[0] + u * u * e[0],
            v * v * s[1] + 2 * v * u * c[1] + u * u * e[1],
          ]);
        }
        [x, y] = e;
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = num() !== 0;
        const sweep = num() !== 0;
        const e: Pt = [ox + num(), oy + num()];
        cur.push(...arcPoints([x, y], rx, ry, rot, large, sweep, e, curveSteps));
        [x, y] = e;
        break;
      }
      default:
        throw new Error(`unsupported path command ${cmd}`);
    }
  }
  flush(false);
  return subs;
}

/** Flatten SVG path data into closed polygons (one per subpath), for filling. */
export function parsePath(d: string, curveSteps = 24): Pt[][] {
  return parseSubpaths(d, curveSteps)
    .map((s) => s.pts)
    .filter((p) => p.length > 1);
}

/**
 * Coverage (0..1 per pixel) of the stroke of `subs`, `width` path units wide,
 * with round joins and round caps (the union of discs along the path; for
 * the closed logo outline this is `stroke-linejoin="round"`, and a
 * zero-length open subpath becomes a dot as with `stroke-linecap="round"`).
 * Path coordinates are mapped by `scale` and offset (`dx`, `dy`) in pixels.
 * Pixels clearly inside or outside the stroke are decided from the distance
 * at their centre; the rest are sampled on a `sub` x `sub` grid.
 */
export function strokeCoverage(subs: Subpath[], size: number, scale: number, dx: number, dy: number, width: number, sub = 16): Float32Array {
  const segs: [number, number, number, number][] = [];
  for (const { pts, closed } of subs) {
    const p = pts.map(([px, py]): Pt => [px * scale + dx, py * scale + dy]);
    if (p.length === 1) segs.push([p[0]![0], p[0]![1], p[0]![0], p[0]![1]]);
    for (let k = 0; k + 1 < p.length; k++) segs.push([p[k]![0], p[k]![1], p[k + 1]![0], p[k + 1]![1]]);
    if (closed && p.length > 2) segs.push([p[p.length - 1]![0], p[p.length - 1]![1], p[0]![0], p[0]![1]]);
  }
  const hw = (width * scale) / 2;
  const dist = (x: number, y: number) => {
    let best = Infinity;
    for (const [x0, y0, x1, y1] of segs) {
      const vx = x1 - x0;
      const vy = y1 - y0;
      const len2 = vx * vx + vy * vy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x0) * vx + (y - y0) * vy) / len2));
      const ex = x - (x0 + t * vx);
      const ey = y - (y0 + t * vy);
      best = Math.min(best, ex * ex + ey * ey);
    }
    return Math.sqrt(best);
  };
  const out = new Float32Array(size * size);
  const half = Math.SQRT1_2; // centre to corner of a pixel
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const d = dist(px + 0.5, py + 0.5);
      if (d >= hw + half) continue;
      if (d <= hw - half) {
        out[py * size + px] = 1;
        continue;
      }
      let hits = 0;
      for (let j = 0; j < sub; j++) {
        for (let k = 0; k < sub; k++) if (dist(px + (k + 0.5) / sub, py + (j + 0.5) / sub) <= hw) hits++;
      }
      out[py * size + px] = hits / (sub * sub);
    }
  }
  return out;
}

/** Path data for a rounded rectangle (cubic corners). */
export function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  const k = r * 0.5523;
  const f = (n: number) => +n.toFixed(3);
  return [
    `M${f(x + r)} ${f(y)}H${f(x + w - r)}`,
    `C${f(x + w - r + k)} ${f(y)} ${f(x + w)} ${f(y + r - k)} ${f(x + w)} ${f(y + r)}`,
    `V${f(y + h - r)}`,
    `C${f(x + w)} ${f(y + h - r + k)} ${f(x + w - r + k)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)}`,
    `H${f(x + r)}`,
    `C${f(x + r - k)} ${f(y + h)} ${f(x)} ${f(y + h - r + k)} ${f(x)} ${f(y + h - r)}`,
    `V${f(y + r)}`,
    `C${f(x)} ${f(y + r - k)} ${f(x + r - k)} ${f(y)} ${f(x + r)} ${f(y)}Z`,
  ].join('');
}

/**
 * Coverage (0..1 per pixel) of `polys` drawn on a `size` x `size` canvas,
 * with path coordinates mapped by `scale` and offset (`dx`, `dy`) in pixels.
 */
export function coverage(polys: Pt[][], size: number, scale: number, dx = 0, dy = 0, sub = 16): Float32Array {
  const out = new Float32Array(size * size);
  const edges: [number, number, number, number][] = [];
  for (const p of polys) {
    for (let i = 0; i < p.length; i++) {
      const a = p[i]!;
      const b = p[(i + 1) % p.length]!;
      const ay = a[1] * scale + dy;
      const by = b[1] * scale + dy;
      if (ay !== by) edges.push([a[0] * scale + dx, ay, b[0] * scale + dx, by]);
    }
  }
  const xs: number[] = [];
  for (let row = 0; row < size * sub; row++) {
    const yy = (row + 0.5) / sub;
    xs.length = 0;
    for (const [x0, y0, x1, y1] of edges) {
      if ((y0 <= yy && y1 > yy) || (y1 <= yy && y0 > yy)) xs.push(x0 + ((yy - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    const py = Math.floor(row / sub) * size;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, xs[k]!);
      const b = Math.min(size, xs[k + 1]!);
      if (b <= a) continue;
      for (let px = Math.floor(a); px < Math.ceil(b); px++) {
        const cov = Math.min(b, px + 1) - Math.max(a, px);
        if (cov > 0) out[py + px]! += cov / sub;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i]!);
  return out;
}

/** `#rrggbb` to [r, g, b]. */
export function hex(color: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) throw new Error(`not a #rrggbb colour: ${color}`);
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * RGBA pixels: `fg` drawn with coverage `fgCov` over `bg`, the whole clipped
 * by `alphaCov` (undefined = opaque).
 */
export function compose(size: number, bg: Rgb, fg: Rgb, fgCov: Float32Array, alphaCov?: Float32Array): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const c = fgCov[i]!;
    for (let ch = 0; ch < 3; ch++) px[i * 4 + ch] = Math.round(bg[ch]! * (1 - c) + fg[ch]! * c);
    px[i * 4 + 3] = Math.round(255 * (alphaCov ? alphaCov[i]! : 1));
  }
  return px;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Encode RGBA pixels as a PNG (8-bit RGBA, no interlace). `deflate` is zlib (RFC 1950). */
export function encodePng(width: number, height: number, rgba: Uint8Array, deflate: (b: Uint8Array) => Uint8Array): Uint8Array {
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit, RGBA, deflate, no filter method, no interlace
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflate(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
