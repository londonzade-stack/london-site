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
 *   buildCloud      centred on the origin, long axis along z, flat base at y = −height/2. Points grow
 *                   with the cloud once its budget is capped (towers stay as solid as small cumulus);
 *                   big clouds (length ≥ 1500, the ones we fly through) spend more on the interior.
 *   buildCloudDeck  Worley billow cells (600–1500 m, 150–300 m relief): crevice floor y ≈ −190, crowns
 *                   up to ≈ +120 (a few turrets ≈ +170), median top ≈ 0; 160k fine points (6–15 m) lit
 *                   from +x plus faint contour crescents on the inner billows. Fills a disc of
 *                   diameter `size`: uniform area sampling with a mild centre bias, overcast in the
 *                   middle, breaking up and fading out toward the rim (no hard edge, no hot spot).
 *   buildCoast      x east, z south (north = −z), ground y = 0. Amelia Island's beach runs north–south
 *                   at x ≈ +3800…4500; KFHB's runway triangle is centred on (1000, −1500); the Amelia
 *                   River / ICW marsh lies west of the island (x ≈ −4600…−400). Extent x −6200…16000,
 *                   z −22500…10500. The west edge is crisp: the mainland ends at US 17 (a straight
 *                   divided highway with the CSX line beside it at x = −6200), so the inland farmland
 *                   tile can abut it there (buildFarmland(…, { crisp: ["e"] }) with its east edge at
 *                   x = −6200); only the St. Marys River runs on past it, fading within 600 m. The other
 *                   edges fade over their last 2–3.5 km.
 *                   Anchors: dropZone (the DZ landing target at KFHB), kfhb, fernandina, beach (abeam
 *                   the DZ), mainBeach, fortClinch, bridge (A1A span, deck height), jetties.
 *   buildFarmland   centred on the origin, size × size, ground y = 0; content fades out over the
 *                   last min(3000, 12 % of size) meters of every edge, except edges listed in
 *                   `crisp` ("e" = +x, "w" = −x, "n" = −z, "s" = +z), where it stops 40 m short.
 *   buildSkydiver   origin at the chest, belly toward −y, head toward −z, ≈ 1.8 m head to toe; lines
 *                   plus a closed black skin (solids) so it reads as a clean silhouette up close.
 *   buildSun        x-y plane facing +z, rim radius 60 filled with an engraving hatch, longest rays out
 *                   to ≈ 215. Nothing reaches below y ≈ −62 except the (slightly dimmer) lower rim, so
 *                   the disc never draws over the deck when parked above its horizon.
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
// Math.hypot is several times slower than a plain square root in V8, and these sit in the hot loops
const hyp2 = (a: number, b: number) => Math.sqrt(a * a + b * b);
const hyp3 = (a: number, b: number, c: number) => Math.sqrt(a * a + b * b + c * c);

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
    let d = hyp2(bx - ax, bz - az);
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
  if (hyp2(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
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
    const l = hyp2(tx, tz) || 1;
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
    const d = hyp2(bx - ax, bz - az);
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
  const d = hyp2(b[0] - a[0], b[1] - a[1]);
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

/**
 * Splits a polyline into the runs where ok() holds, ending each run exactly on the boundary (found by
 * bisection), so a clipped road meets a shoreline or a tile edge instead of stopping short of it.
 */
function clipRuns(pts: P2[], ok: (x: number, z: number) => boolean): P2[][] {
  const out: P2[][] = [];
  let run: P2[] = [];
  const edgeAt = (a: P2, b: P2): P2 => {
    // a is inside, b outside
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 10; k++) {
      const m = (lo + hi) / 2;
      if (ok(lerp(a[0], b[0], m), lerp(a[1], b[1], m))) lo = m;
      else hi = m;
    }
    return [lerp(a[0], b[0], lo), lerp(a[1], b[1], lo)];
  };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const inP = ok(p[0], p[1]);
    if (inP) {
      if (!run.length && i > 0) run.push(edgeAt(p, pts[i - 1]));
      run.push(p);
    } else if (run.length) {
      run.push(edgeAt(run[run.length - 1], p));
      if (run.length > 1) out.push(run);
      run = [];
    }
  }
  if (run.length > 1) out.push(run);
  return out;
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
          const dd = Math.max(0, hyp2(cx - px, cz - pz) - extra);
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

/**
 * Sine-generated meander (the shape real rivers and tidal creeks take). Angles from +x toward +z.
 * The wavelength drifts ±60 % along the course and the amplitude regularly drops to zero, so bends come
 * in irregular trains separated by straight reaches (a constant sine reads as a cartoon squiggle).
 */
function meander(start: P2, heading: number, length: number, R: Rnd, o: { step: number; amp: number; wl: number; wander?: number; irregular?: number; seed: number; stop?: (x: number, z: number, s: number) => boolean }): P2[] {
  const pts: P2[] = [start];
  let x = start[0];
  let z = start[1];
  let ph = R() * TAU;
  for (let s = o.step; s <= length; s += o.step) {
    const irr = o.irregular ?? 0;
    const wl = o.wl * (0.4 + 1.2 * clamp01(0.5 + 2.2 * (fbm2(s / (o.wl * (1.1 - 0.2 * irr)), 1.3, o.seed, 2) - 0.5)));
    // amplitude envelope: bends swell and die away; below ≈ 0.3 of the noise range the reach runs straight
    const env = smooth(0.34 - 0.06 * irr, 0.66, fbm2(s / (o.wl * (1.9 - 0.6 * irr)), 4.7, o.seed + 1, 2));
    const amp = o.amp * (0.25 + 1.05 * env) * env;
    ph += (TAU * o.step) / wl;
    // a touch of third harmonic skews the loops (Kinoshita) so they are not mirror-symmetric
    const h = heading + amp * (Math.sin(ph) + 0.16 * Math.cos(3 * ph)) + (o.wander ?? 0) * (fbm2(s / (o.wl * 4), 8.1, o.seed + 2, 2) - 0.5) * 2;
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
    // tall domes get proportionally fat (towering cumulus, not pagodas)
    const rx = Math.min(wid * 0.45, Math.max(wid * (0.24 + 0.12 * R()), ry * 0.78));
    const rz = Math.min(len * 0.4, Math.max(len * (0.55 / nT + 0.05 * R()), ry * 0.72));
    domes.push(add([(R() - 0.5) * wid * 0.3, base + ry * 0.82, (t - 0.5) * len * 0.8 + (R() - 0.5) * len * 0.05, rx, ry, rz]));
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
  // Point budget grows with volume (towering cumulus get a bigger cap); once it is capped, the points
  // grow instead (k) so the stipple covers the same fraction of a big cloud's skin as a small one's.
  const target = Math.round(Math.min(hgt > 800 ? 40000 : 25000, Math.max(9000, 20000 * Math.sqrt((len * wid * hgt) / (900 * 600 * 260)))));
  const ellArea = (a: number, b: number, c: number) => Math.pow((Math.pow(a * b, 1.6075) + Math.pow(a * c, 1.6075) + Math.pow(b * c, 1.6075)) / 3, 1 / 1.6075);
  const k = Math.min(2.5, Math.max(1, Math.sqrt((ellArea(len / 2, wid / 2, hgt / 2) / ellArea(450, 300, 130)) * (20000 / target))));
  // Big clouds are the ones we fly through: give the volume more of the budget so, from inside, the
  // interior glow outshines the lit shells of the domes downstream.
  const fIn = 0.28 + 0.17 * smooth(900, 1500, len);
  const skinA = 1 - 0.2 * smooth(1100, 1500, len);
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
  const cdf = new Float64Array(nb);
  blobs.forEach((b, i) => (cdf[i] = (i ? cdf[i - 1] : 0) + (b[3] * b[4] + b[4] * b[5] + b[3] * b[5]) * (0.04 + exposed[i])));
  const pick = () => {
    const r = R() * cdf[nb - 1];
    let lo = 0;
    let hi = nb - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cdf[m] < r) lo = m + 1;
      else hi = m;
    }
    return lo;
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
    const nl = hyp3(nx, ny, nzz);
    nx /= nl;
    ny /= nl;
    nzz /= nl;
    const lam = Math.max(0, nx * Lx + ny * Ly + nzz * Lz);
    if (shade && R() > 0.22 + 0.78 * lam) return null;
    let x = b[0] + b[3] * ux * (1 - depth);
    let y = b[1] + b[4] * uy * (1 - depth);
    let z = b[2] + b[5] * uz * (1 - depth);
    if (field(x, y, z, bi) > 0.1) return null; // buried in another lobe (cheap test before the noise)
    const bump = (fbm3(x / ns, y / ns, z / ns, seed, 2) - 0.5) * ns * 1.3;
    x += nx * bump;
    y += ny * bump;
    z += nzz * bump;
    if (y < floorAt(x, z)) return null;
    return [x, y, z, lam];
  };

  // 1. the lit skin of every lobe (most of the points: it is what draws the cauliflower)
  let guard = 0;
  const nShell = Math.round(target * (0.85 - fIn));
  while (P.count < nShell && guard++ < nShell * 20) {
    const depth = 0.1 * R() * R();
    const s = surface(depth, true);
    if (!s) continue;
    P.add([s[0], s[1], s[2]], (1.6 + 4.6 * Math.pow(R(), 1.3)) * k, (0.55 + 0.25 * R()) * (0.3 + 0.7 * s[3]) * (1 - 3 * depth) * skinA);
  }
  // 2. a softer interior so flying through still has volume
  const nIn = P.count + Math.round(target * fIn);
  guard = 0;
  while (P.count < nIn && guard++ < target * 20) {
    const x = (R() * 2 - 1) * wid * 0.55;
    const z = (R() * 2 - 1) * len * 0.56;
    const y = base + R() * hgt * 1.15;
    if (y < floorAt(x, z) || field(x, y, z) < 0.12) continue;
    P.add([x, y, z], (3.5 + 4.5 * R()) * k, (0.2 + 0.16 * R()) * (0.6 + 0.4 * smooth(base, base + hgt, y)));
  }
  // 3. the flat, shadowed base
  const nBase = P.count + Math.round(target * 0.1);
  guard = 0;
  while (P.count < nBase && guard++ < target * 20) {
    const x = (R() * 2 - 1) * wid * 0.55;
    const z = (R() * 2 - 1) * len * 0.56;
    const y = floorAt(x, z) + R() * hgt * 0.03;
    if (field(x, y, z) < 0.05) continue;
    P.add([x, y, z], (1.6 + 3 * R()) * k, 0.24 + 0.14 * R());
  }
  // 4. loose wisps just outside the skin
  guard = 0;
  while (P.count < target && guard++ < target * 20) {
    const s = surface(-0.03 - 0.1 * R(), false);
    if (!s) continue;
    P.add([s[0], s[1], s[2]], (3 + 5 * R()) * k, (0.07 + 0.09 * R()) * (0.4 + 0.6 * s[3]));
  }
  return { points: [P.build()], anchors: { center: [0, 0, 0], base: [0, base, 0] } };
}

/* ======================================================================= 2. cloud deck */

/**
 * A stratocumulus deck seen from jet altitude, drawn like a survey of the cloud tops: Worley-style
 * billow cells (domed caps 600–1500 m across with 150–300 m of relief) crowned by smaller turrets, a
 * fine stipple that is brightest on the crests facing the +x sunrise and dark in the crevices between
 * cells, and faint iso-height contours on the nearer billows. Overcast in the middle, breaking up and
 * fading out toward the rim. Points are spread uniformly over the disc (r = half·√u); the "denser where
 * the camera flies" bias is an acceptance weight, so there is no hot spot at the centre.
 */
export function buildCloudDeck(seed: number, opts: { size?: number } = {}): SceneGeo {
  const size = opts.size ?? 30000;
  const half = size / 2;
  const R = rng(0x85ebca6b ^ Math.imul(seed + 3, 104729));
  const P = new Points();
  const L = new Lines();
  const BASE = -190; // crevice floor; crests reach ≈ −40…+110, so the tops sit around y = 0
  // light from +x (the sunrise), low: crests facing it light up, the lee slopes and crevices stay dark
  const Lx = 0.8;
  const Ly = 0.56;
  const Lz = -0.2;

  // where the deck is closed: overcast in the middle, broken toward the rim
  const T = -0.3;
  const cover = (x: number, z: number) => {
    const r = hyp2(x, z) / half;
    return 0.45 * nz2(x / 6500, z / 6500, seed, 3) + 0.3 * nz2(x / 2400, z / 2400, seed + 5, 3) + (1 - r * r) - 0.32;
  };

  // Billows: one domed cap per jittered grid cell (Worley cells); thin cover shrinks and flattens them.
  const SP = 950;
  const nG = Math.ceil(size / SP) + 3;
  const g0 = -(nG * SP) / 2;
  const CX = new Float64Array(nG * nG);
  const CZ = new Float64Array(nG * nG);
  const CR = new Float64Array(nG * nG);
  const CH = new Float64Array(nG * nG);
  for (let j = 0; j < nG; j++)
    for (let i = 0; i < nG; i++) {
      const c = j * nG + i;
      CX[c] = g0 + (i + 0.5 + (R() - 0.5) * 0.75) * SP;
      CZ[c] = g0 + (j + 0.5 + (R() - 0.5) * 0.75) * SP;
      const rr = SP * (0.5 + 0.34 * R());
      const hh = 150 + 150 * R();
      const cv = cover(CX[c], CZ[c]);
      if (cv < T || hyp2(CX[c], CZ[c]) > half) continue;
      const w = smooth(T, T + 0.9, cv);
      CR[c] = rr * (0.55 + 0.45 * w);
      CH[c] = (hh + 20) * (0.72 + 0.28 * w);
    }
  // Turrets: a finer octave of small domes on the upper slopes of the billows (cauliflower tops).
  const ST = 330;
  const nT = Math.ceil(size / ST) + 3;
  const t0 = -(nT * ST) / 2;
  const TX = new Float64Array(nT * nT);
  const TZ = new Float64Array(nT * nT);
  const TR = new Float64Array(nT * nT);
  const TH = new Float64Array(nT * nT);
  for (let j = 0; j < nT; j++)
    for (let i = 0; i < nT; i++) {
      const c = j * nT + i;
      TX[c] = t0 + (i + 0.5 + (R() - 0.5) * 0.8) * ST;
      TZ[c] = t0 + (j + 0.5 + (R() - 0.5) * 0.8) * ST;
      TR[c] = ST * (0.36 + 0.3 * R());
      TH[c] = R() < 0.18 ? 0 : 16 + 44 * R();
    }

  /** Highest billow cap over (x, z), optionally ignoring one: [height above BASE, cell, q = 1 − d²/r²]. */
  const sv: [number, number, number] = [0, -1, 0];
  const billow = (x: number, z: number, skip = -1) => {
    const gi = Math.floor((x - g0) / SP);
    const gj = Math.floor((z - g0) / SP);
    sv[0] = 0;
    sv[1] = -1;
    sv[2] = 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const i = gi + di;
        const j = gj + dj;
        if (i < 0 || j < 0 || i >= nG || j >= nG) continue;
        const c = j * nG + i;
        if (!CH[c] || c === skip) continue;
        const dx = x - CX[c];
        const dz = z - CZ[c];
        const q = 1 - (dx * dx + dz * dz) / (CR[c] * CR[c]);
        if (q <= 0) continue;
        const h = CH[c] * Math.sqrt(q);
        if (h > sv[0]) {
          sv[0] = h;
          sv[1] = c;
          sv[2] = q;
        }
      }
    return sv;
  };
  /** Turret relief over (x, z): [height, ∂h/∂x, ∂h/∂z]. */
  const tv: [number, number, number] = [0, 0, 0];
  const turret = (x: number, z: number) => {
    const gi = Math.floor((x - t0) / ST);
    const gj = Math.floor((z - t0) / ST);
    tv[0] = 0;
    tv[1] = 0;
    tv[2] = 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const i = gi + di;
        const j = gj + dj;
        if (i < 0 || j < 0 || i >= nT || j >= nT) continue;
        const c = j * nT + i;
        if (!TH[c]) continue;
        const dx = x - TX[c];
        const dz = z - TZ[c];
        const r2 = TR[c] * TR[c];
        const q = 1 - (dx * dx + dz * dz) / r2;
        if (q <= 0) continue;
        const sq = Math.sqrt(q);
        const h = TH[c] * sq;
        if (h > tv[0]) {
          const g = TH[c] / (r2 * Math.max(0.15, sq));
          tv[0] = h;
          tv[1] = -dx * g;
          tv[2] = -dz * g;
        }
      }
    return tv;
  };

  // ---- stipple: uniform over the disc, thinned by the centre bias, the cover and the light
  const target = Math.round(160000 * Math.min(1, size / 46000));
  let guard = 0;
  while (P.count < target && guard++ < target * 14) {
    const r = half * Math.sqrt(R());
    const a = R() * TAU;
    // denser where the camera flies (the middle), never a hot spot: flat inside ≈ 0.3·half
    if (R() > 0.22 + 0.78 * smooth(half * 0.98, half * 0.3, r)) continue;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const b = billow(x, z);
    if (b[1] < 0) continue; // a gap in the deck
    const c = b[1];
    const H = CH[c];
    const crest = Math.sqrt(b[2]); // 0 at the cell's edge (crevice), 1 on its crown
    const sq = Math.max(0.14, crest);
    const g = H / (CR[c] * CR[c] * sq);
    let gx = -(x - CX[c]) * g;
    let gz = -(z - CZ[c]) * g;
    let y = BASE + b[0];
    const tw = smooth(0.2, 0.65, crest);
    if (tw > 0) {
      const t = turret(x, z);
      y += t[0] * tw;
      gx += t[1] * tw;
      gz += t[2] * tw;
    }
    const nl = Math.sqrt(gx * gx + 1 + gz * gz);
    const lam = Math.max(0, (-gx * Lx + Ly - gz * Lz) / nl);
    // the stipple gathers on the lit crests (rim light toward the sunrise); lee slopes stay nearly empty
    if (R() > 0.2 + 0.8 * lam * lam * (0.45 + 0.55 * crest)) continue;
    const ao = smooth(0.05, 0.6, crest); // crevices between cells stay dark
    const rim = smooth(half, half * 0.6, r);
    const a0 = (0.12 + 0.28 * lam * (0.35 + 0.65 * ao)) * (0.75 + 0.25 * ao) * (0.4 + 0.6 * rim);
    // each surface sample seeds a small clump (cloud texture is clumpy, and it keeps the build fast)
    const nc = 1 + Math.floor(R() * 3.4);
    for (let k = 0; k < nc && P.count < target; k++) {
      const dep = Math.pow(R(), 3);
      const ox = k ? (R() - 0.5) * 30 : 0;
      const oz = k ? (R() - 0.5) * 30 : 0;
      // clump points ride the tangent plane of the sample (gx, gz = surface slope)
      P.add([x + ox, y + gx * ox + gz * oz - 50 * dep, z + oz], 6 + 9 * Math.pow(R(), 2), a0 * (1 - 0.45 * dep) * (k ? 0.85 + 0.15 * R() : 1));
    }
  }

  // ---- iso-height contours on the nearer billows, drawn as engraving strokes: each follows the lumpy
  // (turreted) surface, is brightest where it faces the light and fades out on the lee side, so a
  // billow reads as a stack of rim-lit crescents rather than a closed target ring
  for (let c = 0; c < nG * nG; c++) {
    const H = CH[c];
    const rc = Math.sqrt(CX[c] * CX[c] + CZ[c] * CZ[c]);
    if (H < 100 || rc > half * 0.62) continue;
    const rim = smooth(half * 0.62, half * 0.28, rc);
    const r2 = CR[c] * CR[c];
    for (const f of H > 230 ? [0.32, 0.56, 0.76, 0.91] : H > 160 ? [0.42, 0.68, 0.88] : [0.55, 0.85]) {
      const lvl = f * H;
      const rho0 = CR[c] * Math.sqrt(1 - f * f);
      const n = Math.max(18, Math.round(rho0 / 16));
      const ring: [number, number, number][] = [];
      for (let i = 0; i <= n; i++) {
        const th = (i / n) * TAU;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        // walk out from the bare cap's contour while turrets hold the surface above this level
        let rho = rho0;
        for (let k = 0; k < 12; k++) {
          const t = rho + 10;
          const q = 1 - (t * t) / r2;
          if (q <= 0) break;
          const sq = Math.sqrt(q);
          const tw = smooth(0.2, 0.65, sq);
          if (H * sq + (tw > 0 ? turret(CX[c] + ct * t, CZ[c] + st * t)[0] * tw : 0) < lvl) break;
          rho = t;
        }
        const x = CX[c] + ct * rho;
        const z = CZ[c] + st * rho;
        const q = Math.max(0.02, 1 - (rho * rho) / r2);
        const slope = (H * rho) / (r2 * Math.sqrt(q));
        const lam = Math.max(0, (ct * slope * Lx + Ly + st * slope * Lz) / Math.sqrt(slope * slope + 1));
        const hidden = billow(x, z, c)[0] > lvl - 2;
        ring.push([x, z, hidden ? -1 : 0.36 * Math.pow(lam, 1.6) * (0.35 + 0.65 * f * f) * rim]);
      }
      for (let i = 0; i < n; i++) {
        const p = ring[i];
        const q = ring[i + 1];
        if (p[2] < 0 || q[2] < 0 || (p[2] < 0.012 && q[2] < 0.012)) continue;
        L.seg([p[0], BASE + lvl, p[1]], [q[0], BASE + lvl, q[1]], [p[2], q[2]]);
      }
    }
  }
  // ---- the bigger turrets on the crowns get a draped, lit-side crescent of their own (cauliflower)
  for (let c = 0; c < nT * nT; c++) {
    if (TH[c] < 30) continue;
    const rc = Math.sqrt(TX[c] * TX[c] + TZ[c] * TZ[c]);
    if (rc > half * 0.45) continue;
    const b = billow(TX[c], TZ[c]);
    if (b[1] < 0) continue;
    const tw0 = smooth(0.2, 0.65, Math.sqrt(b[2]));
    if (tw0 < 0.75) continue;
    const rim = smooth(half * 0.45, half * 0.2, rc) * tw0;
    // a level ring half-way up the turret (draping it over the billow let it hang into crevices)
    const rr = TR[c] * 0.6;
    const y = BASE + b[0] + TH[c] * tw0 * 0.8;
    const slope = (TH[c] * 0.6) / (TR[c] * 0.8);
    let prev: [number, number, number] | null = null;
    for (let i = 0; i <= 12; i++) {
      const th = (i / 12) * TAU;
      const x = TX[c] + Math.cos(th) * rr;
      const z = TZ[c] + Math.sin(th) * rr;
      const lam = Math.max(0, (Math.cos(th) * slope * Lx + Ly + Math.sin(th) * slope * Lz) / Math.sqrt(slope * slope + 1));
      const a = 0.24 * Math.pow(lam, 2) * rim;
      if (prev && (prev[2] > 0.012 || a > 0.012)) L.seg([prev[0], y, prev[1]], [x, y, z], [prev[2], a]);
      prev = [x, z, a];
    }
  }
  return { lines: [L.build()], points: [P.build()], anchors: { center: [0, 0, 0] } };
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

const dist = (a: P2, b: P2) => hyp2(a[0] - b[0], a[1] - b[1]);

/** Shrinks a convex quad toward its centre by `d` meters per edge. */
function inset(q: Quad, d: number): Quad {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cz = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  return q.map(([x, z]) => {
    const dx = cx - x;
    const dz = cz - z;
    const l = hyp2(dx, dz) || 1;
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
        for (const run of clipRuns(resample(pts, 240), ok)) roads.push(run);
      }
    }
  for (const r of roads) gpoly(L, r, 0.3, fade);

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
        const pField = near ? 0 : 0.02 + 0.3 * farm;
        const pPast = near ? 0 : 0.015 + 0.05 * farm;
        const pCut = near ? 0 : 0.05 * (1 - farm);
        const pPine = near ? 0 : 0.08 + 0.06 * (1 - farm) - 0.04 * farm;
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
          gpoly(L, pq, 0.22 + 0.1 * R(), fade, 0, true);
          const sq = Math.min(a, b) / Math.max(a, b);
          if (sq > 0.72 && Math.min(a, b) > 280 && R() < 0.08) {
            const rr = Math.min(a, b) * 0.47;
            gpoly(L, garc(c[0], c[1], rr, 0, TAU, 40), 0.34, fade, 0);
            gpoly(L, garc(c[0], c[1], rr * 0.6, 0, TAU, 40), 0.08, fade, 0);
            const ang = R() * TAU;
            gpoly(L, [c, [c[0] + Math.cos(ang) * rr, c[1] + Math.sin(ang) * rr]], 0.26, fade);
          } else if (R() < rowsProb) rows(36 + R() * 16, 0.06 + 0.03 * R(), 10, a >= b);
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
          gpoly(L, pq, 0.09, fade, 0, true);
          if (R() < 0.5) rows(66, 0.04, 8, R() < 0.5);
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
      const core = 1 - hyp2(i - blocks / 2 + 0.5, j - blocks / 2 + 0.5) / (blocks * 0.75);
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
export function buildFarmland(seed: number, opts: { size?: number; crisp?: ("e" | "w" | "n" | "s")[] } = {}): SceneGeo {
  const size = opts.size ?? 40000;
  const half = size / 2;
  const R = rng(Math.imul(seed + 7, 0x2c1b3c6d) ^ 0x51ed27);
  const L = new Lines();
  const P = new Points();
  const fw = Math.min(3000, size * 0.12);
  // Edges listed in `crisp` (e = +x, w = −x, n = −z, s = +z) do not fade: the tile stops dead there, 40 m
  // short of the line, so it can abut another tile along a road instead of cross-fading two patterns.
  const crisp = new Set(opts.crisp ?? []);
  const edge = (d: number, hard: boolean) => (hard ? (d > 40 ? 1 : 0) : smooth(0, fw, d));
  const fade: Fade = (x, z) => edge(half - x, crisp.has("e")) * edge(half + x, crisp.has("w")) * edge(half + z, crisp.has("n")) * edge(half - z, crisp.has("s"));
  const inside = (x: number, z: number) => Math.abs(x) < half && Math.abs(z) < half && fade(x, z) > 0;
  const occ = new Grid(-half, -half, half, half, 60);
  const avoid = new DistField(-half, -half, half, half, 50, 700);

  // ---- river: crosses the tile, with banks, a swamp corridor and a few creeks (never out through a
  // crisp edge: there is nothing on the other side for it to flow into)
  const coin = R() < 0.5;
  const side = crisp.has("e") || crisp.has("w") ? false : crisp.has("n") || crisp.has("s") ? true : coin;
  const start: P2 = side ? [-half * 1.08, (R() - 0.5) * size * 0.5] : [(R() - 0.5) * size * 0.5, -half * 1.08];
  const heading = side ? (R() - 0.5) * 0.5 : Math.PI / 2 + (R() - 0.5) * 0.5;
  const river = meander(start, heading, size * 2.2, R, { step: 30, amp: 1.05, wl: 2100, wander: 1.1, irregular: 1, seed: seed + 3, stop: (x, z) => Math.abs(x) > half * 1.1 || Math.abs(z) > half * 1.1 });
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
    const l = hyp2(nx, nzv) || 1;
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
    for (const run of crisp.size ? clipRuns(path, (x, z) => fade(x, z) > 0) : [path]) {
      if (h === 0) {
        gpoly(L, offsetPoly(run, 11), 0.66, fade);
        gpoly(L, offsetPoly(run, -11), 0.66, fade);
      } else gpoly(L, run, 0.6, fade);
    }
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
    x0: -half + (crisp.has("w") ? 40 : 0),
    z0: -half + (crisp.has("n") ? 40 : 0),
    x1: half - (crisp.has("e") ? 40 : 0),
    z1: half - (crisp.has("s") ? 40 : 0),
    theta,
    spacing: [1700, 3300],
    parcel: [320, 1200],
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
const CU_E: P2[] = [[5850, -22600], [5600, -19500], [5350, -17000], [5150, -15200], [5020, -14300], [4900, -13930], [4780, -13760], [4650, -13700]];
const CU_W: P2[] = [[2450, -22600], [2700, -20000], [3100, -17500], [3600, -15600], [4000, -14500], [4300, -14000], [4520, -13760], [4650, -13700]];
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
  const X0 = -9000;
  const X1 = 16000;
  const Z0 = -22500;
  const Z1 = 10500;
  // The mainland ends at the N–S highway (US 17) at x = XW: world.ts lays the inland farmland tile west of
  // it with a crisp east edge, so the two road grids abut along the highway instead of cross-fading.
  // Only the St. Marys River runs on past it, fading out within 600 m.
  const XW = -6200;
  const fade: Fade = (x, z) => smooth(XW - 600, XW, x) * smooth(X1, X1 - 3500, x) * smooth(Z0, Z0 + 3500, z) * smooth(Z1, Z1 - 1800, z);

  /* ---------------- geography */
  // shorelines: large-scale shape from 420–560 m fbm only (no short single-frequency ripple, which reads as
  // a cartoon wobble from the jump door)
  const amW = new Table(chain(AM_W), 10, (z) => smooth(-6900, -5000, z) * 230 * (fbm2(z / 420, 2.1, 5, 3) - 0.5));
  const amE = new Table(chain(AM_E), 10, (z) => 18 * (noise2(z / 1900, 3.1, 7) - 0.5));
  const cuE = new Table(chain(CU_E), 10, (z) => 16 * (noise2(z / 1700, 1.1, 8) - 0.5));
  const cuW = new Table(chain(CU_W), 10, (z) => 260 * (fbm2(z / 500, 5.5, 9, 3) - 0.5));
  const main = new Table(chain(MAIN), 10, (z) => 300 * (fbm2(z / 560, 1.7, 10, 3) - 0.5));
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
  // Kings Bay: the basin off Cumberland Sound and its long submarine piers
  {
    const b = resample(catmull([[main.at(KB.z0) - 20, KB.z0], [KB.x0 + 500, KB.z0 + 30], [KB.x0 + 120, KB.z0 + 280], [KB.x0 + 60, KB.z1 - 300], [KB.x0 + 450, KB.z1 - 40], [main.at(KB.z1) - 20, KB.z1]], 8), 30);
    gpoly(L, b, 0.38, fade);
    for (let k = 0; k < 3; k++) {
      const z = KB.z0 + 330 + k * 260;
      gpoly(L, [[KB.x0 + 420, z], [KB.x0 + 1250, z]], 0.3, fade);
    }
  }

  /* ---------------- tidal creeks: dendritic networks draining into the river and the sound */
  {
    const occ = new Grid(X0, Z0, X1, Z1, 24);
    let id = 1;
    const ALPHA = [0.5, 0.33, 0.2, 0.12];
    const creek = (start: P2, heading: number, length: number, depth: number, parent: number, mouth: number) => {
      const my = ++id;
      const step = depth === 0 ? 11 : 9;
      const pts = meander(start, heading, length, R, {
        step,
        amp: (0.45 + 0.65 * R()) * [0.9, 0.85, 0.6, 0.5][depth],
        wl: [260, 170, 110, 80][depth] * (0.6 + 0.8 * R()),
        wander: 1.7,
        seed: my * 13,
        stop: (x, z, s) => {
          if (!isMarsh(x, z)) return true;
          const v = occ.get(x, z);
          return v !== 0 && v !== my && !(v === parent && s < 50);
        },
      });
      if (pts.length < 5) return;
      const n = pts.length;
      const a0 = ALPHA[depth];
      const tip = (i: number) => a0 * (1 - 0.6 * (i / n) ** 1.3);
      // wide at the mouth, tapering to a hairline: two banks while it is wider than ~4 m
      const w = (i: number) => mouth * (1 - i / n) ** 1.4;
      let split = 0;
      while (split < n - 1 && w(split) > 2.2) split++;
      if (split > 2) {
        const seg = pts.slice(0, split + 1);
        const nrm = offsetPoly(seg, 1);
        const side = (s: number) => seg.map((p, i) => [p[0] + (nrm[i][0] - p[0]) * w(i) * s, p[1] + (nrm[i][1] - p[1]) * w(i) * s] as P2);
        gpoly(L, side(1), (i) => tip(i) * 0.9, fade);
        gpoly(L, side(-1), (i) => tip(i) * 0.9, fade);
      }
      gpoly(L, pts.slice(Math.max(0, split - 1)), (i) => tip(i + Math.max(0, split - 1)), fade);
      for (const p of pts) {
        const k = occ.idx(p[0], p[1]);
        if (k >= 0 && occ.v[k] === 0) occ.v[k] = my;
      }
      if (depth >= 3) return;
      const nb = [3 + Math.floor(R() * 4), 1 + Math.floor(R() * 3), Math.floor(R() * 2.4)][depth];
      for (let b = 0; b < nb; b++) {
        const i = Math.floor((0.12 + 0.75 * R()) * (n - 2));
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const h = Math.atan2(z1 - z0, x1 - x0) + (R() < 0.5 ? -1 : 1) * (0.55 + 0.75 * R());
        creek(pts[i], h, (n - i) * step * (0.35 + 0.45 * R()), depth + 1, my, w(i) * 0.45);
      }
    };
    const hdg = (base: number) => base + (R() - 0.5) * 1.9;
    // from both river banks into the marsh
    for (let z = -10600; z < 9300; z += 300 + R() * 450) {
      const c = riv.at(z);
      const hw = rivHW(z);
      if (isMarsh(c - hw - 14, z)) creek([c - hw - 4, z], hdg(Math.PI), 900 + R() * 2600, 0, 0, 10 + R() * 16);
    }
    for (let z = -6000; z < 9300; z += 350 + R() * 500) {
      const c = riv.at(z);
      const hw = rivHW(z);
      if (isMarsh(c + hw + 14, z)) creek([c + hw + 4, z], hdg(0), 600 + R() * 1800, 0, 0, 8 + R() * 12);
    }
    // the northern marshes drain north-east into the sound
    for (let z = -14400; z < -11000; z += 420 + R() * 600) creek([marshNE(z) - 6, z], hdg(Math.PI * 0.85), 900 + R() * 2000, 0, 0, 10 + R() * 14);
    // and from the St. Marys south bank
    for (let x = -4000; x < -1800; x += 450 + R() * 500) {
      const z = stm.at(x) + stmHW(x) + 6;
      if (isMarsh(x, z + 10)) creek([x, z], hdg(Math.PI / 2), 700 + R() * 1400, 0, 0, 8 + R() * 10);
    }
    // salt pannes: small ponds out in the marsh
    for (let k = 0; k < 160; k++) {
      const x = lerp(-5000, 2000, R());
      const z = lerp(-14000, 9200, R());
      if (!isMarsh(x, z) || occ.get(x, z)) continue;
      const r = 14 + R() * 30;
      const ring: P2[] = [];
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * TAU;
        const m = 1 + 0.3 * (noise2(Math.cos(a) * 2 + k, Math.sin(a) * 2, 24) - 0.5);
        ring.push([x + Math.cos(a) * r * m, z + Math.sin(a) * r * m * 0.75]);
      }
      gpoly(L, ring, 0.22, fade);
    }
  }
  // marsh texture: fine low grain
  for (let k = 0; k < 15000; k++) {
    const x = lerp(-5200, 2300, R());
    const z = lerp(-14600, 9700, R());
    if (!isMarsh(x, z)) continue;
    if (nz2(x / 420, z / 420, 18, 2) < -0.5 && R() < 0.6) continue;
    P.add([x, 0, z], 11 + 8 * R(), (0.06 + 0.09 * R()) * fade(x, z));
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
    // the north jetty is rooted on Cumberland's south tip (it used to start 280 m out in the inlet)
    const nj: P2[] = [[cuE.at(-13745) - 12, -13745], [8320, -13360]];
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
  let kfhbGate: P2 = [KFHB[0], KFHB[1]];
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
    // parallel taxiway and apron on the north-east side of runway 13/31; the taxiway stops 80 m short of
    // the 9/27 crossing (it used to run on into the runway-27 threshold) and turns onto 13/31 there
    const tw = (p: P2): P2 => [p[0] + brg(34)[0] * 150, p[1] + brg(34)[1] * 150];
    const t0 = tw(along(C, 304, 300));
    const t1 = tw(along(B, 304, 80));
    {
      const e0 = along(t0, 304, 9);
      const e1 = along(t1, 124, 9);
      for (const w of [-10, 10]) gpoly(L, offsetPoly(resample([e0, e1], 60), w), 0.4, fade);
      for (const e of [e0, e1]) gpoly(L, [along(e, 34, 10), along(e, 214, 10)], 0.4, fade); // end caps
    }
    // stub taxiways square onto the runway: at both ends and midway
    for (const f of [0, 0.5, 1]) {
      const m: P2 = [lerp(t0[0], t1[0], f), lerp(t0[1], t1[1], f)];
      for (const w of [-9, 9]) gpoly(L, [along(along(m, 214, 10), 124, w), along(along(m, 214, 135), 124, w)], 0.38, fade);
    }
    // the apron keeps its place (the drop zone is laid out from it)
    const tOld = tw(along(B, 124, 200));
    const mid: P2 = [lerp(t0[0], tOld[0], 0.55), lerp(t0[1], tOld[1], 0.55)];
    const apC: P2 = [mid[0] + brg(34)[0] * 95, mid[1] + brg(34)[1] * 95];
    const ang = Math.atan2(brg(124)[1], brg(124)[0]);
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    const ne = brg(34);
    const at = (s: number, o: number): P2 => [apC[0] + ux * s + ne[0] * o, apC[1] + uz * s + ne[1] * o];
    gpoly(L, grect(apC[0], apC[1], 330, 130, ang), 0.55, fade, 0, true);
    dev.poly(grect(apC[0], apC[1], 420, 260, ang));
    // hangars in a row 14 m behind the apron's back edge (doors facing it), with ridge lines
    for (let k = 0; k < 6; k++) {
      const s = -100 + k * 52;
      const hl = k === 2 ? 46 : 32 + (k % 3) * 5;
      const hwid = k === 2 ? 40 : 28;
      const hc = at(s, 65 + 14 + hwid / 2);
      gpoly(L, grect(hc[0], hc[1], hl, hwid, ang), 0.62, fade, 0, true);
      gpoly(L, [[hc[0] - (ux * hl) / 2, hc[1] - (uz * hl) / 2], [hc[0] + (ux * hl) / 2, hc[1] + (uz * hl) / 2]], 0.3, fade);
    }
    // FBO car park behind the hangars, where the airport road comes in
    const lot = at(150, 175);
    gpoly(L, grect(lot[0], lot[1], 110, 46, ang), 0.38, fade, 0, true);
    for (let k = 1; k < 6; k++) {
      const p = at(150 - 55 + k * 18.3, 175);
      gpoly(L, [[p[0] - ne[0] * 14, p[1] - ne[1] * 14], [p[0] + ne[0] * 14, p[1] + ne[1] * 14]], 0.14, fade);
    }
    kfhbGate = at(150 + 55, 175);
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
  // Egans Creek runs north–south through a greenway between the town and the beach blocks
  const egansPath = meander([2950, -11300], Math.PI / 2, 9600, R, { step: 14, amp: 0.42, wl: 320, wander: 0.8, irregular: 1, seed: 77, stop: (_x, z) => z > -2400 });
  const egans = new Table(chain(egansPath, 2), 10);
  const greenway = (x: number, z: number) => z > egans.k0 - 150 && z < egans.k1 && Math.abs(x - egans.at(z)) < 120;
  {
    // the old town fills the ground between the river and 14th Street, with ragged north/south ends
    const town0 = (x: number, z: number) => z > -9850 + 380 * noise2(x / 260, 1.7, 25) && z < -6750 - 320 * noise2(x / 260, 5.3, 28);
    const ok = (x: number, z: number) => onAmelia(x, z, 30) && !millZone(x, z) && x < 2320 && town0(x, z);
    const xs = Array.from({ length: 15 }, (_, k) => 680 + k * 115 + (R() - 0.5) * 14);
    const zs = Array.from({ length: 27 }, (_, j) => -9800 + j * 112 + (R() - 0.5) * 12);
    xs.forEach((x, k) => clipLine(L, [x, -9900], [x, -6700], ok, k === 3 ? 0.58 : 0.3, fade));
    zs.forEach((z, j) => clipLine(L, [560, z], [2320, z], ok, j === 16 ? 0.58 : 0.3, fade));
    for (let k = 0; k < 14; k++)
      for (let j = 0; j < 26; j++) {
        const x0 = xs[k];
        const z0 = zs[j];
        const bw = xs[k + 1] - x0;
        const bh = zs[j + 1] - z0;
        const core = smooth(900, 0, hyp2(x0 - 900, (z0 + 8030) * 1.6));
        for (let e = 0; e < 4; e++)
          for (let t = 16; t < (e % 2 ? bh : bw) - 14; t += 21) {
            if (R() > 0.42 + 0.5 * core) continue;
            const [x, z] = e === 0 ? [x0 + t, z0 + 13] : e === 1 ? [x0 + bw - 13, z0 + t] : e === 2 ? [x0 + t, z0 + bh - 13] : [x0 + 13, z0 + t];
            if (!ok(x, z)) continue;
            P.add([x, 0, z], 7 + 5 * R(), (0.26 + 0.22 * R() + 0.2 * core) * fade(x, z));
          }
        if (ok(x0 + bw / 2, z0 + bh / 2)) dev.disc(x0 + bw / 2, z0 + bh / 2, 70);
      }
    // beach-side blocks between 14th Street and Fletcher Avenue (the greenway runs through them)
    const town1 = (x: number, z: number) => z > -10350 + 260 * noise2(x / 300, 3.3, 26) && z < -5850 - 200 * noise2(x / 300, 7.1, 27);
    const okB = (x: number, z: number) => onAmelia(x, z, 30) && x > 2330 && x < amE.at(z) - 150 && !millZone(x, z) && !greenway(x, z) && town1(x, z);
    const bx = Array.from({ length: 9 }, (_, k) => 2420 + k * 190 + (R() - 0.5) * 16);
    bx.forEach((x) => clipLine(L, [x, -10500], [x, -5700], okB, 0.28, fade));
    for (let z = -10450; z <= -5700; z += 150) clipLine(L, [2330, z], [4200, z], okB, 0.28, fade);
    for (const x of bx)
      for (let z = -10450; z < -5700; z += 150)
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
  road([[XW, -3960], [-5600, -4080], [-5000, -4180], bridgeW], 0.7, true);
  road([bridgeE, [150, -4750], [650, -5350], [920, -5800], [1000, -6500], [1000, -9700]], 0.7, true);
  const sadler = road([[920, -5800], [2000, -5770], [3000, -5760], [amE.at(-5750) - 90, -5750]], 0.6);
  const fourteenth = road([[2330, -9900], [2320, -7000], [2310, -4000], [2300, -2450]], 0.5);
  road([[560, -8030], [1600, -8080], [3000, -8250], [amE.at(-8420) - 60, -8420]], 0.6);
  road(amE.pts(-10600, -5750, 200).map(([x, z]) => [x - 130, z] as P2), 0.55);
  const a1aSouth = road([...amE.pts(-5750, 8600, 300).map(([x, z]) => [x - 270 - 60 * Math.sin(z / 1800), z] as P2), [2400, 9150], [2600, 10600]], 0.62);
  const pkwy = road([[2300, -2450], [2650, -1300], [2900, 200], [3080, 1500], [3100, 2200]], 0.45);
  const bucc = road([[1400, -350], [1700, 600], [2100, 1800], [2500, 3300], [2750, 4300]], 0.4);
  // airport road: off 14th Street, through the gate to the FBO parking behind the hangars
  road([[2300, -2300], [1950, -2160], [kfhbGate[0] + 120, kfhbGate[1] - 30], kfhbGate], 0.42);
  // US 17, dead straight along the seam with the inland tile (divided), and the county roads off it
  road([[XW, Z0 - 300], [XW, Z1 + 300]], 0.55, true);
  road([[XW + 7, -8000], [-5000, -7900], [main.at(-7900) + 10, -7900]], 0.35);
  road([[XW + 7, 2500], [-5100, 2550], [main.at(2550) + 10, 2550]], 0.35);
  road([[XW + 7, -13200], [-4800, -16000], [-4600, -18500], [-3900, -21000], [-3700, -22500]], 0.45);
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
    // the CSX main line beside US 17, and the branch over the rail bridge and up the island's west side
    // to the mills (it leaves the main line on a long curve at Yulee)
    const main17 = resample([[XW + 85, Z0 - 300], [XW + 85, Z1 + 300]], 30);
    const branch = resample(catmull([[XW + 85, -5900], [XW + 160, -5300], [-5600, -4900], [main.at(-4700) + 10, -4700], [amW.at(-4800) + 30, -4800], [amW.at(-6000) + 170, -6000], [amW.at(-8000) + 230, -8000], [1000, -9500]], 10), 30);
    for (const rail of [main17, branch]) {
      gpoly(L, rail, 0.36, fade);
      const railN = offsetPoly(rail, 5);
      for (let i = 1; i < rail.length - 1; i += 2) {
        const [x, z] = rail[i];
        const n = railN[i];
        gpoly(L, [n, [2 * x - n[0], 2 * z - n[1]]], 0.2, fade);
      }
      dev.line(rail, 18);
    }
  }

  /* ---------------- Egans Creek greenway (marsh strip on the island) */
  gpoly(L, egansPath, 0.36, fade);
  for (const p of resample(egansPath, 30)) {
    dev.disc(p[0], p[1], 110);
    for (let k = 0; k < 2; k++) {
      const q: P2 = [p[0] + (R() - 0.5) * 200, p[1] + (R() - 0.5) * 30];
      P.add([q[0], 0, q[1]], 12, (0.06 + 0.06 * R()) * fade(q[0], q[1]));
    }
  }

  /* ---------------- neighbourhoods: curving side streets, loops and cul-de-sacs off the arterials */
  const RL = rng(0x100b5); // loop decisions get their own stream so the rest of the island stays put
  const sideStreets = (art: P2[], every: [number, number], len: [number, number], zMin: number, zMax: number) => {
    const rs = resample(art, 10);
    const nrm = offsetPoly(rs, 1);
    const houses = (pts: P2[], Rh: Rnd = R) => {
      const hs = resample(pts, 24);
      const hn = offsetPoly(hs, 1);
      for (let k = 1; k < hs.length; k++)
        for (const side of [-1, 1]) {
          if (Rh() < 0.18) continue;
          const px = hs[k][0] + (hn[k][0] - hs[k][0]) * 21 * side;
          const pz = hs[k][1] + (hn[k][1] - hs[k][1]) * 21 * side;
          if (!onAmelia(px, pz, 40)) continue;
          P.add([px, 0, pz], 7 + 5 * Rh(), (0.3 + 0.22 * Rh()) * fade(px, pz));
        }
    };
    // The previous street on each side of the arterial: its end may be joined to the next one's end to
    // close a loop (subdivision streets read as loops and courts, not as a comb of parallel strokes).
    const prev: Record<number, { end: P2; s: number; cul: boolean } | null> = { [-1]: null, [1]: null };
    const flush = (sd: number) => {
      const q = prev[sd];
      if (q?.cul) gpoly(L, garc(q.end[0], q.end[1], 10, 0, TAU, 4), 0.18, fade);
      prev[sd] = null;
    };
    const join = (a: P2, b: P2, x: number, z: number, nx: number, nz: number): P2[] | null => {
      const d = dist(a, b);
      if (d < 70 || d > 380) return null;
      // bow the link away from the arterial so it never cuts back across it
      const m: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const out = Math.sign((m[0] - x) * nx + (m[1] - z) * nz) || 1;
      const bow = (25 + 35 * RL()) * out;
      const c: P2 = [m[0] + nx * bow, m[1] + nz * bow];
      const pts: P2[] = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        const p: P2 = [(1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1]];
        if (!onAmelia(p[0], p[1], 60)) return null;
        pts.push(p);
      }
      return pts;
    };
    /** A gently curving street from p heading h; stops at the shore or developed ground. */
    const street = (p: P2, h: number, L0: number, skip: number) => {
      const bend = (R() - 0.5) * 0.0032;
      const pts: P2[] = [p];
      for (let d = 15; d < L0; d += 15) {
        h += bend * 15;
        const q = pts[pts.length - 1];
        const n: P2 = [q[0] + Math.cos(h) * 15, q[1] + Math.sin(h) * 15];
        if (!onAmelia(n[0], n[1], 70) || (d > skip && dev.get(n[0], n[1]))) break;
        pts.push(n);
      }
      return pts;
    };
    /** A horseshoe street: out from the arterial, a U-turn, and back in further along it (or null). */
    const horseshoe = (i: number, sd: number): P2[] | null => {
      const [x, z] = rs[i];
      const nx = (nrm[i][0] - x) * sd;
      const nz = (nrm[i][1] - z) * sd;
      const j = Math.min(rs.length - 1, i + Math.round((150 + 110 * RL()) / 10));
      const tx = rs[j][0] - x;
      const tz = rs[j][1] - z;
      const span = hyp2(tx, tz);
      if (span < 120) return null;
      const out = 140 + 200 * RL();
      const rad = span / 2;
      const pts: P2[] = [];
      const near: boolean[] = []; // inside the arterial's own buffer: exempt from the developed-ground test
      for (let d = 12; d <= out; d += 15) {
        pts.push([x + nx * d, z + nz * d]);
        near.push(d < 45);
      }
      for (let k = 1; k < 12; k++) {
        const a = (k / 12) * Math.PI;
        const c = rad - Math.cos(a) * rad;
        pts.push([x + nx * (out + Math.sin(a) * rad * 0.8) + (tx / span) * c, z + nz * (out + Math.sin(a) * rad * 0.8) + (tz / span) * c]);
        near.push(false);
      }
      for (let d = out; d >= 12; d -= 15) {
        pts.push([rs[j][0] + nx * d, rs[j][1] + nz * d]);
        near.push(d < 45);
      }
      for (let k = 0; k < pts.length; k++) if (!onAmelia(pts[k][0], pts[k][1], 70) || (!near[k] && dev.get(pts[k][0], pts[k][1]))) return null;
      return pts;
    };
    let s = 0;
    let next = lerp(every[0], every[1], R());
    for (let i = 1; i < rs.length; i++) {
      s += dist(rs[i - 1], rs[i]);
      if (s < next) continue;
      next = s + lerp(every[0], every[1], R()) * (R() < 0.2 ? 2.2 : 1);
      const [x, z] = rs[i];
      if (z < zMin || z > zMax || !onAmelia(x, z, 60)) continue;
      const sd = R() < 0.5 ? -1 : 1;
      const h = Math.atan2((nrm[i][1] - z) * sd, (nrm[i][0] - x) * sd) + (R() - 0.5) * 0.9;
      const shoe = RL() < 0.42 ? horseshoe(i, sd) : null;
      if (shoe) {
        gpoly(L, shoe, 0.2, fade);
        houses(shoe, RL);
        dev.line(shoe, 45);
        flush(sd);
      }
      const pts = street([x + Math.cos(h) * 12, z + Math.sin(h) * 12], h, lerp(len[0], len[1], R()), 40);
      if (shoe || pts.length < 6) continue;
      gpoly(L, pts, 0.2, fade);
      const end = pts[pts.length - 1];
      const cul = R() < 0.3;
      const p = prev[sd];
      const link = p && s - p.s < 460 && RL() < 0.82 ? join(p.end, end, x, z, (nrm[i][0] - x) * sd, (nrm[i][1] - z) * sd) : null;
      if (link) {
        gpoly(L, link, 0.19, fade);
        houses(link, RL);
        dev.line(link, 40);
        prev[sd] = null; // both ends are used up: no courts on a loop
      } else {
        flush(sd);
        prev[sd] = { end, s, cul };
      }
      houses(pts);
      // a short cross street halfway along some of them
      if (pts.length > 14 && R() < 0.45) {
        const m = Math.floor(pts.length * (0.4 + 0.3 * R()));
        const [ax, az] = pts[m - 1];
        const [bx, bz] = pts[m];
        const hc = Math.atan2(bz - az, bx - ax) + (R() < 0.5 ? 1 : -1) * Math.PI / 2;
        dev.line(pts, 30);
        const cross = street(pts[m], hc, 90 + R() * 200, 30);
        if (cross.length > 4) {
          gpoly(L, cross, 0.18, fade);
          houses(cross);
          dev.line(cross, 40);
        }
      }
      dev.line(pts, 45);
    }
    flush(-1);
    flush(1);
  };
  sideStreets(a1aSouth, [110, 300], [120, 480], -5600, 8500);
  sideStreets(pkwy, [120, 320], [150, 440], -2400, 2300);
  sideStreets(bucc, [130, 340], [150, 440], -300, 4300);
  sideStreets(fourteenth, [130, 320], [160, 520], -5500, -2600);
  sideStreets(sadler, [140, 320], [150, 420], -6000, -5000);

  /* ---------------- beach houses between A1A / Fletcher and the dunes */
  for (let z = -10500; z < 8600; z += 24) {
    const x = amE.at(z) - 95 - R() * 40;
    if (!onAmelia(x, z, 30) || dev.get(x, z) === 2 || R() < 0.18) continue;
    P.add([x, 0, z], 7 + 4 * R(), (0.24 + 0.18 * R()) * fade(x, z));
    dev.disc(x, z, 30);
  }

  /* ---------------- maritime forest, dunes and the mainland */
  // the island canopy has to read as land from the jump door (4–6 km): denser-looking, brighter stipple
  for (let z = amZ0; z < amZ1; z += 46)
    for (let x = -600; x < 4600; x += 46) {
      const px = x + (R() - 0.5) * 40;
      const pz = z + (R() - 0.5) * 40;
      if (!onAmelia(px, pz, 25) || dev.get(px, pz)) continue;
      const dens = 0.3 + 0.55 * smooth(-0.8, 0.9, nz2(px / 700, pz / 700, 21, 3));
      if (R() > dens) continue;
      P.add([px, 0, pz], 12 + 8 * R(), (0.2 + 0.18 * R()) * fade(px, pz));
    }
  for (let z = cuZ0; z < cuZ1; z += 50)
    for (let x = 2000; x < 6000; x += 50) {
      const px = x + (R() - 0.5) * 44;
      const pz = z + (R() - 0.5) * 44;
      if (!onCumb(px, pz, 30)) continue;
      const nearBeach = cuE.at(pz) - px < 140;
      if (R() > (nearBeach ? 0.25 : 0.62)) continue;
      P.add([px, 0, pz], 12 + 6 * R(), (nearBeach ? 0.18 : 0.18 + 0.16 * R()) * fade(px, pz));
    }
  for (const tab of [amE, cuE])
    for (let z = tab.k0 + 200; z < tab.k1 - 200; z += 22) {
      if (R() < 0.35) continue;
      const x = tab.at(z) - 20 - R() * 30;
      P.add([x, 0, z], 6 + 3 * R(), (0.14 + 0.16 * R()) * fade(x, z));
    }
  // mainland: fields and pine on a county-road grid, a town at St. Marys, Yulee-side subdivisions
  paintLand(L, P, R, 33, fade, {
    x0: XW + 50,
    z0: Z0,
    x1: -1100,
    z1: Z1,
    theta: 0.06,
    spacing: [1500, 2600],
    parcel: [300, 1000],
    free: (x, z) => onMain(x, z, 90) && !dev.get(x, z) && x > XW + 60,
    forest: 0.6,
  });
  for (let k = 0; k < 2200; k++) {
    const x = lerp(X0, -1200, R());
    const z = lerp(Z0, Z1, R());
    if (x < XW + 60 || !onMain(x, z, 40) || dev.get(x, z)) continue;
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
const v3len = (a: Vec3) => hyp3(a[0], a[1], a[2]);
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

/**
 * A continuous tapered tube along a path (a whole arm or leg), framed by parallel transport so it
 * bends through the joints without the ring "seams" that make a figure read as a jointed robot.
 * Rings only at `cuffs` (station indices); `long` longitudinal hairlines carry the form.
 */
function tube(L: Lines, S: Solids, path: Vec3[], radii: number[], cuffs: number[], long = 6) {
  const st: Station[] = [];
  let uPrev: Vec3 | null = null;
  for (let i = 0; i < path.length; i++) {
    const t = v3norm(v3sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]));
    let u: Vec3;
    if (!uPrev) {
      u = v3cross(t, [0, 1, 0]);
      if (v3len(u) < 0.2) u = v3cross(t, [1, 0, 0]);
    } else {
      const d = uPrev[0] * t[0] + uPrev[1] * t[1] + uPrev[2] * t[2];
      u = [uPrev[0] - d * t[0], uPrev[1] - d * t[1], uPrev[2] - d * t[2]];
    }
    u = v3norm(u);
    uPrev = u;
    st.push({ c: path[i], u, v: v3norm(v3cross(u, t)), ru: radii[i], rv: radii[i] });
  }
  const n = 12;
  loft(L, S, st, { n, ringAlpha: 0.55, ringsAt: cuffs, long: Array.from({ length: long }, (_, k) => (k * n) / long), longAlpha: 0.62 });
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
  const TORSO: Station[] = [
    { c: [0, 0.07, -0.33], u: X, v: Y, ru: 0.07, rv: 0.06 },
    { c: [0, 0.05, -0.24], u: X, v: Y, ru: 0.21, rv: 0.11 },
    { c: [0, 0.0, -0.02], u: X, v: Y, ru: 0.19, rv: 0.12 },
    { c: [0, -0.05, 0.18], u: X, v: Y, ru: 0.15, rv: 0.1 },
    { c: [0, -0.07, 0.33], u: X, v: Y, ru: 0.17, rv: 0.11 },
    { c: [0, -0.04, 0.42], u: X, v: Y, ru: 0.12, rv: 0.08 },
  ];
  loft(L, S, TORSO, { n: 16, ringAlpha: 0.5, ringsAt: [1, 4], long: [0, 4, 8, 12], longAlpha: 0.95 });
  /** A point on the torso skin (lofted linearly between stations) at ellipse angle th, lifted by `off`. */
  const onTorso = (z: number, th: number, off = 0.006): Vec3 => {
    let i = 0;
    while (i < TORSO.length - 2 && TORSO[i + 1].c[2] < z) i++;
    const a = TORSO[i];
    const b = TORSO[i + 1];
    const t = clamp01((z - a.c[2]) / (b.c[2] - a.c[2]));
    const ru = lerp(a.ru, b.ru, t) + off;
    const rv = lerp(a.rv, b.rv, t) + off;
    return [Math.cos(th) * ru, lerp(a.c[1], b.c[1], t) + Math.sin(th) * rv, z];
  };
  // head (helmet): a sphere, with a goggle strap around it and the lens frame on the face
  const hc: Vec3 = [0, 0.14, -0.45];
  const HR = 0.115;
  const head: Station[] = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1].map((t) => {
    const r = HR * Math.sqrt(Math.max(0.02, 1 - t * t));
    return { c: [hc[0], hc[1], hc[2] + t * HR] as Vec3, u: X, v: Y, ru: r, rv: r };
  });
  loft(L, S, head, { n: 14, ringAlpha: 0.7, ringsAt: [3], long: [0, 3.5, 7, 10.5], longAlpha: 0.85 });
  {
    // the face looks ahead and a little down (the arch lifts the head); the strap is the great circle
    // through the face and both ears, the lens frame a short band riding just above it
    const f = v3norm([0, -0.42, -0.91]);
    const up = v3norm(v3cross(X, f)); // normal of the strap plane, toward the crown
    /** Point on the helmet: `th` around the strap (0 = right ear, π/2 = face), `lift` = tan of the angle above it. */
    const onHead = (th: number, lift: number, r = HR + 0.004): Vec3 => {
      const d: Vec3 = [Math.cos(th), Math.sin(th) * f[1], Math.sin(th) * f[2]];
      const v = v3norm([d[0] + up[0] * lift, d[1] + up[1] * lift, d[2] + up[2] * lift]);
      return [hc[0] + v[0] * r, hc[1] + v[1] * r, hc[2] + v[2] * r];
    };
    const strap: Vec3[] = [];
    for (let k = 0; k < 24; k++) strap.push(onHead((k / 24) * TAU, 0));
    L.poly(strap, true, 0.5);
    const th0 = Math.PI * 0.27;
    const th1 = Math.PI * 0.73;
    for (const lift of [-0.14, 0.2]) {
      const edge: Vec3[] = [];
      for (let k = 0; k <= 10; k++) edge.push(onHead(lerp(th0, th1, k / 10), lift));
      L.poly(edge, false, 0.82);
    }
    for (const th of [th0, Math.PI * 0.5, th1]) L.poly([onHead(th, -0.14), onHead(th, 0.03), onHead(th, 0.2)], false, th === Math.PI * 0.5 ? 0.5 : 0.82);
  }
  // arms: upper arm out to the side, forearm forward, flat closed hands
  for (const s of [-1, 1]) {
    const sh: Vec3 = [0.2 * s, 0.07, -0.21];
    const el: Vec3 = [0.5 * s, 0.13, -0.34];
    const ha: Vec3 = [0.55 * s, 0.2, -0.66];
    const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    tube(L, S, [sh, mix(sh, el, 0.5), mix(sh, el, 0.9), el, mix(el, ha, 0.1), mix(el, ha, 0.55), ha], [0.06, 0.055, 0.047, 0.045, 0.045, 0.043, 0.033], [6]);
    loft(L, S, [
      { c: [ha[0], ha[1], ha[2] - 0.005], u: X, v: Y, ru: 0.032, rv: 0.016 },
      { c: [ha[0], ha[1] + 0.008, ha[2] - 0.065], u: X, v: Y, ru: 0.048, rv: 0.019 },
      { c: [ha[0], ha[1] + 0.016, ha[2] - 0.115], u: X, v: Y, ru: 0.036, rv: 0.014 },
      { c: [ha[0], ha[1] + 0.02, ha[2] - 0.14], u: X, v: Y, ru: 0.016, rv: 0.008 },
    ], { n: 8, ringAlpha: 0.6, ringsAt: [1, 3], long: [0, 2, 4, 6], longAlpha: 0.85 });
    // legs: thighs back and a little down, knees bent ≈ 100° with the shins rising behind, pointed feet
    const hip: Vec3 = [0.11 * s, -0.06, 0.38];
    const kn: Vec3 = [0.3 * s, -0.13, 0.76];
    const thigh = v3norm(v3sub(kn, hip));
    const upPerp = v3norm([-thigh[1] * thigh[0], 1 - thigh[1] * thigh[1], -thigh[1] * thigh[2]]);
    const bend = 80 * RAD; // 180° − 100° interior
    const shin: Vec3 = [Math.cos(bend) * thigh[0] + Math.sin(bend) * upPerp[0], Math.cos(bend) * thigh[1] + Math.sin(bend) * upPerp[1], Math.cos(bend) * thigh[2] + Math.sin(bend) * upPerp[2]];
    const an: Vec3 = [kn[0] + shin[0] * 0.42, kn[1] + shin[1] * 0.42, kn[2] + shin[2] * 0.42];
    const toe: Vec3 = [an[0] + 0.012 * s, an[1] + 0.05, an[2] + 0.16];
    tube(L, S, [hip, mix(hip, kn, 0.45), mix(hip, kn, 0.88), kn, mix(kn, an, 0.12), mix(kn, an, 0.45), mix(kn, an, 0.85), an, toe], [0.088, 0.078, 0.062, 0.058, 0.058, 0.062, 0.046, 0.04, 0.026], [7, 8]);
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
  // main lift webs: off the container's top corners, over the shoulders on the skin, down the chest to
  // the chest strap (they hug the body: no horns)
  for (const s of [-1, 1]) {
    const web: Vec3[] = [[0.12 * s, cy + 0.03, -0.262]];
    const thTop = Math.acos(0.6);
    for (let k = 0; k <= 8; k++) {
      const th = lerp(thTop, -thTop, k / 8);
      const p = onTorso(-0.245, th, 0.008);
      web.push([p[0] * s, p[1], p[2]]);
    }
    for (const z of [-0.2, -0.13, -0.07]) {
      const p = onTorso(z, -Math.acos(0.6 - (z + 0.2) * 0.9), 0.007);
      web.push([p[0] * s, p[1], p[2]]);
    }
    L.poly(web, false, 0.7);
  }
  const cs = onTorso(-0.07, -Math.acos(0.6 - 0.13 * 0.9), 0.007);
  L.seg([-cs[0], cs[1], cs[2]], [cs[0], cs[1], cs[2]], 0.6); // chest strap
  return { lines: [L.build()], solids: [S.build()], anchors: { chest: [0, 0, 0], head: hc, rig: [0, top, 0] } };
}

/* ============================================================================ 6. sun */

/**
 * The sunrise disc as a precise instrument-like drawing: a double rim filled with a fine horizontal
 * engraving hatch (brightest at the centre, limb-darkened), radial rays in a dial hierarchy with
 * organic length variation, and a few concentric corona arcs. The engine parks the disc well above
 * the deck's horizon, so nothing hangs below it: rays, corona and ticks fade out by y = −62 and only
 * a slightly dimmer lower rim closes the bottom (the deck is never drawn over).
 */
export function buildSun(): SceneGeo {
  const L = new Lines();
  const R = rng(1361);
  const cut = (y: number) => smooth(-62, -8, y);
  /** A straight piece a→b, subdivided so the below-the-disc cut fades it smoothly. */
  const seg = (ax: number, ay: number, bx: number, by: number, a0: number, a1: number, pieces = 1) => {
    for (let i = 0; i < pieces; i++) {
      const t0 = i / pieces;
      const t1 = (i + 1) / pieces;
      const p0: P2 = [lerp(ax, bx, t0), lerp(ay, by, t0)];
      const p1: P2 = [lerp(ax, bx, t1), lerp(ay, by, t1)];
      const f0 = lerp(a0, a1, t0) * cut(p0[1]);
      const f1 = lerp(a0, a1, t1) * cut(p1[1]);
      if (f0 > 0.004 || f1 > 0.004) L.seg([p0[0], p0[1], 0], [p1[0], p1[1], 0], [f0, f1]);
    }
  };
  const arc = (r: number, t0: number, t1: number, alpha: number | [number, number], step = 2.5, rim = false) => {
    const n = Math.max(8, Math.ceil((Math.abs(t1 - t0) * r) / step));
    for (let i = 0; i < n; i++) {
      const u0 = t0 + ((t1 - t0) * i) / n;
      const u1 = t0 + ((t1 - t0) * (i + 1)) / n;
      const al: [number, number] = typeof alpha === "number" ? [alpha, alpha] : [lerp(alpha[0], alpha[1], i / n), lerp(alpha[0], alpha[1], (i + 1) / n)];
      const x0 = Math.cos(u0) * r;
      const y0 = Math.sin(u0) * r;
      const x1 = Math.cos(u1) * r;
      const y1 = Math.sin(u1) * r;
      // the rim itself stays whole: just a touch dimmer low down (extinction near the horizon)
      if (rim) L.seg([x0, y0, 0], [x1, y1, 0], [al[0] * (0.62 + 0.38 * smooth(-r, r * 0.5, y0)), al[1] * (0.62 + 0.38 * smooth(-r, r * 0.5, y1))]);
      else seg(x0, y0, x1, y1, al[0], al[1]);
    }
  };
  arc(60, 0, TAU, 1, 1.6, true);
  arc(56.5, 0, TAU, 0.42, 1.8, true);
  arc(47, 0, TAU, 0.12, 2.2, true);
  // engraving hatch: the disc is the light source, so it is filled, not a hollow dial
  for (let y = -53.2; y <= 53.3; y += 2.8) {
    const w = Math.sqrt(54 * 54 - y * y);
    const n = Math.max(2, Math.round(w / 7));
    for (let i = 0; i < n; i++) {
      const xa = lerp(-w, w, i / n);
      const xb = lerp(-w, w, (i + 1) / n);
      const lum = (x: number) => (0.15 + 0.22 * (1 - (x * x + y * y) / (54 * 54))) * (0.82 + 0.18 * smooth(-54, 30, y));
      L.seg([xa, y, 0], [xb, y, 0], [lum(xa), lum(xb)]);
    }
  }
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
    seg(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * (r0 + len), Math.sin(a) * (r0 + len), a0, major ? 0 : a0 * 0.2, Math.sin(a) < 0 ? 6 : 1);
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
      arc(r, c - w / 2, c, [alpha * 0.2, alpha]);
      arc(r, c, c + w / 2, [alpha, alpha * 0.2]);
    }
  }
  // fine ticks on the inner corona ring
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const l = i % 6 === 0 ? 5 : 2.5;
    seg(Math.cos(a) * 92, Math.sin(a) * 92, Math.cos(a) * (92 + l), Math.sin(a) * (92 + l), 0.28, 0.28);
  }
  return { lines: [L.build()], anchors: { center: [0, 0, 0] } };
}
