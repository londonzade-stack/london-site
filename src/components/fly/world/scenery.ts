/**
 * Shared sky & terrain scenery for /fly: cumulus clouds and a cloud deck (point clouds), the Amelia
 * Island coast seen from 13,500 ft, generic north-Florida farmland, a skydiver and a sunrise disc.
 *
 * Same hairline language as the airport module: white lines with per-vertex alpha for hierarchy
 * (structure ≈ 0.9–1, secondary ≈ 0.4–0.6, ground texture ≈ 0.1–0.25), soft round points
 * (size = diameter in meters), black occluders where a body should hide what is behind it.
 * Deterministic: every random choice comes from geo.ts rng() or the seeded hash noise below.
 *
 * Frames (meters, y up):
 *   buildCloud      centred on the origin, long axis along z, flat base at y = −height/2.
 *   buildCloudDeck  billow tops around y = 0 (≈ −60…+70), body below to ≈ −220; fills a disc of
 *                   diameter `size` and thins out over its outer third (no hard edge).
 *   buildCoast      x east, z south (north = −z), ground y = 0. Amelia Island's beach runs north–south
 *                   at x ≈ +3800…4500; KFHB's runway triangle is centred on (1000, −1500); the Amelia
 *                   River / ICW marsh lies west of the island (x ≈ −4600…−400). Extent x −8000…16000,
 *                   z −22500…10500; content fades out over the last 2–3.5 km of every edge.
 *   buildFarmland   centred on the origin, size × size, ground y = 0; content fades out over the
 *                   last min(2000, 10 % of size) meters of every edge.
 *   buildSkydiver   origin at the chest, belly toward −y, head toward −z, ≈ 1.8 m head to toe.
 *   buildSun        x-y plane facing +z, rim radius 60, longest rays out to ≈ 215.
 */
import { Lines, Points, Solids, rng } from "../geo";
import type { SceneGeo, Vec3 } from "../types";

type P2 = [number, number];
type Rnd = () => number;
type Fade = (x: number, z: number) => number;

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smoothstep from e0 to e1 (e0 > e1 gives a falling edge). */
const smooth = (e0: number, e1: number, v: number) => {
  const t = clamp01((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const NO_FADE: Fade = () => 1;

/* ============================================================================== noise */

function hash(x: number, y: number, z: number, s: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ Math.imul(s, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const q5 = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** 2D value noise, 0–1. */
function noise2(x: number, z: number, s: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const u = q5(x - ix);
  const w = q5(z - iz);
  const a = hash(ix, 0, iz, s);
  const b = hash(ix + 1, 0, iz, s);
  const c = hash(ix, 0, iz + 1, s);
  const d = hash(ix + 1, 0, iz + 1, s);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}

/** Fractal 2D noise, mean 0.5. */
function fbm2(x: number, z: number, s: number, oct = 4) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise2(x * f + i * 19.7, z * f - i * 7.3, s + i * 131);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

/** fbm2 normalised to roughly zero mean / unit spread (good for thresholds). */
const nz2 = (x: number, z: number, s: number, oct = 4) => (fbm2(x, z, s, oct) - 0.5) * 8;

/** 3D value noise, 0–1. */
function noise3(x: number, y: number, z: number, s: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const u = q5(x - ix);
  const v = q5(y - iy);
  const w = q5(z - iz);
  const x00 = lerp(hash(ix, iy, iz, s), hash(ix + 1, iy, iz, s), u);
  const x10 = lerp(hash(ix, iy + 1, iz, s), hash(ix + 1, iy + 1, iz, s), u);
  const x01 = lerp(hash(ix, iy, iz + 1, s), hash(ix + 1, iy, iz + 1, s), u);
  const x11 = lerp(hash(ix, iy + 1, iz + 1, s), hash(ix + 1, iy + 1, iz + 1, s), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

function fbm3(x: number, y: number, z: number, s: number, oct = 3) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise3(x * f + i * 5.1, y * f - i * 3.7, z * f + i * 2.3, s + i * 97);
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

/* ========================================================================== polylines */

/** Uniform Catmull-Rom through control points (open). */
function catmull(ctrl: P2[], per = 10): P2[] {
  const n = ctrl.length;
  if (n < 3) return ctrl.slice();
  const at = (i: number) => ctrl[Math.max(0, Math.min(n - 1, i))];
  const out: P2[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(ctrl[n - 1]);
  return out;
}

/** Re-spaces an open polyline to ≈ `step` meters between vertices (keeps both ends). */
function resample(pts: P2[], step: number): P2[] {
  if (pts.length < 2) return pts.slice();
  const out: P2[] = [pts[0]];
  let need = step;
  for (let i = 1; i < pts.length; i++) {
    let ax = pts[i - 1][0];
    let az = pts[i - 1][1];
    const bx = pts[i][0];
    const bz = pts[i][1];
    let d = Math.hypot(bx - ax, bz - az);
    while (d >= need && d > 0) {
      const t = need / d;
      ax += (bx - ax) * t;
      az += (bz - az) * t;
      out.push([ax, az]);
      d -= need;
      need = step;
    }
    need -= d;
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/** Offsets a polyline sideways: positive d = to the left of travel (seen from above, north up). */
function offsetPoly(pts: P2[], d: number): P2[] {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0];
    let tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    return [p[0] + tz * d, p[1] - tx * d] as P2;
  });
}

/** Monotone-in-[1] spline through control points ([value, key] pairs with increasing key). */
function chain(ctrl: P2[], per = 8): P2[] {
  const out: P2[] = [];
  for (const p of catmull(ctrl, per)) if (!out.length || p[1] > out[out.length - 1][1] + 1e-6) out.push(p);
  return out;
}

/** A 1-D lookup: value as a function of key (e.g. a shoreline's x as a function of z). */
class Table {
  readonly k0: number;
  readonly k1: number;
  private v: Float32Array;
  constructor(
    pts: P2[],
    private dk = 10,
    jitter?: (k: number) => number,
  ) {
    this.k0 = pts[0][1];
    this.k1 = pts[pts.length - 1][1];
    const n = Math.ceil((this.k1 - this.k0) / dk) + 1;
    this.v = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.min(this.k1, this.k0 + i * dk);
      while (j < pts.length - 2 && pts[j + 1][1] < k) j++;
      const [va, ka] = pts[j];
      const [vb, kb] = pts[j + 1];
      const t = kb > ka ? clamp01((k - ka) / (kb - ka)) : 0;
      this.v[i] = va + (vb - va) * t + (jitter ? jitter(k) : 0);
    }
  }
  at(k: number) {
    const f = (Math.min(this.k1, Math.max(this.k0, k)) - this.k0) / this.dk;
    const i = Math.min(this.v.length - 2, Math.floor(f));
    return this.v[i] + (this.v[i + 1] - this.v[i]) * (f - i);
  }
  has(k: number) {
    return k >= this.k0 && k <= this.k1;
  }
  /** The table as (value, key) points from ka to kb. */
  pts(ka = this.k0, kb = this.k1, step = 20): P2[] {
    const out: P2[] = [];
    const n = Math.max(1, Math.ceil(Math.abs(kb - ka) / step));
    for (let i = 0; i <= n; i++) {
      const k = lerp(ka, kb, i / n);
      out.push([this.at(k), k]);
    }
    return out;
  }
}

/** Ground polyline (y fixed) with an alpha that also follows the tile's edge fade. */
function gpoly(L: Lines, pts: P2[], alpha: number | ((i: number, n: number) => number), fade: Fade = NO_FADE, y = 0, closed = false) {
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const aa = typeof alpha === "number" ? alpha : alpha(i, n);
    const ab = typeof alpha === "number" ? alpha : alpha(i + 1, n);
    const fa = aa * fade(a[0], a[1]);
    const fb = ab * fade(b[0], b[1]);
    if (fa < 0.004 && fb < 0.004) continue;
    L.seg([a[0], y, a[1]], [b[0], y, b[1]], [fa, fb]);
  }
}

/** Dashed ground polyline: `dash` on, `gap` off, measured along the path. */
function gdash(L: Lines, pts: P2[], dash: number, gap: number, alpha: number, fade: Fade = NO_FADE, y = 0, phase = 0) {
  const period = dash + gap;
  if (!(period > 0)) return;
  let s0 = 0; // arc length at the start of the current segment
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const d = Math.hypot(bx - ax, bz - az);
    if (!(d > 0)) continue;
    const s1 = s0 + d;
    // dash k covers arc length [k·period − phase, k·period − phase + dash]
    for (let k = Math.floor((s0 + phase) / period); k * period - phase < s1; k++) {
      const a = Math.max(s0, k * period - phase);
      const b = Math.min(s1, k * period - phase + dash);
      if (b <= a) continue;
      const ta = (a - s0) / d;
      const tb = (b - s0) / d;
      const x0 = ax + (bx - ax) * ta;
      const z0 = az + (bz - az) * ta;
      const x1 = ax + (bx - ax) * tb;
      const z1 = az + (bz - az) * tb;
      const f0 = alpha * fade(x0, z0);
      const f1 = alpha * fade(x1, z1);
      if (f0 > 0.004 || f1 > 0.004) L.seg([x0, y, z0], [x1, y, z1], [f0, f1]);
    }
    s0 = s1;
  }
}

/** Straight ground line a→b, drawn only where ok() holds (clipped in `step` increments). */
function clipLine(L: Lines, a: P2, b: P2, ok: (x: number, z: number) => boolean, alpha: number, fade: Fade, step = 20, y = 0) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(d / step));
  let run: P2 | null = null;
  let prev: P2 = a;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p: P2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const good = ok(p[0], p[1]);
    if (good && !run) run = p;
    if (run && (!good || i === n)) {
      const end = good ? p : prev;
      if (end !== run) gpoly(L, resample([run, end], 300), alpha, fade, y);
      run = null;
    }
    prev = p;
  }
}

/** Ground circle / arc (angles from +x toward +z). */
function garc(cx: number, cz: number, r: number, a0 = 0, a1 = TAU, step = 6): P2[] {
  const n = Math.max(6, Math.ceil((Math.abs(a1 - a0) * r) / step));
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return out;
}

/** Rectangle on the ground centred at (cx, cz), `len` along bearing angle `ang` (from +x toward +z). */
function grect(cx: number, cz: number, len: number, wid: number, ang: number): P2[] {
  const ux = Math.cos(ang);
  const uz = Math.sin(ang);
  const hx = len / 2;
  const hw = wid / 2;
  return [
    [cx - ux * hx + uz * hw, cz - uz * hx - ux * hw],
    [cx + ux * hx + uz * hw, cz + uz * hx - ux * hw],
    [cx + ux * hx - uz * hw, cz + uz * hx + ux * hw],
    [cx - ux * hx - uz * hw, cz - uz * hx + ux * hw],
  ];
}

/** Coarse occupancy raster over a rectangle (0 = free). */
class Grid {
  readonly nx: number;
  readonly nz: number;
  readonly v: Uint16Array;
  constructor(
    readonly x0: number,
    readonly z0: number,
    x1: number,
    z1: number,
    readonly cell: number,
  ) {
    this.nx = Math.ceil((x1 - x0) / cell);
    this.nz = Math.ceil((z1 - z0) / cell);
    this.v = new Uint16Array(this.nx * this.nz);
  }
  idx(x: number, z: number) {
    const i = Math.floor((x - this.x0) / this.cell);
    const j = Math.floor((z - this.z0) / this.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i;
  }
  get(x: number, z: number) {
    const k = this.idx(x, z);
    return k < 0 ? 0 : this.v[k];
  }
  disc(x: number, z: number, r: number, val = 1) {
    const c = this.cell;
    for (let zz = z - r; zz <= z + r + c * 0.5; zz += c)
      for (let xx = x - r; xx <= x + r + c * 0.5; xx += c) {
        if ((xx - x) ** 2 + (zz - z) ** 2 > (r + c * 0.5) ** 2) continue;
        const k = this.idx(xx, zz);
        if (k >= 0) this.v[k] = val;
      }
  }
  line(pts: P2[], r: number, val = 1) {
    for (const p of resample(pts, Math.max(4, this.cell * 0.7))) this.disc(p[0], p[1], r, val);
  }
  poly(poly: P2[], val = 1) {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const [x, z] of poly) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    for (let z = z0; z <= z1; z += this.cell * 0.5)
      for (let x = x0; x <= x1; x += this.cell * 0.5)
        if (inPoly(x, z, poly)) {
          const k = this.idx(x, z);
          if (k >= 0) this.v[k] = val;
        }
  }
}

function inPoly(x: number, z: number, poly: P2[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Distance raster: min distance to stamped polylines (meters, capped at `cap`). */
class DistField {
  private g: Grid;
  private d: Float32Array;
  constructor(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    cell: number,
    private cap: number,
  ) {
    this.g = new Grid(x0, z0, x1, z1, cell);
    this.d = new Float32Array(this.g.nx * this.g.nz).fill(cap);
  }
  stamp(pts: P2[], extra = 0) {
    const c = this.g.cell;
    const reach = this.cap;
    for (const [px, pz] of resample(pts, c * 0.5)) {
      const i0 = Math.floor((px - reach - this.g.x0) / c);
      const i1 = Math.floor((px + reach - this.g.x0) / c);
      const j0 = Math.floor((pz - reach - this.g.z0) / c);
      const j1 = Math.floor((pz + reach - this.g.z0) / c);
      for (let j = Math.max(0, j0); j <= Math.min(this.g.nz - 1, j1); j++)
        for (let i = Math.max(0, i0); i <= Math.min(this.g.nx - 1, i1); i++) {
          const cx = this.g.x0 + (i + 0.5) * c;
          const cz = this.g.z0 + (j + 0.5) * c;
          const dd = Math.max(0, Math.hypot(cx - px, cz - pz) - extra);
          const k = j * this.g.nx + i;
          if (dd < this.d[k]) this.d[k] = dd;
        }
    }
  }
  at(x: number, z: number) {
    const k = this.g.idx(x, z);
    return k < 0 ? this.cap : this.d[k];
  }
}

/** Sine-generated meander (the shape real rivers and tidal creeks take). Angles from +x toward +z. */
function meander(start: P2, heading: number, length: number, R: Rnd, o: { step: number; amp: number; wl: number; wander?: number; seed: number; stop?: (x: number, z: number, s: number) => boolean }): P2[] {
  const pts: P2[] = [start];
  let x = start[0];
  let z = start[1];
  let ph = R() * TAU;
  for (let s = o.step; s <= length; s += o.step) {
    const wl = o.wl * (0.7 + 0.6 * noise2(s / (o.wl * 2.7), 1.3, o.seed));
    const amp = o.amp * (0.55 + 0.9 * noise2(s / (o.wl * 3.3), 4.7, o.seed + 1));
    ph += (TAU * o.step) / wl;
    const h = heading + amp * Math.sin(ph) + (o.wander ?? 0) * (fbm2(s / (o.wl * 4), 8.1, o.seed + 2, 2) - 0.5) * 2;
    x += Math.cos(h) * o.step;
    z += Math.sin(h) * o.step;
    if (o.stop?.(x, z, s)) break;
    pts.push([x, z]);
  }
  return pts;
}

/* ========================================================================= 1. cumulus */

/**
 * A cumulus drawn like a stipple illustration: a low body, 3–5 domes along the length and two levels
 * of cauliflower turrets (ellipsoids, unioned and roughened with 3D noise). Points crowd the lit
 * surface of every lobe so the billows read as crisp domes, the base is a flat shadowed sheet, and a
 * sparse interior keeps it volumetric when the camera flies through (points bloom and rush past).
 */
export function buildCloud(seed: number, opts: { length?: number; width?: number; height?: number } = {}): SceneGeo {
  const len = opts.length ?? 900;
  const wid = opts.width ?? 600;
  const hgt = opts.height ?? 260;
  const R = rng(0x9e3779b1 ^ Math.imul(seed + 1, 7919));
  const base = -hgt / 2;

  // Ellipsoids [cx, cy, cz, rx, ry, rz].
  const blobs: number[][] = [];
  const add = (b: number[]) => (blobs.push(b), b);
  add([0, base + hgt * 0.14, 0, wid * 0.46, hgt * 0.3, len * 0.48]);
  const nT = 3 + Math.floor(R() * 3);
  const domes: number[][] = [];
  for (let i = 0; i < nT; i++) {
    const t = (i + 0.5) / nT;
    const mid = 1 - Math.abs(t - 0.5) * 1.5;
    const ry = hgt * (0.27 + 0.2 * mid) * (0.88 + 0.24 * R());
    domes.push(add([(R() - 0.5) * wid * 0.3, base + ry * 0.82, (t - 0.5) * len * 0.8 + (R() - 0.5) * len * 0.05, wid * (0.24 + 0.12 * R()), ry, len * (0.55 / nT + 0.05 * R())]));
  }
  const sprout = (b: number[], k: number, sMin: number, sMax: number, elMin: number) => {
    const out: number[][] = [];
    for (let j = 0; j < k; j++) {
      const th = R() * TAU;
      const el = elMin + R() * (Math.PI / 2 - elMin);
      const rr = sMin + R() * (sMax - sMin);
      out.push(add([b[0] + Math.cos(th) * Math.cos(el) * b[3] * 0.72, b[1] + Math.sin(el) * b[4] * 0.72, b[2] + Math.sin(th) * Math.cos(el) * b[5] * 0.72, b[3] * rr, b[4] * rr, b[5] * rr]));
    }
    return out;
  };
  for (const d of domes) for (const t of sprout(d, 2 + Math.floor(R() * 3), 0.4, 0.58, 0.35)) sprout(t, 1 + Math.floor(R() * 2), 0.45, 0.62, 0.55);
  for (let j = 0; j < 4; j++) {
    const s = j % 2 ? -1 : 1;
    add([s * wid * (0.26 + 0.1 * R()), base + hgt * 0.12, (R() - 0.5) * len * 0.7, wid * (0.16 + 0.08 * R()), hgt * (0.2 + 0.08 * R()), len * (0.12 + 0.06 * R())]);
  }

  // Union field: 1 at a lobe centre, 0 on its surface, −9 outside every lobe (optionally ignoring one).
  // Flat arrays + a bounding-box reject keep this cheap (13 clouds are built at page load).
  const nb = blobs.length;
  const B = new Float64Array(nb * 6);
  blobs.forEach((b, i) => B.set(b, i * 6));
  const field = (x: number, y: number, z: number, skip = -1) => {
    let f = -9;
    for (let i = 0, o = 0; i < nb; i++, o += 6) {
      const dx = x - B[o];
      if (dx > B[o + 3] || dx < -B[o + 3] || i === skip) continue;
      const dy = y - B[o + 1];
      if (dy > B[o + 4] || dy < -B[o + 4]) continue;
      const dz = z - B[o + 2];
      if (dz > B[o + 5] || dz < -B[o + 5]) continue;
      const ex = dx / B[o + 3];
      const ey = dy / B[o + 4];
      const ez = dz / B[o + 5];
      const v = 1 - (ex * ex + ey * ey + ez * ez);
      if (v > f) f = v;
    }
    return f;
  };
  const floorAt = (x: number, z: number) => base + hgt * 0.025 * (noise2(x / 160, z / 160, seed + 9) - 0.5);
  // sun high and slightly toward −z (the side the camera approaches from)
  const Lx = 0.33;
  const Ly = 0.83;
  const Lz = -0.45;
  const ns = Math.min(len, wid, hgt * 1.8) * 0.13;
  const target = Math.round(Math.min(25000, Math.max(9000, 20000 * Math.sqrt((len * wid * hgt) / (900 * 600 * 260)))));
  const P = new Points();
  // Sample each lobe's skin in proportion to how much of it is exposed (not buried in a neighbour).
  const exposed = blobs.map((b, bi) => {
    let n = 0;
    for (let k = 0; k < 40; k++) {
      const uy = R() * 2 - 1;
      const th = R() * TAU;
      const rr = Math.sqrt(1 - uy * uy);
      const y = b[1] + b[4] * uy;
      if (y > base && field(b[0] + b[3] * rr * Math.cos(th), y, b[2] + b[5] * rr * Math.sin(th), bi) <= 0.1) n++;
    }
    return n / 40;
  });
  const area = blobs.map((b, i) => (b[3] * b[4] + b[4] * b[5] + b[3] * b[5]) * (0.04 + exposed[i]));
  const total = area.reduce((s, a) => s + a, 0);
  const pick = () => {
    let r = R() * total;
    for (let i = 0; i < area.length; i++) if ((r -= area[i]) <= 0) return i;
    return area.length - 1;
  };
  /**
   * A point on (or just under / just outside) a lobe's roughened skin, with its light term. With
   * `shade`, unlit directions are thinned out first (cheap), which is what gives the stipple its form.
   */
  const surface = (depth: number, shade: boolean): [number, number, number, number] | null => {
    const bi = pick();
    const b = blobs[bi];
    const uy = R() * 2 - 1;
    const th = R() * TAU;
    const rr = Math.sqrt(1 - uy * uy);
    const ux = rr * Math.cos(th);
    const uz = rr * Math.sin(th);
    let nx = ux / b[3];
    let ny = uy / b[4];
    let nzz = uz / b[5];
    const nl = Math.hypot(nx, ny, nzz);
    nx /= nl;
    ny /= nl;
    nzz /= nl;
    const lam = Math.max(0, nx * Lx + ny * Ly + nzz * Lz);
    if (shade && R() > 0.28 + 0.72 * lam) return null;
    let x = b[0] + b[3] * ux * (1 - depth);
    let y = b[1] + b[4] * uy * (1 - depth);
    let z = b[2] + b[5] * uz * (1 - depth);
    const bump = (fbm3(x / ns, y / ns, z / ns, seed, 2) - 0.5) * ns * 1.7;
    x += nx * bump;
    y += ny * bump;
    z += nzz * bump;
    if (y < floorAt(x, z) || field(x, y, z, bi) > 0.1) return null; // below the base, or buried in another lobe
    return [x, y, z, lam];
  };

  // 1. the lit skin of every lobe (most of the points: it is what draws the cauliflower)
  let guard = 0;
  const nShell = Math.round(target * 0.62);
  while (P.count < nShell && guard++ < nShell * 20) {
    const depth = 0.1 * R() * R();
    const s = surface(depth, true);
    if (!s) continue;
    P.add([s[0], s[1], s[2]], 1.8 + 4.2 * Math.pow(R(), 1.4), (0.4 + 0.22 * R()) * (0.26 + 0.74 * s[3]) * (1 - 3 * depth));
  }
  // 2. a sparse, softer interior so flying through still has volume
  const nIn = P.count + Math.round(target * 0.22);
  guard = 0;
  while (P.count < nIn && guard++ < target * 20) {
    const x = (R() * 2 - 1) * wid * 0.55;
    const z = (R() * 2 - 1) * len * 0.56;
    const y = base + R() * hgt * 1.15;
    if (y < floorAt(x, z) || field(x, y, z) < 0.12) continue;
    P.add([x, y, z], 3.5 + 4.5 * R(), (0.14 + 0.12 * R()) * (0.55 + 0.45 * smooth(base, base + hgt, y)));
  }
  // 3. the flat, shadowed base
  const nBase = P.count + Math.round(target * 0.12);
  guard = 0;
  while (P.count < nBase && guard++ < target * 20) {
    const x = (R() * 2 - 1) * wid * 0.55;
    const z = (R() * 2 - 1) * len * 0.56;
    const y = floorAt(x, z) + R() * hgt * 0.03;
    if (field(x, y, z) < 0.05) continue;
    P.add([x, y, z], 2 + 3 * R(), 0.2 + 0.14 * R());
  }
  // 4. loose wisps just outside the skin
  guard = 0;
  while (P.count < target && guard++ < target * 20) {
    const s = surface(-0.03 - 0.1 * R(), false);
    if (!s) continue;
    P.add([s[0], s[1], s[2]], 3 + 5 * R(), (0.07 + 0.09 * R()) * (0.4 + 0.6 * s[3]));
  }
  return { points: [P.build()], anchors: { center: [0, 0, 0], base: [0, base, 0] } };
}

/* ======================================================================= 2. cloud deck */

/**
 * A broken stratocumulus deck seen from jet altitude: billow cells (stippled domes, tops around y = 0)
 * separated by gaps, a large-scale variation from overcast to scattered, thinning out toward the rim.
 */
export function buildCloudDeck(seed: number, opts: { size?: number } = {}): SceneGeo {
  const size = opts.size ?? 30000;
  const half = size / 2;
  const R = rng(0x85ebca6b ^ Math.imul(seed + 3, 104729));
  const k = Math.sqrt(size / 30000);
  const P = new Points();
  const T = -0.35;
  const cover = (x: number, z: number) => 0.6 * nz2(x / 7000, z / 7000, seed, 3) + 0.55 * nz2(x / 1250, z / 1250, seed + 5, 4);
  const target = 38000;
  let guard = 0;
  while (P.count < target && guard++ < target * 30) {
    const r = half * Math.sqrt(R());
    const a = R() * TAU;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const c = cover(x, z);
    if (c < T) continue;
    const w = smooth(T, T + 1.3, c);
    if (R() > 0.22 + 0.78 * w) continue;
    const rim = smooth(half, half * 0.6, r);
    if (R() > 0.15 + 0.85 * rim) continue;
    const top = -60 + 130 * smooth(T, T + 1.9, c) + 30 * (noise2(x / 280, z / 280, seed + 3) - 0.5);
    const dep = Math.pow(R(), 2.6);
    const y = top - 170 * dep;
    const alpha = (0.2 + 0.4 * R()) * (0.4 + 0.6 * smooth(T, T + 0.9, c)) * (1 - 0.55 * dep) * (0.3 + 0.7 * rim);
    P.add([x, y, z], (26 + 70 * R() * R()) * k, alpha);
  }
  return { points: [P.build()], anchors: { center: [0, 0, 0] } };
}

/* ===================================================================== land painting */

interface LandOpts {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Road-grid rotation (radians). */
  theta: number;
  /** Road spacing range (m). */
  spacing: [number, number];
  /** Parcel side range (m). */
  parcel: [number, number];
  /** May anything be drawn here? */
  free: (x: number, z: number) => boolean;
  /** Distance to features parcels must keep clear of (rivers, highways). */
  avoid?: DistField;
  clearance?: number;
  /** Land-use bias: >0 more forest, <0 more farmland. */
  forest?: number;
  rowsProb?: number;
}

type Quad = [P2, P2, P2, P2];

function bilin(q: Quad, s: number, t: number): P2 {
  const [a, b, c, d] = q;
  return [(1 - s) * (1 - t) * a[0] + s * (1 - t) * b[0] + s * t * c[0] + (1 - s) * t * d[0], (1 - s) * (1 - t) * a[1] + s * (1 - t) * b[1] + s * t * c[1] + (1 - s) * t * d[1]];
}

const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Shrinks a convex quad toward its centre by `d` meters per edge. */
function inset(q: Quad, d: number): Quad {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cz = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  return q.map(([x, z]) => {
    const dx = cx - x;
    const dz = cz - z;
    const l = Math.hypot(dx, dz) || 1;
    const m = Math.min(l * 0.45, d * Math.SQRT2);
    return [x + (dx / l) * m, z + (dz / l) * m] as P2;
  }) as Quad;
}

/**
 * Fills a region with north-Florida land use on a (slightly rotated) road grid: county roads, fields
 * (some with crop rows or a center-pivot circle), planted pine (row texture), natural forest
 * (stipple), clear-cuts and pasture. Returns the road polylines it drew.
 */
function paintLand(L: Lines, P: Points, R: Rnd, seed: number, fade: Fade, o: LandOpts): P2[][] {
  const cs = Math.cos(o.theta);
  const sn = Math.sin(o.theta);
  const toW = (u: number, v: number): P2 => [u * cs - v * sn, u * sn + v * cs];
  const toU = (x: number, z: number): P2 => [x * cs + z * sn, -x * sn + z * cs];
  const corners = [toU(o.x0, o.z0), toU(o.x1, o.z0), toU(o.x1, o.z1), toU(o.x0, o.z1)];
  const u0 = Math.min(...corners.map((c) => c[0]));
  const u1 = Math.max(...corners.map((c) => c[0]));
  const v0 = Math.min(...corners.map((c) => c[1]));
  const v1 = Math.max(...corners.map((c) => c[1]));
  const lines = (a: number, b: number) => {
    const out: number[] = [a - R() * o.spacing[0]];
    while (out[out.length - 1] < b) out.push(out[out.length - 1] + lerp(o.spacing[0], o.spacing[1], R()));
    return out;
  };
  const us = lines(u0, u1);
  const vs = lines(v0, v1);
  const I: P2[][] = us.map((u) => vs.map((v) => toW(u + (R() - 0.5) * 220, v + (R() - 0.5) * 220)));
  const inBox = (p: P2) => p[0] >= o.x0 - 50 && p[0] <= o.x1 + 50 && p[1] >= o.z0 - 50 && p[1] <= o.z1 + 50;
  const ok = (x: number, z: number) => x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1 && o.free(x, z);
  const roads: P2[][] = [];
  const clear = o.clearance ?? 0;
  const avoided = (x: number, z: number) => !!o.avoid && o.avoid.at(x, z) < clear;

  // county roads (some grid edges missing → bigger tracts)
  for (let i = 0; i < us.length; i++)
    for (let j = 0; j < vs.length; j++) {
      const a = I[i][j];
      for (const [b, keep] of [
        [i + 1 < us.length ? I[i + 1][j] : null, 0.78],
        [j + 1 < vs.length ? I[i][j + 1] : null, 0.86],
      ] as [P2 | null, number][]) {
        if (!b || R() > keep || (!inBox(a) && !inBox(b))) continue;
        const pts: P2[] = [a];
        // gentle bow on some roads
        const bow = R() < 0.3 ? (R() - 0.5) * 160 : 0;
        const nx = -(b[1] - a[1]) / (dist(a, b) || 1);
        const nzv = (b[0] - a[0]) / (dist(a, b) || 1);
        for (let t = 0.1; t < 0.95; t += 0.1) {
          const w = Math.sin(Math.PI * t) * bow;
          pts.push([lerp(a[0], b[0], t) + nx * w, lerp(a[1], b[1], t) + nzv * w]);
        }
        pts.push(b);
        const road = resample(pts, 240);
        let run: P2[] = [];
        for (const p of road) {
          if (ok(p[0], p[1])) run.push(p);
          else {
            if (run.length > 1) roads.push(run);
            run = [];
          }
        }
        if (run.length > 1) roads.push(run);
      }
    }
  for (const r of roads) gpoly(L, r, 0.34, fade);

  // Parcels inside each block. Seen from 13,500 ft north Florida is mostly dark pine: forest is
  // the default (sparse stipple, no outline); fields, clear-cuts and plantations are the accents,
  // clustered by a slow land-use field (farm country vs timber country).
  const rowsProb = o.rowsProb ?? 0.3;
  for (let i = 0; i + 1 < us.length; i++)
    for (let j = 0; j + 1 < vs.length; j++) {
      const q: Quad = [I[i][j], I[i + 1][j], I[i + 1][j + 1], I[i][j + 1]];
      if (!q.some(inBox)) continue;
      const ls = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
      const lt = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
      const leaves: [number, number, number, number][] = [];
      const split = (s0: number, s1: number, t0: number, t1: number, depth: number) => {
        const ws = (s1 - s0) * ls;
        const wt = (t1 - t0) * lt;
        const big = Math.max(ws, wt);
        if (depth > 7 || big < o.parcel[0] * 1.6 || (big < o.parcel[1] && R() < 0.45)) {
          leaves.push([s0, s1, t0, t1]);
          return;
        }
        const f = 0.32 + R() * 0.36;
        if (ws >= wt) {
          const m = lerp(s0, s1, f);
          split(s0, m, t0, t1, depth + 1);
          split(m, s1, t0, t1, depth + 1);
        } else {
          const m = lerp(t0, t1, f);
          split(s0, s1, t0, m, depth + 1);
          split(s0, s1, m, t1, depth + 1);
        }
      };
      split(0, 1, 0, 1, 0);
      for (const [s0, s1, t0, t1] of leaves) {
        const raw: Quad = [bilin(q, s0, t0), bilin(q, s1, t0), bilin(q, s1, t1), bilin(q, s0, t1)];
        const pq = inset(raw, 16 + R() * 8);
        const c = bilin(pq, 0.5, 0.5);
        const probes = [...pq, c, bilin(pq, 0.5, 0), bilin(pq, 1, 0.5), bilin(pq, 0.5, 1), bilin(pq, 0, 0.5)];
        if (!probes.every((p) => ok(p[0], p[1]))) continue;
        const a = dist(pq[0], pq[1]);
        const b = dist(pq[0], pq[3]);
        if (a < 60 || b < 60) continue;
        const near = probes.some((p) => avoided(p[0], p[1]));
        const lu = nz2(c[0] / 9000, c[1] / 9000, seed + 11, 3) + (o.forest ?? 0);
        const farm = smooth(0.1, -0.9, lu); // 1 in farm country, 0 in timber country
        const r = R();
        const pField = near ? 0 : 0.05 + 0.5 * farm;
        const pPast = near ? 0 : 0.03 + 0.12 * farm;
        const pCut = near ? 0 : 0.09 * (1 - farm);
        const pPine = near ? 0 : 0.12 + 0.14 * (1 - farm) - 0.08 * farm;
        const rows = (spacing: number, alpha: number, maxN: number, along: boolean) => {
          const span = along ? b : a;
          const n = Math.min(maxN, Math.floor(span / spacing));
          for (let kk = 1; kk < n; kk++) {
            const t = kk / n;
            gpoly(L, [along ? bilin(pq, 0, t) : bilin(pq, t, 0), along ? bilin(pq, 1, t) : bilin(pq, t, 1)], alpha, fade);
          }
        };
        if (r < pField) {
          // field: outline, some with crop rows, square ones sometimes under a center pivot
          gpoly(L, pq, 0.26 + 0.12 * R(), fade, 0, true);
          const sq = Math.min(a, b) / Math.max(a, b);
          if (sq > 0.72 && Math.min(a, b) > 280 && R() < 0.3) {
            const rr = Math.min(a, b) * 0.47;
            gpoly(L, garc(c[0], c[1], rr, 0, TAU, 40), 0.34, fade, 0);
            gpoly(L, garc(c[0], c[1], rr * 0.6, 0, TAU, 40), 0.08, fade, 0);
            const ang = R() * TAU;
            gpoly(L, [c, [c[0] + Math.cos(ang) * rr, c[1] + Math.sin(ang) * rr]], 0.26, fade);
          } else if (R() < rowsProb) rows(34 + R() * 16, 0.06 + 0.03 * R(), 14, a >= b);
        } else if (r < pField + pPast) {
          // pasture: faint outline + shade trees
          gpoly(L, pq, 0.18, fade, 0, true);
          const n = 2 + Math.floor(R() * 5);
          for (let kk = 0; kk < n; kk++) {
            const p = bilin(pq, 0.1 + 0.8 * R(), 0.1 + 0.8 * R());
            P.add([p[0], 0, p[1]], 8 + 5 * R(), 0.26 * fade(p[0], p[1]));
          }
        } else if (r < pField + pPast + pCut) {
          // fresh clear-cut: the brightest thing in timber country, with slash rows
          gpoly(L, pq, 0.3, fade, 0, true);
          rows(70, 0.05, 9, R() < 0.5);
          for (let kk = 0; kk < 3; kk++) {
            const p = bilin(pq, R(), R());
            P.add([p[0], 0, p[1]], 9, 0.24 * fade(p[0], p[1]));
          }
        } else if (r < pField + pPast + pCut + pPine) {
          // planted pine: firebreak outline + faint row texture
          gdash(L, [...pq, pq[0]], 120, 30, 0.13, fade);
          rows(58, 0.045, 12, R() < 0.5);
        } else {
          // natural forest (the default): sparse, clumpy stipple
          const n = Math.floor((a * b) / 26000);
          for (let kk = 0; kk < n; kk++) {
            const p = bilin(pq, R(), R());
            if (nz2(p[0] / 300, p[1] / 300, seed + 17, 2) < -0.5 && R() < 0.75) continue;
            P.add([p[0], 0, p[1]], 10 + 8 * R(), (0.12 + 0.16 * R()) * fade(p[0], p[1]));
          }
        }
      }
    }
  return roads;
}

/** A small town: a street grid, building dots along the streets, a water tower and a few big roofs. */
function town(L: Lines, P: Points, R: Rnd, fade: Fade, c: P2, theta: number, blocks: number, ok: (x: number, z: number) => boolean, occ?: Grid) {
  const sp = 105 + R() * 25;
  const cs = Math.cos(theta);
  const sn = Math.sin(theta);
  const w = (u: number, v: number): P2 => [c[0] + u * cs - v * sn, c[1] + u * sn + v * cs];
  const h = (blocks * sp) / 2;
  for (let k = 0; k <= blocks; k++) {
    const t = -h + k * sp;
    const main = k === Math.floor(blocks / 2);
    const extA = main ? h + 380 : h * (0.7 + 0.3 * R());
    const extB = main ? h + 380 : h * (0.7 + 0.3 * R());
    clipLine(L, w(t, -extA), w(t, extB), ok, main ? 0.5 : 0.3, fade);
    clipLine(L, w(-extA, t), w(extB, t), ok, main ? 0.5 : 0.3, fade);
  }
  for (let i = 0; i < blocks; i++)
    for (let j = 0; j < blocks; j++) {
      const core = 1 - Math.hypot(i - blocks / 2 + 0.5, j - blocks / 2 + 0.5) / (blocks * 0.75);
      if (core < 0.05) continue;
      const u0 = -h + i * sp;
      const v0 = -h + j * sp;
      for (let e = 0; e < 4; e++)
        for (let s = 18; s < sp - 12; s += 22) {
          if (R() > 0.35 + 0.55 * core) continue;
          const [uu, vv] = e === 0 ? [u0 + s, v0 + 14] : e === 1 ? [u0 + sp - 14, v0 + s] : e === 2 ? [u0 + s, v0 + sp - 14] : [u0 + 14, v0 + s];
          const p = w(uu, vv);
          if (!ok(p[0], p[1])) continue;
          P.add([p[0], 0, p[1]], 7 + 5 * R(), (0.28 + 0.3 * R() * core) * fade(p[0], p[1]));
        }
    }
  // a few big roofs (school, warehouse) and the water tower
  for (let k = 0; k < 3; k++) {
    const p = w((R() - 0.5) * h * 1.6, (R() - 0.5) * h * 1.6);
    if (!ok(p[0], p[1])) continue;
    gpoly(L, grect(p[0], p[1], 40 + R() * 50, 24 + R() * 26, theta), 0.42, fade, 0, true);
  }
  const wt = w(h * 0.35, -h * 0.4);
  gpoly(L, garc(wt[0], wt[1], 9, 0, TAU, 3), 0.55, fade);
  P.add([wt[0], 0, wt[1]], 6, 0.5 * fade(wt[0], wt[1]));
  occ?.disc(c[0], c[1], h * 1.25, 1);
}

/* ======================================================================== 4. farmland */

/**
 * Generic north-Florida country for cruising over: county-road grid with a couple of curving
 * highways, fields / planted pine / forest / pasture parcels, a meandering river with its swamp,
 * creeks, small towns, lakes, cypress domes and a power line. Fades out toward the tile edges.
 */
export function buildFarmland(seed: number, opts: { size?: number } = {}): SceneGeo {
  const size = opts.size ?? 40000;
  const half = size / 2;
  const R = rng(Math.imul(seed + 7, 0x2c1b3c6d) ^ 0x51ed27);
  const L = new Lines();
  const P = new Points();
  const fw = Math.min(2000, size * 0.1);
  const fade: Fade = (x, z) => smooth(0, fw, half - Math.abs(x)) * smooth(0, fw, half - Math.abs(z));
  const inside = (x: number, z: number) => Math.abs(x) < half && Math.abs(z) < half;
  const occ = new Grid(-half, -half, half, half, 60);
  const avoid = new DistField(-half, -half, half, half, 50, 700);

  // ---- river: crosses the tile, with banks, a swamp corridor and a few creeks
  const side = R() < 0.5;
  const start: P2 = side ? [-half * 1.08, (R() - 0.5) * size * 0.5] : [(R() - 0.5) * size * 0.5, -half * 1.08];
  const heading = side ? (R() - 0.5) * 0.5 : Math.PI / 2 + (R() - 0.5) * 0.5;
  const river = meander(start, heading, size * 2.2, R, { step: 30, amp: 0.95, wl: 1900, wander: 0.5, seed: seed + 3, stop: (x, z) => Math.abs(x) > half * 1.1 || Math.abs(z) > half * 1.1 });
  const rlen = river.length;
  const rhw = (i: number) => 24 + 22 * (i / rlen);
  const left = offsetPoly(river, 1).map((p, i) => {
    const dx = p[0] - river[i][0];
    const dz = p[1] - river[i][1];
    return [river[i][0] + dx * rhw(i), river[i][1] + dz * rhw(i)] as P2;
  });
  const right = left.map((p, i) => [2 * river[i][0] - p[0], 2 * river[i][1] - p[1]] as P2);
  gpoly(L, left, 0.62, fade);
  gpoly(L, right, 0.62, fade);
  avoid.stamp(river, 40);
  // swamp hardwoods along the river
  for (let i = 0; i < rlen; i += 1) {
    const [x, z] = river[i];
    const nx = left[i][0] - x;
    const nzv = left[i][1] - z;
    const l = Math.hypot(nx, nzv) || 1;
    for (let k = 0; k < 3; k++) {
      const sgn = R() < 0.5 ? -1 : 1;
      const d = rhw(i) + 30 + Math.pow(R(), 1.6) * 520;
      const px = x + (nx / l) * d * sgn + (R() - 0.5) * 30;
      const pz = z + (nzv / l) * d * sgn + (R() - 0.5) * 30;
      if (!inside(px, pz) || R() > 0.75) continue;
      P.add([px, 0, pz], 9 + 6 * R(), (0.16 + 0.2 * R()) * fade(px, pz));
    }
  }
  // tributary creeks
  const nCreeks = Math.round((size / 40000) * 7);
  for (let c = 0; c < nCreeks; c++) {
    const i = Math.floor((0.1 + 0.8 * R()) * rlen);
    const [x, z] = river[i];
    const sgn = R() < 0.5 ? -1 : 1;
    const nx = (left[i][0] - x) * sgn;
    const nzv = (left[i][1] - z) * sgn;
    const h0 = Math.atan2(nzv, nx) + (R() - 0.5) * 0.8;
    const cr = meander([x + Math.cos(h0) * rhw(i), z + Math.sin(h0) * rhw(i)], h0, 2500 + R() * 4500, R, { step: 25, amp: 0.8, wl: 520, wander: 0.9, seed: seed + 40 + c, stop: (px, pz) => !inside(px, pz) });
    gpoly(L, cr, (i2, n) => 0.34 * (1 - (0.6 * i2) / n), fade);
    avoid.stamp(cr, 10);
    for (const p of resample(cr, 45)) {
      if (R() < 0.5) continue;
      const q: P2 = [p[0] + (R() - 0.5) * 220, p[1] + (R() - 0.5) * 220];
      P.add([q[0], 0, q[1]], 9 + 5 * R(), (0.14 + 0.16 * R()) * fade(q[0], q[1]));
    }
  }

  // ---- highways: long gentle curves across the tile (one divided)
  const nHwy = size > 20000 ? 2 : 1;
  for (let h = 0; h < nHwy; h++) {
    const ang = (h === 0 ? 0.35 : 1.75) + (R() - 0.5) * 0.6;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const off = (R() - 0.5) * size * 0.4;
    const ctrl: P2[] = [];
    for (let t = -0.75; t <= 0.751; t += 0.25) ctrl.push([dx * t * size * 1.05 - dz * (off + (R() - 0.5) * 1400), dz * t * size * 1.05 + dx * (off + (R() - 0.5) * 1400)]);
    const path = resample(catmull(ctrl, 16), 90);
    if (h === 0) {
      gpoly(L, offsetPoly(path, 11), 0.66, fade);
      gpoly(L, offsetPoly(path, -11), 0.66, fade);
    } else gpoly(L, path, 0.6, fade);
    avoid.stamp(path, 30);
  }

  // ---- lakes and cypress domes (claim their ground before the parcels)
  const nLakes = Math.max(1, Math.round((size * size) / 1.7e8));
  for (let k = 0; k < nLakes; k++) {
    const cx = (R() - 0.5) * size * 0.85;
    const cz = (R() - 0.5) * size * 0.85;
    const rr = 130 + R() * 300;
    if (avoid.at(cx, cz) < rr + 120) continue;
    const ring = (s: number) => {
      const pts: P2[] = [];
      for (let i = 0; i <= 56; i++) {
        const a = (i / 56) * TAU;
        const m = 1 + 0.32 * (fbm2(Math.cos(a) * 1.4 + k * 7, Math.sin(a) * 1.4, seed + 60, 3) - 0.5) * 2;
        pts.push([cx + Math.cos(a) * rr * m * s, cz + Math.sin(a) * rr * m * s * 0.8]);
      }
      return pts;
    };
    gpoly(L, ring(1), 0.5, fade);
    gpoly(L, ring(0.84), 0.16, fade);
    gpoly(L, ring(0.66), 0.08, fade);
    avoid.stamp(ring(1), 50);
  }
  const nDomes = Math.round((size * size) / 4.5e7);
  for (let k = 0; k < nDomes; k++) {
    const cx = (R() - 0.5) * size * 0.92;
    const cz = (R() - 0.5) * size * 0.92;
    const rr = 45 + R() * 75;
    if (avoid.at(cx, cz) < rr + 40) continue;
    const n = Math.round((rr * rr) / 260);
    for (let i = 0; i < n; i++) {
      const a = R() * TAU;
      const d = rr * Math.sqrt(R());
      const px = cx + Math.cos(a) * d;
      const pz = cz + Math.sin(a) * d * 0.85;
      P.add([px, 0, pz], 7 + 5 * R(), (0.18 + 0.2 * R()) * fade(px, pz));
    }
    avoid.stamp([[cx, cz], [cx + 1, cz]], rr + 30);
  }

  // ---- towns at a few crossroads
  const theta = (R() - 0.5) * 0.24;
  const nTowns = Math.max(1, Math.round((size * size) / 3.6e8));
  for (let k = 0; k < nTowns; k++) {
    const c: P2 = [(R() - 0.5) * size * 0.7, (R() - 0.5) * size * 0.7];
    if (avoid.at(c[0], c[1]) < 500) continue;
    town(L, P, R, fade, c, theta, 4 + Math.floor(R() * 3), (x, z) => inside(x, z) && avoid.at(x, z) > 60, occ);
  }

  // ---- the grid of county roads and parcels
  paintLand(L, P, R, seed, fade, {
    x0: -half,
    z0: -half,
    x1: half,
    z1: half,
    theta,
    spacing: [1700, 3300],
    parcel: [220, 820],
    free: (x, z) => !occ.get(x, z),
    avoid,
    clearance: 70,
  });

  // ---- a transmission line on its cleared corridor
  {
    const ang = R() * Math.PI;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const o = (R() - 0.5) * size * 0.5;
    let prev: Vec3 | null = null;
    for (let t = -half * 1.4; t <= half * 1.4; t += 360) {
      const x = dx * t - dz * o;
      const z = dz * t + dx * o;
      if (!inside(x, z)) {
        prev = null;
        continue;
      }
      const f = fade(x, z);
      const top: Vec3 = [x, 28, z];
      P.add(top, 6, 0.55 * f);
      L.seg([x, 0, z], top, [0.1 * f, 0.3 * f]);
      if (prev) L.seg(prev, top, 0.16 * f);
      prev = top;
    }
  }

  return { lines: [L.build()], points: [P.build()], anchors: { center: [0, 0, 0] } };
}

/* =========================================================================== 3. coast */

// Real geography mapped to the local frame: x = (lon + 81.4612)·95 810 + 1000, z = −(lat − 30.6118)·110 850 − 1500.
// Shorelines are listed north → south as [x, z] (z increasing) so each one is a function x(z).
/** Amelia Island, Atlantic beach. */
const AM_E: P2[] = [[3100, -12450], [3700, -12380], [4200, -12150], [4516, -11831], [4373, -10169], [4085, -8506], [4037, -5734], [3941, -3517], [3798, -1300], [3606, 917], [3367, 3134], [3127, 5351], [2840, 7568], [2560, 8700], [2330, 9250]];
/** Amelia Island, river / marsh shore. */
const AM_W: P2[] = [[3100, -12450], [2500, -12300], [2050, -12000], [1750, -11500], [1350, -10700], [950, -9900], [700, -9000], [636, -8029], [430, -7100], [150, -6200], [-120, -5200], [-330, -4300], [-430, -3500], [-470, -2500], [-420, -1300], [-250, 0], [-50, 1000], [500, 3100], [1250, 5300], [1850, 7500], [2150, 8700], [2330, 9250]];
/** Cumberland Island (Georgia), beach and sound shore. */
const CU_E: P2[] = [[5850, -22600], [5600, -19500], [5350, -17000], [5150, -15200], [4950, -14200], [4650, -13700]];
const CU_W: P2[] = [[2450, -22600], [2700, -20000], [3100, -17500], [3600, -15600], [4100, -14300], [4650, -13700]];
/** Mainland shore: Georgia along Cumberland Sound, then the west edge of the Amelia marshes. */
const MAIN: P2[] = [[-1350, -22600], [-1550, -21300], [-1300, -20600], [-1450, -18800], [-1250, -17200], [-1500, -15600], [-1650, -14600], [-2500, -13700], [-3600, -13000], [-4250, -12100], [-4150, -10200], [-4500, -8100], [-4300, -6100], [-4600, -4250], [-4800, -2100], [-4700, 0], [-4400, 2000], [-4100, 4000], [-3700, 6000], [-3300, 8000], [-3050, 10600]];
/** Amelia River / ICW channel centre (hugs the island's waterfront north of z ≈ −6400). */
const RIV: P2[] = [[1700, -13300], [1550, -12000], [1350, -11500], [1000, -10700], [620, -9900], [400, -9000], [360, -8029], [150, -7100], [-250, -6200], [-900, -5200], [-1650, -4300], [-2100, -3400], [-2300, -2300], [-2150, -1000], [-1900, 300], [-1500, 1600], [-1150, 3000], [-650, 4600], [0, 6200], [650, 7800], [1250, 9300], [1600, 10600]];
/** St. Marys River (the state line), as [z, x] with x increasing west → east. */
const STM: P2[] = [[-15900, -8600], [-15350, -7300], [-15650, -6100], [-15050, -4900], [-15250, -3700], [-14850, -2600], [-14700, -1500]];
/** KFHB runway-triangle centroid. */
const KFHB: P2 = [1000, -1500];

const RAD = Math.PI / 180;
/** Unit vector on the ground for a compass bearing (deg, 0 = north = −z, 90 = east = +x). */
const brg = (deg: number): P2 => [Math.sin(deg * RAD), -Math.cos(deg * RAD)];

/**
 * Amelia Island, Fernandina Beach and the drop zone at KFHB as seen from 13,500 ft: the Atlantic
 * beach with water-lines and wave dashes, the St. Marys jetties and ship channel, the Amelia River
 * winding through tidal marsh, the A1A bridge, the town grid, mills and Fort Clinch, Cumberland
 * Island to the north and the mainland to the west.
 */
export function buildCoast(): SceneGeo {
  const L = new Lines();
  const P = new Points();
  const R = rng(0xa3e11a);
  const X0 = -8000;
  const X1 = 16000;
  const Z0 = -22500;
  const Z1 = 10500;
  const fade: Fade = (x, z) => smooth(X0, X0 + 2000, x) * smooth(X1, X1 - 3500, x) * smooth(Z0, Z0 + 3500, z) * smooth(Z1, Z1 - 1800, z);

  /* ---------------- geography */
  const amW = new Table(chain(AM_W), 10, (z) => smooth(-6900, -5000, z) * (230 * (fbm2(z / 420, 2.1, 5, 4) - 0.5) + 70 * (noise2(z / 95, 6.3, 6) - 0.5)));
  const amE = new Table(chain(AM_E), 10, (z) => 18 * (noise2(z / 1900, 3.1, 7) - 0.5));
  const cuE = new Table(chain(CU_E), 10, (z) => 16 * (noise2(z / 1700, 1.1, 8) - 0.5));
  const cuW = new Table(chain(CU_W), 10, (z) => 260 * (fbm2(z / 500, 5.5, 9, 3) - 0.5));
  const main = new Table(chain(MAIN), 10, (z) => 300 * (fbm2(z / 560, 1.7, 10, 4) - 0.5) + 60 * (noise2(z / 110, 3.3, 12) - 0.5));
  const riv = new Table(chain(RIV), 10, (z) => smooth(-6600, -5200, z) * 260 * (fbm2(z / 1300, 7.7, 13, 3) - 0.5));
  const rivHW = (z: number) => (z < -10900 ? 400 : z < -6600 ? 285 : lerp(285, 125, smooth(-6600, -5300, z))) + smooth(7800, 9600, z) * 140 + 26 * (noise2(z / 700, 2.2, 14) - 0.5);
  const stm = new Table(chain(STM), 10, (x) => 160 * (fbm2(x / 650, 4.2, 15, 3) - 0.5));
  const stmHW = (x: number) => lerp(150, 260, smooth(-6000, -1600, x));
  const stmX0 = STM[0][1];
  const stmX1 = STM[STM.length - 1][1];
  const amZ0 = amW.k0;
  const amZ1 = amW.k1;
  const cuZ0 = cuW.k0;
  const cuZ1 = cuW.k1;
  const KB = { x0: -3600, x1: -1200, z0: -20250, z1: -19100 };

  const onAmelia = (x: number, z: number, m = 0) => z >= amZ0 && z <= amZ1 && x >= amW.at(z) + m && x <= amE.at(z) - m;
  const onCumb = (x: number, z: number, m = 0) => z >= cuZ0 && z <= cuZ1 && x >= cuW.at(z) + m && x <= cuE.at(z) - m;
  const inStMarys = (x: number, z: number) => x >= stmX0 && x <= stmX1 && Math.abs(z - stm.at(x)) < stmHW(x);
  const inKingsBay = (x: number, z: number) => x > KB.x0 && x < KB.x1 && z > KB.z0 && z < KB.z1;
  const onMain = (x: number, z: number, m = 0) => x < main.at(z) - m && !inStMarys(x, z) && !inKingsBay(x, z);
  const inRiver = (x: number, z: number) => z >= -10900 && z <= riv.k1 && Math.abs(x - riv.at(z)) < rivHW(z);
  const riverWest = (z: number) => riv.at(z) - rivHW(z);
  const nePt: P2 = [riverWest(-10900), -10900];
  const marshNE = (z: number) => lerp(-1650, nePt[0], smooth(-14600, nePt[1], z)) + 160 * (fbm2(z / 380, 9.9, 16, 3) - 0.5);
  const isMarsh = (x: number, z: number) => {
    if (z < -14550 || z > 9700) return false;
    if (x < main.at(z) || onAmelia(x, z)) return false;
    if (z < -10900) return x < marshNE(z);
    if (inRiver(x, z)) return false;
    if (z > amZ1) return x < 700;
    return x < amW.at(z);
  };
  const oceanEdge = (z: number) => (z <= cuZ1 ? cuE.at(z) : z < -11831 ? lerp(4650, 4516, (z - cuZ1) / (-11831 - cuZ1)) : z <= amZ1 ? amE.at(z) : 2350 + (z - amZ1) * 0.45);
  const isOcean = (x: number, z: number) => x > oceanEdge(z);

  const dev = new Grid(X0, Z0, X1, Z1, 30); // developed / open ground: no forest stipple

  /* ---------------- shorelines */
  const amEast = amE.pts(amZ0, amZ1, 25).map(([x, z]) => [x, z] as P2);
  const amWest = amW.pts(amZ0, amZ1, 25).map(([x, z]) => [x, z] as P2);
  gpoly(L, amEast, 1, fade);
  gpoly(L, amWest, (i, n) => {
    const z = lerp(amZ0, amZ1, i / n);
    return z < -6400 ? 0.85 : 0.55;
  }, fade);
  // dune line behind the beach
  gpoly(L, amE.pts(-11500, 8900, 30).map(([x, z]) => [x - 55 - 12 * noise2(z / 300, 1, 17), z] as P2), 0.36, fade);
  const cuEast = cuE.pts(cuZ0, cuZ1, 25);
  gpoly(L, cuEast, 0.95, fade);
  gpoly(L, cuW.pts(cuZ0, cuZ1, 25), 0.5, fade);
  gpoly(L, cuE.pts(cuZ0, cuZ1 - 300, 30).map(([x, z]) => [x - 60, z] as P2), 0.32, fade);
  // mainland shore (broken where the St. Marys and Kings Bay cut in)
  {
    const pts = main.pts(Z0, Z1, 25);
    let run: P2[] = [];
    const flush = () => {
      if (run.length > 1) gpoly(L, run, (i) => (run[i][1] < -14400 ? 0.62 : 0.42), fade);
      run = [];
    };
    for (const p of pts) {
      if (inStMarys(p[0] - 30, p[1]) || inKingsBay(p[0] - 30, p[1])) flush();
      else run.push(p);
    }
    flush();
  }
  // north marsh edge facing the sound
  const neEdge: P2[] = [];
  for (let z = -14550; z <= -10900; z += 25) neEdge.push([marshNE(z), z]);
  gpoly(L, neEdge, 0.42, fade);

  /* ---------------- Amelia River (ICW) and St. Marys River */
  {
    const west: P2[] = [];
    const east: P2[] = [];
    const ctr: P2[] = [];
    for (let z = -10900; z <= riv.k1; z += 20) {
      const c = riv.at(z);
      const hw = rivHW(z);
      west.push([c - hw, z]);
      ctr.push([c, z]);
      const e = c + hw;
      if (onAmelia(e + 25, z) || z < -6300) {
        if (east.length > 1) gpoly(L, east, 0.66, fade);
        east.length = 0;
      } else east.push([e, z]);
    }
    if (east.length > 1) gpoly(L, east, 0.66, fade);
    gpoly(L, west, 0.66, fade);
    gdash(L, ctr, 70, 60, 0.2, fade);
    // channel markers
    for (let i = 0; i < ctr.length; i += 34) {
      const [x, z] = ctr[i];
      const s = (i / 34) % 2 ? 1 : -1;
      const px = x + s * rivHW(z) * 0.55;
      P.add([px, 0, z], 10, 0.8 * fade(px, z));
    }
  }
  {
    const n: P2[] = [];
    const s: P2[] = [];
    for (let x = stmX0; x <= stmX1; x += 20) {
      const z = stm.at(x);
      const hw = stmHW(x);
      n.push([x, z - hw]);
      s.push([x, z + hw]);
    }
    gpoly(L, n, 0.6, fade);
    gpoly(L, s, 0.6, fade);
  }
  // Kings Bay basin and the submarine piers
  {
    const b: P2[] = [
      [KB.x1, KB.z0],
      [KB.x0 + 200, KB.z0],
      [KB.x0, KB.z0 + 200],
      [KB.x0, KB.z1 - 200],
      [KB.x0 + 200, KB.z1],
      [KB.x1, KB.z1],
    ];
    gpoly(L, b, 0.55, fade);
    for (let k = 0; k < 4; k++) {
      const z = KB.z0 + 260 + k * 230;
      gpoly(L, [[KB.x0 + 420, z], [KB.x0 + 1200, z]], 0.6, fade);
      gpoly(L, [[KB.x0 + 420, z + 22], [KB.x0 + 1200, z + 22]], 0.6, fade);
    }
    gpoly(L, grect(KB.x0 + 1700, KB.z0 + 600, 260, 70, 0), 0.6, fade, 0, true);
  }

  /* ---------------- tidal creeks in the marsh */
  {
    const occ = new Grid(X0, Z0, X1, Z1, 26);
    let id = 1;
    const creek = (start: P2, heading: number, length: number, depth: number, parent: number) => {
      const my = ++id;
      const pts = meander(start, heading, length, R, {
        step: 12,
        amp: 0.75 + 0.35 * R(),
        wl: 150 + 200 * R() + depth * -20,
        wander: 0.9,
        seed: my * 13,
        stop: (x, z, s) => {
          if (!isMarsh(x, z)) return true;
          const v = occ.get(x, z);
          return v !== 0 && v !== my && !(v === parent && s < 60);
        },
      });
      if (pts.length < 4) return;
      const aBase = [0.46, 0.3, 0.18][depth];
      gpoly(L, pts, (i, n) => aBase * (1 - (0.55 * i) / n), fade);
      for (const p of pts) {
        const k = occ.idx(p[0], p[1]);
        if (k >= 0 && occ.v[k] === 0) occ.v[k] = my;
      }
      if (depth >= 2) return;
      const nb = 1 + Math.floor(R() * (depth === 0 ? 4 : 2));
      for (let b = 0; b < nb; b++) {
        const i = Math.floor((0.15 + 0.6 * R()) * (pts.length - 2));
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const h = Math.atan2(z1 - z0, x1 - x0) + (R() < 0.5 ? -1 : 1) * (0.7 + 0.6 * R());
        creek(pts[i], h, (pts.length - i) * 12 * (0.35 + 0.35 * R()), depth + 1, my);
      }
    };
    // from both river banks into the marsh
    for (let z = -10600; z < 9300; z += 260 + R() * 300) {
      const c = riv.at(z);
      const hw = rivHW(z);
      if (isMarsh(c - hw - 14, z)) creek([c - hw - 6, z], Math.PI + (R() - 0.5) * 0.9, 700 + R() * 2200, 0, 0);
      if (z > -6000 && isMarsh(c + hw + 14, z)) creek([c + hw + 6, z], (R() - 0.5) * 0.9, 500 + R() * 1600, 0, 0);
    }
    // the northern marshes drain north-east into the sound
    for (let z = -14400; z < -11000; z += 280 + R() * 260) {
      const x = marshNE(z);
      creek([x - 8, z], Math.PI * 0.82 + (R() - 0.5) * 0.7, 700 + R() * 1800, 0, 0);
    }
    // and from the St. Marys south bank
    for (let x = -4000; x < -1800; x += 300 + R() * 300) {
      const z = stm.at(x) + stmHW(x) + 8;
      if (isMarsh(x, z + 10)) creek([x, z], Math.PI / 2 + (R() - 0.5) * 0.8, 600 + R() * 1200, 0, 0);
    }
  }
  // marsh texture: sparse low stipple
  for (let k = 0; k < 9000; k++) {
    const x = lerp(-5200, 2300, R());
    const z = lerp(-14600, 9700, R());
    if (!isMarsh(x, z)) continue;
    if (nz2(x / 500, z / 500, 18, 2) < -0.4 && R() < 0.6) continue;
    P.add([x, 0, z], 14 + 10 * R(), (0.05 + 0.08 * R()) * fade(x, z));
  }

  /* ---------------- the Atlantic: water-lines, surf, wave dashes */
  {
    const offs = [26, 70, 140, 240, 380, 570, 820, 1150, 1600];
    const alph = [0.5, 0.42, 0.34, 0.28, 0.23, 0.19, 0.155, 0.125, 0.1];
    const wl = (tab: Table, za: number, zb: number) => {
      offs.forEach((d, k) => {
        const zA = za + d * 0.35;
        const zB = zb - d * 0.5;
        if (zB - zA < 800) return;
        const pts = tab.pts(zA, zB, 45).map(([x, z]) => [x + d * (1 + 0.1 * (noise2(z / 900, k, 19) - 0.5)), z] as P2);
        const endFade: Fade = (x, z) => fade(x, z) * smooth(zA, zA + 600, z) * smooth(zB, zB - 600, z);
        if (k < 2) {
          // surf: broken lines
          let i = 0;
          while (i < pts.length - 1) {
            const on = 2 + Math.floor(R() * 7);
            gpoly(L, pts.slice(i, Math.min(pts.length, i + on + 1)), alph[k], endFade);
            i += on + 1 + Math.floor(R() * 2);
          }
        } else {
          const dash = lerp(420, 70, k / offs.length);
          const gap = lerp(20, 150, k / offs.length);
          gdash(L, pts, dash, gap, alph[k], endFade, 0, R() * 200);
        }
      });
    };
    wl(amE, -11700, 9150);
    wl(cuE, Z0, cuZ1 - 150);
    // open-water dashes, sparser and fainter offshore
    for (let z = Z0; z < Z1; z += 210) {
      for (let x0 = 4000; x0 < X1; x0 += 290) {
        const x = x0 + (R() - 0.5) * 240;
        const zz = z + (R() - 0.5) * 170;
        const edge = oceanEdge(zz);
        const off = x - edge;
        if (off < 1500) continue;
        if (R() > lerp(0.85, 0.35, smooth(1500, 12000, off))) continue;
        const l = 40 + 90 * R();
        const glint = 0.55 + 0.45 * smooth(-0.6, 0.9, nz2(x / 2600, zz / 2600, 20, 2));
        const a = (0.13 + 0.15 * R()) * glint * (1 - 0.35 * smooth(2000, 12000, off));
        gpoly(L, [[x - l / 2, zz], [x + l / 2, zz + (R() - 0.5) * 6]], a, fade);
      }
    }
    // a few dashes in the sound and the inlet
    for (let k = 0; k < 2600; k++) {
      const x = lerp(-1500, 4800, R());
      const z = lerp(-22500, -11800, R());
      if (onCumb(x, z) || onAmelia(x, z) || isMarsh(x, z) || x < main.at(z) + 60 || isOcean(x, z)) continue;
      if (R() < 0.45) continue;
      const l = 30 + 50 * R();
      gpoly(L, [[x - l / 2, z], [x + l / 2, z]], (0.08 + 0.1 * R()) * fade(x, z), NO_FADE);
    }
  }

  /* ---------------- St. Marys Entrance: jetties, ship channel, buoys */
  {
    const sj: P2[] = [[4500, -11880], [8200, -12360]];
    const nj: P2[] = [[4930, -13720], [8320, -13360]];
    for (const j of [sj, nj]) {
      const path = resample(j, 60);
      gpoly(L, offsetPoly(path, 11), 0.82, fade);
      gpoly(L, offsetPoly(path, -11), 0.82, fade);
      const e = j[1];
      gpoly(L, garc(e[0], e[1], 14, 0, TAU, 4), 0.7, fade);
    }
    const ch: P2[] = resample(catmull([[14500, -12880], [8300, -12860], [5200, -12930], [3500, -13250], [2300, -14100], [1500, -15800], [950, -17800], [650, -19300], [-500, -19650], [-1300, -19650]], 12), 40);
    gdash(L, offsetPoly(ch, 110), 90, 70, 0.26, fade);
    gdash(L, offsetPoly(ch, -110), 90, 70, 0.26, fade);
    const cr = resample(ch, 760);
    cr.forEach((p, i) => {
      const s = i % 2 ? 1 : -1;
      const q = offsetPoly(cr, s * 120)[i];
      P.add([q[0], 0, q[1]], 13, 0.85 * fade(q[0], q[1]));
    });
  }

  /* ---------------- KFHB — WWII-style runway triangle, apron, the drop-zone target */
  let dropZone: Vec3 = [KFHB[0], 0, KFHB[1]];
  {
    const AB = 1100;
    const A0: P2 = [0, 0];
    const B0: P2 = [A0[0] + brg(84)[0] * AB, A0[1] + brg(84)[1] * AB];
    const C0: P2 = [A0[0] + brg(34)[0] * AB * 0.6428, A0[1] + brg(34)[1] * AB * 0.6428];
    const cx = (A0[0] + B0[0] + C0[0]) / 3;
    const cz = (A0[1] + B0[1] + C0[1]) / 3;
    const sh = (p: P2): P2 => [p[0] - cx + KFHB[0], p[1] - cz + KFHB[1]];
    const A = sh(A0);
    const B = sh(B0);
    const C = sh(C0);
    const along = (p: P2, b: number, d: number): P2 => [p[0] + brg(b)[0] * d, p[1] + brg(b)[1] * d];
    const runway = (a: P2, b: P2, hw: number) => {
      const len = dist(a, b);
      const ux = (b[0] - a[0]) / len;
      const uz = (b[1] - a[1]) / len;
      const nx = uz;
      const nzv = -ux;
      const P2a = (s: number, w: number): P2 => [a[0] + ux * s + nx * w, a[1] + uz * s + nzv * w];
      gpoly(L, [P2a(0, hw), P2a(len, hw)], 0.92, fade);
      gpoly(L, [P2a(0, -hw), P2a(len, -hw)], 0.92, fade);
      gpoly(L, [P2a(0, hw), P2a(0, -hw)], 0.92, fade);
      gpoly(L, [P2a(len, hw), P2a(len, -hw)], 0.92, fade);
      for (const [s0, dir] of [
        [6, 1],
        [len - 6, -1],
      ]) {
        for (let k = 0; k < 8; k++) {
          const w = -hw + 3 + ((2 * hw - 6) * (k + 0.5)) / 8;
          gpoly(L, [P2a(s0, w), P2a(s0 + dir * 30, w)], 0.5, fade);
        }
        gpoly(L, [P2a(s0 + dir * 150, -hw * 0.55), P2a(s0 + dir * 195, -hw * 0.55)], 0.42, fade);
        gpoly(L, [P2a(s0 + dir * 150, hw * 0.55), P2a(s0 + dir * 195, hw * 0.55)], 0.42, fade);
      }
      gdash(L, [P2a(70, 0), P2a(len - 70, 0)], 36, 24, 0.4, fade);
      dev.line([a, b], hw + 60);
    };
    runway(along(A, 264, 300), along(B, 84, 230), 15);
    runway(along(A, 214, 450), along(C, 34, 410), 15);
    runway(along(C, 304, 380), along(B, 124, 350), 15);
    // parallel taxiway and apron on the north-east side of runway 13/31
    const tw = (p: P2): P2 => [p[0] + brg(34)[0] * 150, p[1] + brg(34)[1] * 150];
    const t0 = tw(along(C, 304, 300));
    const t1 = tw(along(B, 124, 200));
    for (const w of [-10, 10]) gpoly(L, offsetPoly(resample([t0, t1], 60), w), 0.4, fade);
    for (const f of [0.08, 0.5, 0.92]) {
      const m: P2 = [lerp(t0[0], t1[0], f), lerp(t0[1], t1[1], f)];
      const r: P2 = [m[0] - brg(34)[0] * 150, m[1] - brg(34)[1] * 150];
      for (const w of [-9, 9]) gpoly(L, offsetPoly([m, r], w), 0.38, fade);
    }
    const mid: P2 = [lerp(t0[0], t1[0], 0.55), lerp(t0[1], t1[1], 0.55)];
    const apC: P2 = [mid[0] + brg(34)[0] * 95, mid[1] + brg(34)[1] * 95];
    const ang = Math.atan2(brg(124)[1], brg(124)[0]);
    gpoly(L, grect(apC[0], apC[1], 330, 130, ang), 0.55, fade, 0, true);
    dev.poly(grect(apC[0], apC[1], 420, 260, ang));
    // hangars along the back of the apron, with ridge lines
    for (let k = 0; k < 6; k++) {
      const s = -140 + k * 56;
      const hc: P2 = [apC[0] + Math.cos(ang) * s + brg(34)[0] * 92, apC[1] + Math.sin(ang) * s + brg(34)[1] * 92];
      const hl = k === 2 ? 50 : 34 + (k % 3) * 6;
      const hwid = k === 2 ? 44 : 30;
      gpoly(L, grect(hc[0], hc[1], hl, hwid, ang), 0.62, fade, 0, true);
      gpoly(L, [[hc[0] - (Math.cos(ang) * hl) / 2, hc[1] - (Math.sin(ang) * hl) / 2], [hc[0] + (Math.cos(ang) * hl) / 2, hc[1] + (Math.sin(ang) * hl) / 2]], 0.3, fade);
    }
    // the drop zone: a landing target in the grass beyond the hangars
    const dz: P2 = [apC[0] - Math.cos(ang) * 260 + brg(34)[0] * 120, apC[1] - Math.sin(ang) * 260 + brg(34)[1] * 120];
    for (const [r, a] of [
      [6, 0.95],
      [22, 0.7],
      [45, 0.45],
      [70, 0.22],
    ] as [number, number][])
      gpoly(L, garc(dz[0], dz[1], r, 0, TAU, 4), a, fade);
    for (const t of [0, Math.PI / 2]) gpoly(L, [[dz[0] - Math.cos(t) * 90, dz[1] - Math.sin(t) * 90], [dz[0] + Math.cos(t) * 90, dz[1] + Math.sin(t) * 90]], 0.35, fade);
    P.add([dz[0], 0, dz[1]], 9, 0.95);
    dev.disc(dz[0], dz[1], 140);
    dropZone = [dz[0], 0, dz[1]];
    // segmented circle + windsock in the middle of the triangle
    const sc: P2 = [KFHB[0], KFHB[1]];
    for (let k = 0; k < 16; k++) {
      const a0 = (k / 16) * TAU;
      gpoly(L, garc(sc[0], sc[1], 32, a0, a0 + TAU / 32, 2), 0.55, fade);
    }
    P.add([sc[0], 0, sc[1]], 6, 0.8);
    dev.poly([A, B, C]);
  }

  /* ---------------- Fernandina Beach: the old-town grid, the beach grid, mills, Fort Clinch */
  const millZone = (x: number, z: number) => (x < 1500 && z < -9350 && z > -10500) || (x > 1450 && x < 2150 && z < -10450 && z > -11450);
  {
    const ok = (x: number, z: number) => onAmelia(x, z, 30) && !millZone(x, z) && x < 2320;
    for (let k = 0; k <= 14; k++) {
      const x = 680 + k * 115;
      clipLine(L, [x, -9800], [x, -6880], ok, k === 3 ? 0.6 : 0.3, fade);
    }
    for (let j = 0; j <= 26; j++) {
      const z = -9800 + j * 112;
      clipLine(L, [560, z], [2320, z], ok, 0.3, fade);
    }
    for (let k = 0; k < 14; k++)
      for (let j = 0; j < 26; j++) {
        const x0 = 680 + k * 115;
        const z0 = -9800 + j * 112;
        const core = smooth(900, 0, Math.hypot(x0 - 900, (z0 + 8030) * 1.6));
        for (let e = 0; e < 4; e++)
          for (let s = 16; s < 100; s += 21) {
            if (R() > 0.42 + 0.5 * core) continue;
            const [x, z] = e === 0 ? [x0 + s, z0 + 13] : e === 1 ? [x0 + 102, z0 + s] : e === 2 ? [x0 + s, z0 + 99] : [x0 + 13, z0 + s];
            if (!ok(x, z)) continue;
            P.add([x, 0, z], 7 + 5 * R(), (0.26 + 0.22 * R() + 0.2 * core) * fade(x, z));
          }
        if (ok(x0 + 57, z0 + 56)) dev.disc(x0 + 57, z0 + 56, 70);
      }
    // beach-side grid between 14th Street and Fletcher Avenue
    const okB = (x: number, z: number) => onAmelia(x, z, 30) && x > 2330 && x < amE.at(z) - 150 && !millZone(x, z);
    for (let k = 0; k < 9; k++) {
      const x = 2420 + k * 190;
      clipLine(L, [x, -10300], [x, -5800], okB, 0.28, fade);
    }
    for (let z = -10300; z <= -5800; z += 150) clipLine(L, [2330, z], [4200, z], okB, 0.28, fade);
    for (let x = 2420; x < 4100; x += 190)
      for (let z = -10300; z < -5800; z += 150)
        for (let e = 0; e < 6; e++) {
          const px = x + 20 + R() * 150;
          const pz = z + (e % 2 ? 16 : 134);
          if (!okB(px, pz) || R() < 0.25) continue;
          P.add([px, 0, pz], 7 + 4 * R(), (0.24 + 0.2 * R()) * fade(px, pz));
          dev.disc(px, pz, 40);
        }
    // mills on the river north of downtown: buildings, clarifiers, tanks, a pier
    const mill = (cx: number, cz: number, rot: number) => {
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      const w = (u: number, v: number): P2 => [cx + u * c - v * s, cz + u * s + v * c];
      for (const [u, v, l, wd] of [
        [0, 0, 300, 110],
        [-60, 150, 140, 60],
        [130, 140, 90, 50],
        [-170, -40, 60, 120],
        [190, -30, 70, 70],
      ]) {
        const p = w(u, v);
        gpoly(L, grect(p[0], p[1], l, wd, rot), 0.6, fade, 0, true);
        gpoly(L, [w(u - l / 2, v), w(u + l / 2, v)], 0.22, fade);
      }
      for (const [u, v, r] of [
        [-120, -170, 42],
        [-10, -175, 42],
        [100, -175, 30],
      ]) {
        const p = w(u, v);
        gpoly(L, garc(p[0], p[1], r, 0, TAU, 5), 0.62, fade);
        gpoly(L, garc(p[0], p[1], r * 0.2, 0, TAU, 3), 0.5, fade);
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * TAU + 0.4;
          gpoly(L, [[p[0] + Math.cos(a) * r * 0.2, p[1] + Math.sin(a) * r * 0.2], [p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r]], 0.25, fade);
        }
      }
      for (let k = 0; k < 6; k++) {
        const p = w(-200 + k * 30, 120);
        gpoly(L, garc(p[0], p[1], 11, 0, TAU, 3), 0.5, fade);
      }
      // stack
      const st = w(60, 60);
      L.seg([st[0], 0, st[1]], [st[0], 95, st[1]], [0.25, 0.6]);
      P.add([st[0], 95, st[1]], 5, 0.7);
      dev.disc(cx, cz, 320);
    };
    mill(1180, -9900, 0.15);
    mill(1790, -10950, -0.35);
    gpoly(L, [[amW.at(-9800), -9800], [amW.at(-9800) - 210, -9800], [amW.at(-9800) - 210, -9740]], 0.55, fade);
    gpoly(L, [[amW.at(-8030), -8030], [amW.at(-8030) - 120, -8030]], 0.55, fade);
    gpoly(L, [[amW.at(-8150), -8150], [amW.at(-8150) - 90, -8150]], 0.45, fade);
    // Fort Clinch: a bastioned pentagon by the north beach
    const fc: P2 = [3350, -12180];
    for (const [r, a] of [
      [92, 0.75],
      [70, 0.4],
      [150, 0.18],
    ] as [number, number][]) {
      const pts: P2[] = [];
      for (let k = 0; k <= 10; k++) {
        const t = (k / 10) * TAU + 0.3;
        const rr = k % 2 ? r * 0.8 : r;
        pts.push([fc[0] + Math.cos(t) * rr, fc[1] + Math.sin(t) * rr]);
      }
      gpoly(L, pts, a, fade);
    }
    dev.disc(fc[0], fc[1], 180);
  }

  /* ---------------- subdivisions, golf courses, beach houses (mid and south island) */
  const subdivision = (c: P2, rx: number, rz: number, rot: number) => {
    const loop: P2[] = [];
    for (let k = 0; k <= 64; k++) {
      const t = (k / 64) * TAU;
      const wob = 1 + 0.12 * Math.sin(t * 3 + rot * 5);
      const u = Math.cos(t) * rx * wob;
      const v = Math.sin(t) * rz * wob;
      loop.push([c[0] + u * Math.cos(rot) - v * Math.sin(rot), c[1] + u * Math.sin(rot) + v * Math.cos(rot)]);
    }
    if (!loop.every(([x, z]) => onAmelia(x, z, 40) && !dev.get(x, z))) return;
    gpoly(L, loop, 0.34, fade);
    const lots = (pts: P2[]) => {
      const rs = resample(pts, 26);
      for (const off of [-24, 24]) {
        const sd = offsetPoly(rs, off);
        for (const p of sd) {
          if (R() < 0.2 || !onAmelia(p[0], p[1], 30)) continue;
          P.add([p[0], 0, p[1]], 7 + 4 * R(), (0.26 + 0.2 * R()) * fade(p[0], p[1]));
        }
      }
    };
    lots(loop);
    const nCul = 3 + Math.floor(R() * 3);
    for (let k = 0; k < nCul; k++) {
      const i = Math.floor((k / nCul) * 64 + R() * 6);
      const a = loop[i];
      const d = 0.45 + R() * 0.25;
      const b: P2 = [lerp(a[0], c[0], d), lerp(a[1], c[1], d)];
      gpoly(L, [a, b], 0.3, fade);
      gpoly(L, garc(b[0], b[1], 14, 0, TAU, 4), 0.3, fade);
      lots([a, b]);
    }
    dev.disc(c[0], c[1], Math.max(rx, rz) * 1.2);
  };
  const golf = (c: P2, n: number, spread: number) => {
    let p: P2 = [c[0], c[1]];
    let h = -Math.PI / 2;
    for (let k = 0; k < n; k++) {
      h += (R() - 0.5) * 2.4;
      const len = 260 + R() * 200;
      const q: P2 = [p[0] + Math.cos(h) * len, p[1] + Math.sin(h) * len];
      if (dist(q, c) > spread || !onAmelia(q[0], q[1], 80)) {
        h += Math.PI;
        continue;
      }
      const w = 22 + R() * 10;
      const ux = (q[0] - p[0]) / len;
      const uz = (q[1] - p[1]) / len;
      const lz: P2[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const ww = w * Math.sin(Math.PI * t) ** 0.6 * (0.8 + 0.3 * t);
        lz.push([p[0] + ux * len * t + uz * ww, p[1] + uz * len * t - ux * ww]);
      }
      for (let i = 24; i >= 0; i--) {
        const t = i / 24;
        const ww = w * Math.sin(Math.PI * t) ** 0.6 * (0.8 + 0.3 * t);
        lz.push([p[0] + ux * len * t - uz * ww, p[1] + uz * len * t + ux * ww]);
      }
      gpoly(L, lz, 0.3, fade);
      gpoly(L, garc(q[0], q[1], 15, 0, TAU, 4), 0.42, fade);
      if (R() < 0.6) gpoly(L, garc(q[0] - ux * 26 + uz * 18, q[1] - uz * 26 - ux * 18, 6, 0, TAU, 3), 0.3, fade);
      dev.line([p, q], w + 24);
      p = [q[0] + Math.cos(h + 1.2) * 70, q[1] + Math.sin(h + 1.2) * 70];
    }
  };
  golf([2350, 5000], 18, 1150);
  golf([620, 1700], 9, 700);
  for (const [x, z, rx, rz, rot] of [
    [1350, -4600, 330, 230, 0.2],
    [2700, -4500, 380, 260, -0.3],
    [3150, -3200, 300, 200, 0.5],
    [2200, -3300, 260, 220, 0.1],
    [1750, 600, 320, 240, -0.4],
    [2850, 2300, 300, 220, 0.7],
    [2250, 3500, 280, 200, -0.2],
    [2700, 7000, 260, 180, 0.3],
    [2150, 8200, 200, 150, 0.6],
    [1100, 2900, 240, 180, 0.1],
  ] as [number, number, number, number, number][])
    subdivision([x, z], rx, rz, rot);
  // Sadler Road strip malls
  for (let k = 0; k < 5; k++) {
    const x = 1500 + k * 450 + R() * 120;
    const z = -5750 + (k % 2 ? -95 : 95);
    if (!onAmelia(x, z, 40)) continue;
    gpoly(L, grect(x, z, 110 + R() * 60, 50 + R() * 20, 0), 0.5, fade, 0, true);
    gpoly(L, grect(x, z + (k % 2 ? 70 : -70), 150, 60, 0), 0.18, fade, 0, true);
    dev.disc(x, z, 120);
  }

  /* ---------------- roads, the A1A bridge and the rail line */
  const road = (ctrl: P2[], a: number, wide = false) => {
    const pts = resample(catmull(ctrl, 10), 40);
    if (wide) {
      gpoly(L, offsetPoly(pts, 7), a, fade);
      gpoly(L, offsetPoly(pts, -7), a, fade);
    } else gpoly(L, pts, a, fade);
    dev.line(pts, 22);
    return pts;
  };
  const bridgeW: P2 = [main.at(-4250) + 20, -4250];
  const bridgeE: P2 = [amW.at(-4300) + 10, -4300];
  road([[X0 - 200, -3900], [-6500, -4000], [-5400, -4150], bridgeW], 0.7, true);
  road([bridgeE, [150, -4750], [650, -5350], [920, -5800], [1000, -6500], [1000, -9700]], 0.7, true);
  road([[920, -5800], [2000, -5770], [3000, -5760], [amE.at(-5750) - 90, -5750]], 0.6);
  road([[2330, -9900], [2320, -7000], [2310, -4000], [2300, -2450]], 0.5);
  road([[560, -8030], [1600, -8080], [3000, -8250], [amE.at(-8420) - 60, -8420]], 0.6);
  road(amE.pts(-10600, -5750, 200).map(([x, z]) => [x - 130, z] as P2), 0.55);
  road([...amE.pts(-5750, 8600, 300).map(([x, z]) => [x - 270 - 60 * Math.sin(z / 1800), z] as P2), [2400, 9150], [2600, 10600]], 0.62);
  road([[2300, -2450], [2650, -1300], [2900, 200], [3080, 1500], [3100, 2200]], 0.45);
  road([[1400, -350], [1700, 600], [2100, 1800], [2500, 3300], [2750, 4300]], 0.4);
  road([[2300, -2300], [1900, -2150], [1650, -2050]], 0.4);
  road([[-6200, -12500], [-6150, -8000], [-6250, -4000], [-6100, 0], [-6200, 6000], [-6000, 10500]], 0.5);
  road([[-6150, -8000], [-5000, -7900], [main.at(-7900) + 10, -7900]], 0.35);
  road([[-6200, 2500], [-5100, 2550], [main.at(2550) + 10, 2550]], 0.35);
  road([[-6200, -13200], [-4800, -16000], [-4600, -18500], [-3900, -21000], [-3700, -22500]], 0.45);
  // the Shave bridge: causeway over the marsh, a high span over the channel (deck on piers)
  {
    const pts = resample([bridgeW, bridgeE], 25);
    const cz = (x: number) => lerp(bridgeW[1], bridgeE[1], (x - bridgeW[0]) / (bridgeE[0] - bridgeW[0]));
    const span0 = riverWest(cz(riv.at(-4280))) - 260;
    const span1 = riv.at(-4280) + rivHW(-4280) + 260;
    const yAt = (x: number) => 3 + 19 * smooth(span0 - 420, span0, x) * smooth(span1 + 420, span1, x);
    for (const w of [-11, 11]) {
      const side = offsetPoly(pts, w);
      for (let i = 0; i < side.length - 1; i++) {
        const [ax, az] = side[i];
        const [bx, bz] = side[i + 1];
        L.seg([ax, yAt(ax), az], [bx, yAt(bx), bz], [0.85 * fade(ax, az), 0.85 * fade(bx, bz)]);
      }
    }
    for (let x = span0 - 400; x <= span1 + 400; x += 45) {
      const z = cz(x);
      const y = yAt(x);
      L.seg([x, y, z - 11], [x, y, z + 11], 0.4);
      L.seg([x, 0, z], [x, y - 0.5, z], 0.3);
    }
    // rail bridge and the line up the island's west side to the mills
    const rail = resample(catmull([[X0 - 200, -5000], [-5600, -4900], [main.at(-4700) + 10, -4700], [amW.at(-4800) + 30, -4800], [amW.at(-6000) + 170, -6000], [amW.at(-8000) + 230, -8000], [1000, -9500]], 10), 30);
    gpoly(L, rail, 0.36, fade);
    for (let i = 1; i < rail.length - 1; i += 2) {
      const [x, z] = rail[i];
      const n = offsetPoly(rail, 5)[i];
      gpoly(L, [n, [2 * x - n[0], 2 * z - n[1]]], 0.2, fade);
    }
    dev.line(rail, 18);
  }

  /* ---------------- Egans Creek greenway (marsh strip on the island) */
  {
    const ec = meander([2950, -11300], Math.PI / 2, 8800, R, { step: 14, amp: 0.85, wl: 220, wander: 0.35, seed: 77, stop: (_x, z) => z > -2500 });
    gpoly(L, ec, 0.4, fade);
    for (const p of resample(ec, 30)) {
      dev.disc(p[0], p[1], 110);
      for (let k = 0; k < 2; k++) {
        const q: P2 = [p[0] + (R() - 0.5) * 200, p[1] + (R() - 0.5) * 30];
        P.add([q[0], 0, q[1]], 12, (0.06 + 0.06 * R()) * fade(q[0], q[1]));
      }
    }
  }

  /* ---------------- beach houses between A1A / Fletcher and the dunes */
  for (let z = -10500; z < 8600; z += 24) {
    const x = amE.at(z) - 95 - R() * 40;
    if (!onAmelia(x, z, 30) || dev.get(x, z) === 2 || R() < 0.18) continue;
    P.add([x, 0, z], 7 + 4 * R(), (0.24 + 0.18 * R()) * fade(x, z));
    dev.disc(x, z, 30);
  }

  /* ---------------- maritime forest, dunes and the mainland */
  for (let z = amZ0; z < amZ1; z += 46)
    for (let x = -600; x < 4600; x += 46) {
      const px = x + (R() - 0.5) * 40;
      const pz = z + (R() - 0.5) * 40;
      if (!onAmelia(px, pz, 25) || dev.get(px, pz)) continue;
      const dens = 0.3 + 0.55 * smooth(-0.8, 0.9, nz2(px / 700, pz / 700, 21, 3));
      if (R() > dens) continue;
      P.add([px, 0, pz], 9 + 6 * R(), (0.12 + 0.18 * R()) * fade(px, pz));
    }
  for (let z = cuZ0; z < cuZ1; z += 50)
    for (let x = 2000; x < 6000; x += 50) {
      const px = x + (R() - 0.5) * 44;
      const pz = z + (R() - 0.5) * 44;
      if (!onCumb(px, pz, 30)) continue;
      const nearBeach = cuE.at(pz) - px < 140;
      if (R() > (nearBeach ? 0.25 : 0.62)) continue;
      P.add([px, 0, pz], 9 + 6 * R(), (nearBeach ? 0.14 : 0.12 + 0.18 * R()) * fade(px, pz));
    }
  for (const tab of [amE, cuE])
    for (let z = tab.k0 + 200; z < tab.k1 - 200; z += 22) {
      if (R() < 0.35) continue;
      const x = tab.at(z) - 20 - R() * 30;
      P.add([x, 0, z], 6 + 3 * R(), (0.14 + 0.16 * R()) * fade(x, z));
    }
  // mainland: fields and pine on a county-road grid, a town at St. Marys, Yulee-side subdivisions
  paintLand(L, P, R, 33, fade, {
    x0: X0,
    z0: Z0,
    x1: -1100,
    z1: Z1,
    theta: 0.06,
    spacing: [1500, 2600],
    parcel: [200, 700],
    free: (x, z) => onMain(x, z, 90) && !dev.get(x, z) && Math.abs(x + 6180) > 45,
    forest: 0.3,
  });
  for (let k = 0; k < 2200; k++) {
    const x = lerp(X0, -1200, R());
    const z = lerp(Z0, Z1, R());
    if (!onMain(x, z, 40) || dev.get(x, z)) continue;
    const near = main.at(z) - x < 400;
    if (!near && R() < 0.6) continue;
    P.add([x, 0, z], 9 + 6 * R(), (0.12 + 0.16 * R()) * fade(x, z));
  }
  town(L, P, R, fade, [-5200, -16500], 0.05, 6, (x, z) => onMain(x, z, 60));

  return {
    lines: [L.build()],
    points: [P.build()],
    anchors: {
      dropZone,
      kfhb: [KFHB[0], 0, KFHB[1]],
      fernandina: [700, 0, -8030],
      beach: [amE.at(dropZone[2]), 0, dropZone[2]],
      mainBeach: [amE.at(-8420), 0, -8420],
      fortClinch: [3350, 0, -12180],
      bridge: [riv.at(-4280), 22, -4280],
      jetties: [8250, 0, -12850],
    },
  };
}

/* ======================================================================= 5. skydiver */

const v3sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const v3len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const v3norm = (a: Vec3): Vec3 => {
  const l = v3len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const v3cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

interface Station {
  c: Vec3;
  u: Vec3;
  v: Vec3;
  ru: number;
  rv: number;
}

/**
 * Lofts rings through stations: ring outlines, a few longitudinal lines and a closed solid skin
 * (so the far side of the body is hidden — the hidden-line look).
 */
function loft(L: Lines, S: Solids, st: Station[], o: { n?: number; ringAlpha?: number; ringsAt?: number[]; long?: number[]; longAlpha?: number; caps?: boolean } = {}) {
  const n = o.n ?? 12;
  const rings = st.map((s) =>
    Array.from({ length: n }, (_, k) => {
      const t = (k / n) * TAU;
      const cu = Math.cos(t) * s.ru;
      const sv = Math.sin(t) * s.rv;
      return [s.c[0] + s.u[0] * cu + s.v[0] * sv, s.c[1] + s.u[1] * cu + s.v[1] * sv, s.c[2] + s.u[2] * cu + s.v[2] * sv] as Vec3;
    }),
  );
  for (const i of o.ringsAt ?? st.map((_, i) => i)) L.poly(rings[i], true, o.ringAlpha ?? 0.6);
  for (const k of o.long ?? [0, n / 4, n / 2, (3 * n) / 4]) {
    const line = rings.map((r) => r[Math.round(k) % n]);
    L.poly(line, false, o.longAlpha ?? 0.9);
  }
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < n; k++) S.quad(rings[i][k], rings[i][(k + 1) % n], rings[i + 1][(k + 1) % n], rings[i + 1][k]);
  if (o.caps !== false)
    for (const r of [rings[0], rings[rings.length - 1]]) {
      const c = r.reduce<Vec3>((acc, p) => [acc[0] + p[0] / n, acc[1] + p[1] / n, acc[2] + p[2] / n], [0, 0, 0]);
      for (let k = 0; k < n; k++) S.tri(c, r[k], r[(k + 1) % n]);
    }
}

/** A limb segment a→b with radii ra→rb. Rings use `up` to keep a consistent orientation. */
function limb(L: Lines, S: Solids, a: Vec3, b: Vec3, ra: number, rb: number, extraRings: number[] = [], up: Vec3 = [0, 1, 0]) {
  const d = v3norm(v3sub(b, a));
  let u = v3cross(d, up);
  if (v3len(u) < 1e-3) u = v3cross(d, [1, 0, 0]);
  u = v3norm(u);
  const v = v3norm(v3cross(u, d));
  const ts = [0, ...extraRings, 1];
  const st = ts.map((t) => ({ c: [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)] as Vec3, u, v, ru: lerp(ra, rb, t), rv: lerp(ra, rb, t) }));
  loft(L, S, st, { n: 10, ringAlpha: 0.55, ringsAt: [0, ts.length - 1], long: [0, 2.5, 5, 7.5], longAlpha: 0.92 });
}

/**
 * A skydiver in a stable belly-to-earth box: arched torso, arms up and forward, knees bent with the
 * shins raised, a rig on the back (reserve / main split, BOC pouch, leg straps). Lines plus a closed
 * black skin so it reads as a clean silhouette over the terrain.
 */
export function buildSkydiver(): SceneGeo {
  const L = new Lines();
  const S = new Solids();
  const X: Vec3 = [1, 0, 0];
  const Y: Vec3 = [0, 1, 0];
  // torso: neck → shoulders → chest → waist → hips → seat (arched: hips low, shoulders high)
  loft(
    L,
    S,
    [
      { c: [0, 0.07, -0.33], u: X, v: Y, ru: 0.07, rv: 0.06 },
      { c: [0, 0.05, -0.24], u: X, v: Y, ru: 0.21, rv: 0.11 },
      { c: [0, 0.0, -0.02], u: X, v: Y, ru: 0.19, rv: 0.12 },
      { c: [0, -0.05, 0.18], u: X, v: Y, ru: 0.15, rv: 0.1 },
      { c: [0, -0.07, 0.33], u: X, v: Y, ru: 0.17, rv: 0.11 },
      { c: [0, -0.04, 0.42], u: X, v: Y, ru: 0.12, rv: 0.08 },
    ],
    { n: 16, ringAlpha: 0.5, ringsAt: [1, 4], long: [0, 4, 8, 12], longAlpha: 0.95 },
  );
  // head (helmet) and goggles
  const hc: Vec3 = [0, 0.14, -0.45];
  const head: Station[] = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1].map((t) => {
    const r = 0.115 * Math.sqrt(Math.max(0.02, 1 - t * t));
    return { c: [hc[0], hc[1], hc[2] + t * 0.115] as Vec3, u: X, v: Y, ru: r, rv: r };
  });
  loft(L, S, head, { n: 14, ringAlpha: 0.7, ringsAt: [3], long: [0, 3.5, 7, 10.5], longAlpha: 0.85 });
  L.poly([-0.07, -0.035, 0, 0.035, 0.07].map((x) => [x, hc[1] + 0.02 - Math.abs(x) * 0.3, hc[2] - 0.105] as Vec3), false, 0.8);
  // arms: upper arm out to the side, forearm forward, flat hands
  for (const s of [-1, 1]) {
    const sh: Vec3 = [0.2 * s, 0.07, -0.21];
    const el: Vec3 = [0.5 * s, 0.13, -0.34];
    const ha: Vec3 = [0.55 * s, 0.2, -0.66];
    limb(L, S, sh, el, 0.055, 0.045, [0.5]);
    limb(L, S, el, ha, 0.045, 0.035);
    loft(L, S, [
      { c: [ha[0], ha[1], ha[2] - 0.01], u: X, v: Y, ru: 0.03, rv: 0.015 },
      { c: [ha[0], ha[1] + 0.01, ha[2] - 0.07], u: X, v: Y, ru: 0.05, rv: 0.02 },
      { c: [ha[0], ha[1] + 0.02, ha[2] - 0.13], u: X, v: Y, ru: 0.03, rv: 0.012 },
    ], { n: 8, ringAlpha: 0.5, ringsAt: [], long: [0, 4], longAlpha: 0.85 });
    // legs: thighs spread, knees bent ~100°, shins raised, pointed feet
    const hip: Vec3 = [0.11 * s, -0.06, 0.38];
    const kn: Vec3 = [0.31 * s, -0.02, 0.78];
    const an: Vec3 = [0.36 * s, 0.25, 1.09];
    const toe: Vec3 = [0.38 * s, 0.27, 1.25];
    limb(L, S, hip, kn, 0.085, 0.06, [0.18, 0.5]);
    limb(L, S, kn, an, 0.06, 0.04, [0.5]);
    limb(L, S, an, toe, 0.045, 0.03);
    // leg strap
    const ls: Vec3 = [lerp(hip[0], kn[0], 0.18), lerp(hip[1], kn[1], 0.18) + 0.005, lerp(hip[2], kn[2], 0.18)];
    const d = v3norm(v3sub(kn, hip));
    const u = v3norm(v3cross(d, [0, 1, 0]));
    const v = v3cross(u, d);
    const ring: Vec3[] = [];
    for (let k = 0; k < 12; k++) {
      const t = (k / 12) * TAU;
      ring.push([ls[0] + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * 0.092, ls[1] + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * 0.092, ls[2] + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * 0.092]);
    }
    L.poly(ring, true, 0.8);
  }
  // rig: container on the back, reserve on top of the main, BOC pouch, main lift webs
  const cy = 0.19;
  loft(
    L,
    S,
    [
      { c: [0, cy, -0.27], u: X, v: Y, ru: 0.13, rv: 0.05 },
      { c: [0, cy + 0.01, -0.24], u: X, v: Y, ru: 0.18, rv: 0.085 },
      { c: [0, cy, 0.16], u: X, v: Y, ru: 0.18, rv: 0.085 },
      { c: [0, cy - 0.01, 0.22], u: X, v: Y, ru: 0.14, rv: 0.06 },
    ],
    { n: 8, ringAlpha: 0.95, ringsAt: [1, 2], long: [1, 3, 5, 7], longAlpha: 1 },
  );
  const top = cy + 0.095;
  L.poly([[-0.17, top - 0.01, -0.05], [0, top, -0.06], [0.17, top - 0.01, -0.05]], false, 0.85);
  L.seg([0, top + 0.002, -0.2], [0, top + 0.002, -0.1], 0.7);
  const boc: Vec3[] = [];
  for (let k = 0; k < 10; k++) {
    const t = (k / 10) * TAU;
    boc.push([Math.cos(t) * 0.035, top - 0.004, 0.1 + Math.sin(t) * 0.035]);
  }
  L.poly(boc, true, 0.75);
  for (const s of [-1, 1]) {
    L.poly([[0.13 * s, cy + 0.06, -0.26], [0.16 * s, 0.11, -0.3], [0.17 * s, 0.0, -0.27], [0.13 * s, -0.12, -0.16]], false, 0.7);
  }
  return { lines: [L.build()], solids: [S.build()], anchors: { chest: [0, 0, 0], head: hc, rig: [0, top, 0] } };
}

/* ============================================================================ 6. sun */

/**
 * The sunrise disc as a precise instrument-like drawing: a double rim, fine radial rays in a
 * dial hierarchy with organic length variation, and a few concentric corona arcs.
 */
export function buildSun(): SceneGeo {
  const L = new Lines();
  const R = rng(1361);
  const arc = (r: number, a0: number, a1: number, alpha: number | [number, number], step = 2.5) => {
    const n = Math.max(8, Math.ceil((Math.abs(a1 - a0) * r) / step));
    for (let i = 0; i < n; i++) {
      const t0 = a0 + ((a1 - a0) * i) / n;
      const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
      const al: [number, number] = typeof alpha === "number" ? [alpha, alpha] : [lerp(alpha[0], alpha[1], i / n), lerp(alpha[0], alpha[1], (i + 1) / n)];
      L.seg([Math.cos(t0) * r, Math.sin(t0) * r, 0], [Math.cos(t1) * r, Math.sin(t1) * r, 0], al);
    }
  };
  arc(60, 0, TAU, 1, 1.6);
  arc(56.5, 0, TAU, 0.42, 1.8);
  arc(47, 0, TAU, 0.12, 2.2);
  // rays: dial hierarchy (every 45°, 15°, 7.5°, 2.5°) with smooth organic variation
  const n = 144;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const major = i % 18 === 0;
    const mid = i % 6 === 0;
    const minor = i % 3 === 0;
    const org = 0.75 + 0.5 * fbm2(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2 + 5, 71, 3);
    const r0 = 65;
    const len = (major ? 150 : mid ? 62 : minor ? 30 : 14) * org * (0.92 + 0.16 * R());
    const a0 = major ? 0.95 : mid ? 0.8 : minor ? 0.62 : 0.45;
    L.seg([Math.cos(a) * r0, Math.sin(a) * r0, 0], [Math.cos(a) * (r0 + len), Math.sin(a) * (r0 + len), 0], [a0, major ? 0 : a0 * 0.2]);
  }
  // corona arcs
  for (const [r, segs, alpha] of [
    [92, 2, 0.34],
    [118, 5, 0.24],
    [150, 7, 0.16],
  ] as [number, number, number][]) {
    for (let k = 0; k < segs; k++) {
      const c = (k / segs) * TAU + R() * 0.6;
      const w = (TAU / segs) * (0.35 + 0.35 * R());
      arc(r, c - w / 2, c + w / 2, [alpha * 0.2, alpha]);
      arc(r, c, c + w / 2, [alpha, alpha * 0.2]);
    }
  }
  // fine ticks on the inner corona ring
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const l = i % 6 === 0 ? 5 : 2.5;
    L.seg([Math.cos(a) * 92, Math.sin(a) * 92, 0], [Math.cos(a) * (92 + l), Math.sin(a) * (92 + l), 0], 0.28);
  }
  return { lines: [L.build()], anchors: { center: [0, 0, 0] } };
}
