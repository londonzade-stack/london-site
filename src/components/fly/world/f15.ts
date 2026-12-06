/**
 * McDonnell Douglas F-15C Eagle — the 125th Fighter Wing's jet, parked on the KJAX ramp.
 *
 * Local frame: meters, y up, ground at y = 0, origin on the ground under the aircraft's centre,
 * NOSE toward −z, wings spanning ±x (pilot's right = +x). Length 19.43 (radome tip z = −9.715,
 * stabilator tips z = +9.715), span 13.05, height 5.63 (top of the fin-tip fairings).
 * Parked: gear down and chocked (nose-gear bay doors closed), FOD plugs seated in the intake lips with
 * REMOVE BEFORE FLIGHT stencils and streamers, pins and pitot covers flagged, integral boarding ladder
 * down on the left.
 *
 * Drawn like the site's hero jet: lofted rings + stringers, panel seams and hinge lines over solid
 * black occluders (hidden-line look). Per-vertex alpha: structure ≈ 0.85–1, seams ≈ 0.4–0.6,
 * mesh / fasteners ≈ 0.1–0.25.
 *
 * Built from fuselage stations s (meters aft of the radome tip, z = s − 9.715):
 *   radome 0–2.95 · windscreen 4.30 · canopy bow 5.25 · canopy aft frame 7.65 · intake lips 5.50 (top)
 *   –6.10 (bottom, raked) · wing LE root 8.35 / TE root 13.9 · fins 13.95–18.45 · nozzles 17.95–18.95.
 *
 * Anchors: nose, canopy, tail, intakeL, intakeR (+ finL, finR, wingtipL, wingtipR, nozzleL, nozzleR,
 * ladder, noseGear).
 */
import { Lines, Solids } from "../geo";
import type { SceneGeo, TextItem, Vec3 } from "../types";

type V = Vec3;
type Tf = (p: V) => V;
type Hide = (p: V) => boolean;

/* ------------------------------------------------------------------------------- frame */

const HALF = 19.43 / 2;
/** Fuselage station (m aft of the radome tip) → local z. */
const Z = (s: number) => s - HALF;
const D2R = Math.PI / 180;
const TAU = Math.PI * 2;

/* ----------------------------------------------------------------------------- vectors */

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const pw = (v: number, e: number) => Math.pow(Math.max(0, v), e);
const ID: Tf = (p) => p;
const MIR: Tf = (p) => [-p[0], p[1], p[2]];
const never: Hide = () => false;

/* -------------------------------------------------------------------------- utilities */

/** Monotone cubic (Fritsch–Carlson) through (xs, ys): smooth lofts with no overshoot. */
function mono(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m: number[] = [d[0]];
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Keyframe table [s, a, b, …] → s ↦ [a, b, …] (each channel monotone-cubic). */
function table(rows: number[][]): (s: number) => number[] {
  const xs = rows.map((r) => r[0]);
  const fns = rows[0].slice(1).map((_, c) => mono(xs, rows.map((r) => r[c + 1])));
  return (s) => fns.map((f) => f(s));
}

/** Stations every `step` m (on a global grid, so ring frames line up) plus every breakpoint. */
function stations(breaks: number[], step = 0.2): number[] {
  const a = breaks[0];
  const b = breaks[breaks.length - 1];
  const out = [...breaks];
  for (let k = Math.ceil(a / step + 1e-6); k * step < b - 1e-6; k++) {
    const s = Math.round(k * step * 1000) / 1000;
    if (breaks.every((x) => Math.abs(x - s) > step * 0.35)) out.push(s);
  }
  return out.sort((x, y) => x - y);
}
const isFrame = (s: number, every = 0.4) => Math.abs(s / every - Math.round(s / every)) < 1e-3;

/** One segment; skipped when both ends are buried inside another skin. */
function sg(L: Lines, a: V, b: V, al: number, hide: Hide = never) {
  if (al <= 0.004) return;
  if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-6) return;
  if (hide !== never && hide(a) && hide(b)) return;
  L.seg(a, b, Math.min(1, al));
}
function pl(L: Lines, pts: V[], al: number, closed = false, hide: Hide = never) {
  for (let i = 0; i < pts.length - 1; i++) sg(L, pts[i], pts[i + 1], al, hide);
  if (closed && pts.length > 2) sg(L, pts[pts.length - 1], pts[0], al, hide);
}
/** Short dashes along a polyline — rivet / fastener rows. */
function rivets(L: Lines, pts: V[], dash: number, gap: number, al: number) {
  for (let i = 0; i < pts.length - 1; i++) L.dashed(pts[i], pts[i + 1], dash, gap, al);
}

interface GridOpt {
  closed: boolean;
  ring?: (i: number, j: number) => number;
  long?: (j: number, i: number) => number;
  face?: (i: number, j: number) => boolean;
  hide?: Hide;
}
/** Lofted surface: rows = stations, columns = points around. Rings, stringers and occluder quads. */
function grid(L: Lines, S: Solids, P: V[][], o: GridOpt) {
  const n = P.length;
  const m = P[0].length;
  const jm = o.closed ? m : m - 1;
  const hide = o.hide ?? never;
  if (o.ring) for (let i = 0; i < n; i++) for (let j = 0; j < jm; j++) sg(L, P[i][j], P[i][(j + 1) % m], o.ring(i, j), hide);
  if (o.long) for (let j = 0; j < m; j++) for (let i = 0; i < n - 1; i++) sg(L, P[i][j], P[i + 1][j], o.long(j, i), hide);
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < jm; j++) if (!o.face || o.face(i, j)) S.quad(P[i][j], P[i][(j + 1) % m], P[i + 1][(j + 1) % m], P[i + 1][j]);
}
/** Close a ring with a fan to its centroid. */
function cap(S: Solids, ring: V[]) {
  let c: V = [0, 0, 0];
  for (const p of ring) c = add(c, scl(p, 1 / ring.length));
  for (let j = 0; j < ring.length; j++) S.tri(c, ring[j], ring[(j + 1) % ring.length]);
}

/**
 * Rounded rectangle centred (cx, cy), half-sizes hw × hh, corner radius r. Starts at the middle of the
 * top edge heading +x, runs clockwise (+x side, bottom, −x side). 2·mh + 2·mv + 4·mc points.
 */
function rrect(cx: number, cy: number, hw: number, hh: number, r: number, mh: number, mv: number, mc: number): [number, number][] {
  r = Math.max(0.0005, Math.min(r, hw, hh));
  const ex = hw - r;
  const ey = hh - r;
  const out: [number, number][] = [];
  const corner = (ox: number, oy: number, a0: number) => {
    for (let k = 0; k < mc; k++) {
      const a = a0 - (k / mc) * (Math.PI / 2);
      out.push([cx + ox + r * Math.cos(a), cy + oy + r * Math.sin(a)]);
    }
  };
  const h2 = mh / 2;
  for (let k = 0; k < h2; k++) out.push([cx + (ex * k) / h2, cy + hh]);
  corner(ex, ey, Math.PI / 2);
  for (let k = 0; k < mv; k++) out.push([cx + hw, cy + ey - (2 * ey * k) / mv]);
  corner(ex, -ey, 0);
  for (let k = 0; k < mh; k++) out.push([cx + ex - (2 * ex * k) / mh, cy - hh]);
  corner(-ex, -ey, -Math.PI / 2);
  for (let k = 0; k < mv; k++) out.push([cx - hw, cy - ey + (2 * ey * k) / mv]);
  corner(-ex, ey, Math.PI);
  for (let k = 0; k < h2; k++) out.push([cx - ex + (ex * k) / h2, cy + hh]);
  return out;
}
function inRRect(x: number, y: number, cx: number, cy: number, hw: number, hh: number, r: number, m: number) {
  const dx = Math.abs(x - cx);
  const dy = Math.abs(y - cy);
  if (dx > hw - m || dy > hh - m) return false;
  const ex = dx - (hw - r);
  const ey = dy - (hh - r);
  if (ex <= 0 || ey <= 0) return true;
  return Math.hypot(ex, ey) < r - m;
}

interface LatheOpt {
  c: V;
  ax: V;
  u: V;
  v: V;
  /** [offset along ax, radius, ring alpha] */
  prof: [number, number, number][];
  seg: number;
  long?: (j: number, i: number) => number;
  solid?: boolean;
  capStart?: boolean;
  capEnd?: boolean;
  tf?: Tf;
  hide?: Hide;
}
/** Surface of revolution about axis `ax` through `c` (u, v span the cross-section plane). */
function lathe(L: Lines, S: Solids, o: LatheOpt) {
  const tf = o.tf ?? ID;
  const P = o.prof.map(([t, r]) =>
    Array.from({ length: o.seg }, (_, j) => {
      const a = (j / o.seg) * TAU;
      return tf(add(add(o.c, scl(o.ax, t)), add(scl(o.u, Math.cos(a) * r), scl(o.v, Math.sin(a) * r))));
    }),
  );
  if (o.solid === false) {
    for (let i = 0; i < P.length; i++) pl(L, P[i], o.prof[i][2], true, o.hide);
    if (o.long) for (let j = 0; j < o.seg; j++) for (let i = 0; i < P.length - 1; i++) sg(L, P[i][j], P[i + 1][j], o.long(j, i), o.hide);
  } else grid(L, S, P, { closed: true, ring: (i) => o.prof[i][2], long: o.long, hide: o.hide });
  if (o.capStart) cap(S, P[0]);
  if (o.capEnd) cap(S, P[P.length - 1]);
  return P;
}

/* ------------------------------------------------------------------- lifting surfaces */

const K = 14;
const XI = Array.from({ length: K + 1 }, (_, k) => (1 - Math.cos((Math.PI * k) / K)) / 2);
/** NACA 4-digit half-thickness (closed trailing edge) per unit chord, per unit thickness ratio. */
const yt = (xi: number) => 5 * (0.2969 * Math.sqrt(Math.max(0, xi)) - 0.126 * xi - 0.3516 * xi * xi + 0.2843 * xi ** 3 - 0.1036 * xi ** 4);

interface FoilSt {
  le: V;
  c: number;
  t: number;
}
interface Foil {
  at: (u: number) => FoilSt;
  chord: V;
  up: V;
}
function foilPt(f: Foil, u: number, xi: number, side: number, off = 0): V {
  const st = f.at(u);
  const h = side * (Math.max(0, yt(xi)) * st.t * st.c + off);
  return add(add(st.le, scl(f.chord, xi * st.c)), scl(f.up, h));
}
/** Closed section: TE → upper → LE → lower (2K points). */
function foilLoop(f: Foil, u: number): V[] {
  const pts: V[] = [];
  for (let k = K; k >= 1; k--) pts.push(foilPt(f, u, XI[k], 1));
  pts.push(foilPt(f, u, 0, 1));
  for (let k = 1; k < K; k++) pts.push(foilPt(f, u, XI[k], -1));
  return pts;
}
/** Dense rib loop at span u, lifted `off` off the skin so it never sinks into the facets. */
function foilRib(L: Lines, f: Foil, u: number, al: number, tf: Tf, x0 = 0, x1 = 1, sides: number[] = [1, -1], off = 0.003) {
  for (const sd of sides) {
    const pts: V[] = [];
    for (let k = 0; k <= 24; k++) {
      const xi = lerp(x0, x1, (1 - Math.cos((Math.PI * k) / 24)) / 2);
      pts.push(tf(foilPt(f, u, xi, sd, off)));
    }
    pl(L, pts, al);
  }
}
/** Spanwise line on the skin at chord fraction xi(u), sampled at the loft stations. */
function foilSpan(L: Lines, f: Foil, us: number[], u0: number, u1: number, xi: (u: number) => number, side: number, al: number, tf: Tf, off = 0.003) {
  const uu = [u0, ...us.filter((u) => u > u0 + 1e-4 && u < u1 - 1e-4), u1];
  pl(L, uu.map((u) => tf(foilPt(f, u, xi(u), side, off))), al);
}
/** Closed panel outline in (span u, chord xi) on one face of a foil. */
function foilPanel(L: Lines, f: Foil, u0: number, u1: number, xi0: number, xi1: number, side: number, al: number, tf: Tf, rv = 0) {
  const pts: V[] = [];
  const n = 6;
  for (let k = 0; k <= n; k++) pts.push(tf(foilPt(f, lerp(u0, u1, k / n), xi0, side, 0.004)));
  for (let k = 0; k <= n; k++) pts.push(tf(foilPt(f, u1, lerp(xi0, xi1, k / n), side, 0.004)));
  for (let k = 0; k <= n; k++) pts.push(tf(foilPt(f, lerp(u1, u0, k / n), xi1, side, 0.004)));
  for (let k = 0; k <= n; k++) pts.push(tf(foilPt(f, u0, lerp(xi1, xi0, k / n), side, 0.004)));
  pl(L, pts, al, true);
  if (rv > 0) rivets(L, pts, 0.018, 0.085, rv);
}
/** Lofted occluder for a foil (stations `us`), tip closed. */
function foilSolid(S: Solids, f: Foil, us: number[], tf: Tf) {
  const P = us.map((u) => foilLoop(f, u).map(tf));
  for (let i = 0; i < P.length - 1; i++)
    for (let j = 0; j < P[i].length; j++) {
      const j2 = (j + 1) % P[i].length;
      S.quad(P[i][j], P[i][j2], P[i + 1][j2], P[i + 1][j]);
    }
  cap(S, P[P.length - 1]);
  cap(S, P[0]);
}
/** Faint construction mesh + structure lines for a foil. */
function foilMesh(L: Lines, f: Foil, us: number[], u0: number, u1: number, tf: Tf, o: { ribEvery: number; mesh: number; spars: number[]; le: number; te: number; tip: number; root: number }) {
  // chordwise ribs
  for (let u = u0 + o.ribEvery; u < u1 - o.ribEvery * 0.4; u += o.ribEvery) foilRib(L, f, u, o.mesh, tf);
  // spanwise mesh
  for (let k = 1; k < 10; k++) for (const sd of [1, -1]) foilSpan(L, f, us, u0, u1, () => k / 10, sd, o.mesh, tf);
  for (const x of o.spars) for (const sd of [1, -1]) foilSpan(L, f, us, u0, u1, () => x, sd, 0.26, tf);
  // leading / trailing edges, root junction, tip
  foilSpan(L, f, us, u0, u1, () => 0, 1, o.le, tf, 0);
  foilSpan(L, f, us, u0, u1, () => 1, 1, o.te, tf, 0);
  foilRib(L, f, u0, o.root, tf, 0, 1, [1, -1], 0.002);
  foilRib(L, f, u1, o.tip, tf, 0, 1, [1, -1], 0);
}

/* ============================================================================ GEOMETRY */

/* ---- forward fuselage / spine / aft centre fairing: two half-superellipses meeting at the sills */

const RADOME = 2.95;
const OGIVE = (0.25 + RADOME * RADOME) / (2 * 0.5);
/** [s, sill half-width, sill y, top y, bottom y, upper exponent, lower exponent] */
const TUBE = table([
  [2.95, 0.5, 2.12, 2.62, 1.62, 2.0, 2.0],
  [3.6, 0.548, 2.3, 2.77, 1.605, 2.1, 2.3],
  [4.3, 0.585, 2.56, 2.92, 1.6, 2.2, 2.7],
  [4.75, 0.596, 2.66, 3.16, 1.6, 2.2, 2.9],
  [5.25, 0.605, 2.72, 3.36, 1.6, 2.2, 3.1],
  [5.8, 0.611, 2.76, 3.465, 1.6, 2.2, 3.2],
  [6.3, 0.615, 2.78, 3.5, 1.6, 2.2, 3.3],
  [6.9, 0.619, 2.8, 3.45, 1.6, 2.2, 3.35],
  [7.65, 0.625, 2.81, 3.27, 1.6, 2.2, 3.4],
  [9.0, 0.645, 2.8, 3.12, 1.62, 2.6, 3.4],
  [10.5, 0.66, 2.78, 2.99, 1.7, 3.0, 3.0],
  [12.5, 0.6, 2.72, 2.86, 1.8, 3.4, 3.0],
  [13.5, 0.5, 2.66, 2.77, 1.8, 3.4, 3.0],
  [14.5, 0.4, 2.6, 2.7, 1.78, 3.4, 3.0],
  [16.0, 0.26, 2.5, 2.62, 1.72, 3.0, 2.6],
  [17.2, 0.14, 2.4, 2.52, 1.8, 2.6, 2.4],
  [17.6, 0.11, 2.36, 2.46, 1.9, 2.4, 2.4],
  [17.95, 0.02, 2.25, 2.29, 2.21, 2.0, 2.0],
]);
const GLASS0 = 4.3;
const GLASS1 = 7.65;
const BOW = 5.25;
/** Coarse test: station lies in the cockpit (transparent upper skin somewhere around the ring). */
const inGlass = (s: number) => s >= GLASS0 - 1e-6 && s <= GLASS1 + 1e-6;
/** Upper-arc fraction of ring index j: 0 at the top centreline, 1 at either rail; −1 on the lower arc. */
const upFrac = (j: number) => {
  j = ((j % NT) + NT) % NT;
  return j <= 12 ? j / 12 : j >= 36 ? (48 - j) / 12 : -1;
};
/** Rail index on the right (u → j); mirror with 48 − j. */
const jOfU = (u: number) => u * 12;
/** One-piece windscreen: its base runs from the nose top (s 4.30) down and aft to the rail at the bow. */
const glassS0 = (u: number) => GLASS0 + (BOW - GLASS0) * (1 - pw(Math.cos((u * Math.PI) / 2), 0.9));
/** Canopy aft frame: swept forward toward the rails. */
const glassS1 = (u: number) => GLASS1 - 0.38 * (1 - pw(Math.cos((u * Math.PI) / 2), 0.9));
const inGlassAt = (s: number, u: number) => u >= 0 && s >= glassS0(u) - 1e-6 && s <= glassS1(u) + 1e-6;
/** The bubble swells outboard of its rails (pilot's look-down), most around the ejection seat. */
const bulge = (s: number) => (s > BOW && s < GLASS1 ? 0.2 * pw(Math.sin((Math.PI * (s - BOW)) / (GLASS1 - BOW)), 0.8) : 0);
const bulgeU = (f: number) => Math.sqrt(Math.max(0, Math.sin(2 * f))) * Math.sin(f) ** 2;

function tubeParams(s: number) {
  if (s < RADOME) {
    const rho = Math.max(0, Math.sqrt(OGIVE * OGIVE - (RADOME - s) ** 2) + 0.5 - OGIVE);
    const r = Math.pow(rho / 0.5, 0.94) * 0.5;
    return { xS: r, yS: 2.06 + 0.06 * (s / RADOME), hU: r * 1.0, hL: r, nU: 2, nL: 2 };
  }
  const [xS, yS, yT, yB, nU, nL] = TUBE(s);
  return { xS, yS, hU: yT - yS, hL: yS - yB, nU, nL };
}
/** 48 points around: 0 top, 12 right sill, 24 bottom, 36 left sill. Fractional j allowed. */
const NT = 48;
function tubeAt(s: number, j: number): V {
  const p = tubeParams(s);
  j = ((j % NT) + NT) % NT;
  const q = Math.PI / 2;
  let x: number;
  let y: number;
  const b = bulge(s);
  if (j <= 12) {
    const f = (j / 12) * q;
    x = p.xS * pw(Math.sin(f), 2 / p.nU) * (1 + b * bulgeU(f));
    y = p.yS + p.hU * pw(Math.cos(f), 2 / p.nU);
  } else if (j <= 24) {
    const f = ((j - 12) / 12) * q;
    x = p.xS * pw(Math.cos(f), 2 / p.nL);
    y = p.yS - p.hL * pw(Math.sin(f), 2 / p.nL);
  } else if (j <= 36) {
    const f = ((36 - j) / 12) * q;
    x = -p.xS * pw(Math.cos(f), 2 / p.nL);
    y = p.yS - p.hL * pw(Math.sin(f), 2 / p.nL);
  } else {
    const f = ((48 - j) / 12) * q;
    x = -p.xS * pw(Math.sin(f), 2 / p.nU) * (1 + b * bulgeU(f));
    y = p.yS + p.hU * pw(Math.cos(f), 2 / p.nU);
  }
  return [x, y, Z(s)];
}
/** Point on the tube skin lifted `off` along the outward normal. */
function tubeOn(s: number, j: number, off = 0.004): V {
  const p = tubeAt(s, j);
  if (!off) return p;
  const ds = sub(tubeAt(s + 0.01, j), tubeAt(s - 0.01, j));
  const dj = sub(tubeAt(s, j + 0.05), tubeAt(s, j - 0.05));
  let n = unit(cross(dj, ds));
  const c: V = [0, tubeParams(s).yS, Z(s)];
  if (n[0] * (p[0] - c[0]) + n[1] * (p[1] - c[1]) < 0) n = scl(n, -1);
  return add(p, scl(n, off));
}
/** Tube skin index j (right side, 0…24) at height y — for mounting probes on the flank. */
function tubeJAtY(s: number, y: number) {
  let a = 0;
  let b = 24;
  for (let k = 0; k < 30; k++) {
    const m = (a + b) / 2;
    if (tubeAt(s, m)[1] > y) a = m;
    else b = m;
  }
  return (a + b) / 2;
}
/** Tube skin index j on the lower arc at lateral offset x (right 12…24, left 24…36) — for belly outlines. */
function tubeJAtX(s: number, x: number) {
  let a = 12;
  let b = 24;
  for (let k = 0; k < 30; k++) {
    const m = (a + b) / 2;
    if (tubeAt(s, m)[0] > Math.abs(x)) a = m;
    else b = m;
  }
  const j = (a + b) / 2;
  return x >= 0 ? j : 48 - j;
}
function inTube(p: V, m: number) {
  const s = p[2] + HALF;
  if (s < 0.05 || s > 17.9) return false;
  const q = tubeParams(s);
  const dy = p[1] - q.yS;
  const ax = q.xS - m;
  if (ax <= 0) return false;
  if (dy >= 0) {
    if (inGlass(s)) return false;
    const ay = q.hU - m;
    return ay > 0 && pw(Math.abs(p[0]) / ax, q.nU) + pw(dy / ay, q.nU) < 1;
  }
  const ay = q.hL - m;
  return ay > 0 && pw(Math.abs(p[0]) / ax, q.nL) + pw(-dy / ay, q.nL) < 1;
}

/* ---- intake ducts → centre body → engine nacelles (right side; mirrored) */

/** [s, inner wall x, outer wall x, top y, bottom y, corner radius] */
const DUCT = table([
  [5.5, 0.77, 1.75, 2.66, 1.36, 0.07],
  [7.2, 0.77, 1.75, 2.68, 1.37, 0.08],
  [8.6, 0.6, 1.75, 2.72, 1.38, 0.1],
  [10.0, 0.3, 1.75, 2.75, 1.41, 0.12],
  [12.0, 0.04, 1.75, 2.77, 1.45, 0.14],
  [14.6, 0.04, 1.75, 2.78, 1.5, 0.16],
  [16.0, 0.1, 1.45, 2.74, 1.52, 0.4],
  [17.2, 0.08, 1.28, 2.72, 1.52, 0.6],
  [17.95, 0.11, 1.25, 2.69, 1.55, 0.57],
]);
const LIP = 5.5;
const RAKE = 0.6;
const NOZ = { x: 0.68, y: 2.12 };
const DM = { h: 8, v: 10, c: 4 }; // 52 points around

function ductGeom(sb: number) {
  const [xin, xout, ytp, ybt, r] = DUCT(sb);
  return { xin, xout, ytp, ybt, r, cx: (xin + xout) / 2, cy: (ytp + ybt) / 2, hw: (xout - xin) / 2, hh: (ytp - ybt) / 2 };
}
const rakeAt = (sb: number, y: number, ytp: number, ybt: number) => RAKE * clamp((ytp - y) / (ytp - ybt)) * clamp(1 - (sb - LIP) / 1.6);
function ductRing(sb: number, inset = 0): V[] {
  const g = ductGeom(sb);
  return rrect(g.cx, g.cy, g.hw - inset, g.hh - inset, g.r, DM.h, DM.v, DM.c).map(([x, y]) => [x, y, Z(sb + rakeAt(sb, y, g.ytp, g.ybt))] as V);
}
function inDuct(p: V, m: number) {
  const s = p[2] + HALF;
  if (s < LIP || s > 17.95) return false;
  const g = ductGeom(s);
  if (s < LIP + RAKE * clamp((g.ytp - p[1]) / (g.ytp - g.ybt)) + m) return false;
  return inRRect(Math.abs(p[0]), p[1], g.cx, g.cy, g.hw, g.hh, Math.min(g.r, g.hw, g.hh), m);
}

/* ---- tail booms (stabilator pivots, fin roots) */

/** [s, centre x, half-width, bottom y, top y, corner radius] */
const BOOM = table([
  [12.6, 1.62, 0.03, 2.4, 2.56, 0.03],
  [13.4, 1.62, 0.13, 2.12, 2.78, 0.07],
  [14.3, 1.62, 0.17, 1.98, 2.88, 0.08],
  [18.6, 1.625, 0.155, 2.02, 2.86, 0.08],
  [19.0, 1.63, 0.1, 2.16, 2.7, 0.07],
  [19.2, 1.63, 0.05, 2.33, 2.5, 0.05],
]);
function boomRing(s: number): V[] {
  const [cx, hw, yb, ytp, r] = BOOM(s);
  return rrect(cx, (yb + ytp) / 2, hw, (ytp - yb) / 2, r, 2, 8, 4).map(([x, y]) => [x, y, Z(s)] as V);
}
function inBoom(p: V, m: number) {
  const s = p[2] + HALF;
  if (s < 12.6 || s > 19.2) return false;
  const [cx, hw, yb, ytp, r] = BOOM(s);
  return inRRect(Math.abs(p[0]), p[1], cx, (yb + ytp) / 2, hw, (ytp - yb) / 2, Math.min(r, hw, (ytp - yb) / 2), m);
}

/* ---- wing (cropped delta, 45° LE, raked tips, 1° anhedral) */

const WING = {
  root: 1.75,
  tip: 6.525,
  le: (x: number) => (x <= 5.8 ? 6.6 + x : 12.4 + ((x - 5.8) * 2.0) / 0.725),
  te: (x: number) => 13.53 + 0.203 * x,
  y: (x: number) => 2.62 - (x - 1.75) * Math.tan(1 * D2R),
  t: (x: number) => lerp(0.066, 0.03, clamp((x - 1.75) / (6.525 - 1.75))),
};
const wingFoil: Foil = {
  at: (x) => ({ le: [x, WING.y(x), Z(WING.le(x))], c: WING.te(x) - WING.le(x), t: WING.t(x) }),
  chord: [0, 0, 1],
  up: [0, 1, 0],
};

/* ---- all-moving stabilators (dogtooth leading edge) */

const STAB = {
  root: 1.79,
  notch: 2.75,
  tip: 4.305,
  y: 2.24,
  le: (x: number) => (x < 2.75 ? 15.95 + (x - 1.79) * 1.11 : 16.72 + (x - 2.75) * 1.11),
  te: (x: number) => 18.85 + (x - 1.79) * 0.231,
  t: (x: number) => lerp(0.05, 0.04, clamp((x - 1.79) / (4.305 - 1.79))),
};
const stabFoil: Foil = {
  at: (x) => ({ le: [x, STAB.y, Z(STAB.le(x))], c: STAB.te(x) - STAB.le(x), t: STAB.t(x) }),
  chord: [0, 0, 1],
  up: [0, 1, 0],
};

/* ---- twin vertical fins on the booms (1.5° outward cant), dorsal fillet at the root */

const FIN = {
  x0: 1.62,
  y0: 2.88,
  h: 2.65,
  cant: 1.5 * D2R,
  le: (h: number) => (h < 0.4 ? 13.95 + 2.5 * h : 14.65 + 0.7536 * h),
  te: (h: number) => 18.45 - 0.2453 * h,
  T: (h: number) => lerp(0.17, 0.055, clamp(h / 2.65)),
};
const finFoil: Foil = {
  at: (h) => {
    const c = FIN.te(h) - FIN.le(h);
    return { le: [FIN.x0 + h * Math.sin(FIN.cant), FIN.y0 + h * Math.cos(FIN.cant), Z(FIN.le(h))], c, t: FIN.T(h) / c };
  },
  chord: [0, 0, 1],
  up: [Math.cos(FIN.cant), -Math.sin(FIN.cant), 0],
};

/* ---- landing gear */

const GEAR = {
  main: { s: 10.7, x: 1.375, r: 0.44, w: 0.25, strutX: 1.19 },
  nose: { s: 5.3, r: 0.28, w: 0.17 },
};

/* ============================================================================ BUILDERS */

const hideTube: Hide = (p) => inDuct(p, 0.012) || inBoom(p, 0.012);
const hideDuct: Hide = (p) => inTube(p, 0.012) || inBoom(p, 0.012);
const hideBoom: Hide = (p) => inDuct(p, 0.012) || inTube(p, 0.012);

function fuselage(L: Lines, S: Solids) {
  const sT: number[] = [];
  for (let i = 0; i <= 14; i++) sT.push(RADOME * Math.pow(i / 14, 1.5));
  for (const s of [...stations([3.2, GLASS0]), ...stations([GLASS0, BOW, GLASS1], 0.1).slice(1), ...stations([GLASS1, 17.95]).slice(1)]) if (s > RADOME + 0.05) sT.push(s);
  const P = sT.map((s) => Array.from({ length: NT }, (_, j) => tubeAt(s, j)));
  const glassFace = (i: number, j: number) => {
    const u = upFrac(j + 0.5);
    return (j >= 36 || j < 12) && inGlassAt(sT[i], u) && inGlassAt(sT[i + 1], u);
  };
  grid(L, S, P, {
    closed: true,
    hide: hideTube,
    ring: (i, j) => {
      const s = sT[i];
      if (inGlassAt(s, upFrac(j + 0.5))) return 0;
      if (i === 14) return 0.62; // radome seam
      if (i < 14) return i % 2 === 0 && i > 2 ? 0.08 : 0;
      if (Math.abs(s - 10.6) < 1e-3 || Math.abs(s - 14.6) < 1e-3) return 0.3;
      return isFrame(s) ? 0.12 : 0;
    },
    long: (j, i) => {
      const u = upFrac(j);
      if (u >= 0 && inGlassAt(sT[i], u) && inGlassAt(sT[i + 1], u)) return 0;
      if (sT[i] < RADOME - 1e-6) return j % 6 === 0 ? (j % 12 === 0 ? 0.16 : 0.1) : 0;
      if (sT[i] > 15.6 && j % 4 !== 0) return 0;
      if (j === 12 || j === 36) return sT[i] < RADOME ? 0.2 : sT[i] < BOW ? 0.3 : 0.55;
      if (j === 0) return 0.42;
      if (j === 24) return 0.3;
      if (j % 4 === 0) return 0.2;
      return j % 2 === 0 ? 0.12 : 0;
    },
    face: (i, j) => !glassFace(i, j),
  });
  cap(S, P[P.length - 1]);

  // cockpit frames below the rails, radome bulkhead fastener row
  for (const s of [BOW, glassS1(1)]) pl(L, Array.from({ length: 25 }, (_, k) => tubeOn(s, 12 + k, 0.003)), 0.3);
  rivets(L, Array.from({ length: NT + 1 }, (_, j) => tubeOn(3.08, j, 0.003)), 0.014, 0.075, 0.2);
  // radome: lock ring, tip cap, four lightning-diverter strips
  pl(L, Array.from({ length: NT }, (_, j) => tubeOn(3.0, j, 0.003)), 0.28, true);
  pl(L, Array.from({ length: NT }, (_, j) => tubeOn(0.16, j, 0.002)), 0.5, true);
  for (const jc of [3, 15, 27, 39]) {
    const pts: V[] = [];
    for (let k = 0; k <= 12; k++) pts.push(tubeOn(lerp(0.5, 2.85, k / 12), jc, 0.003));
    pl(L, pts, 0.22);
  }

  // forward fuselage: avionics bay doors (both sides), canopy-sill seam, gun-bay style fastener rows
  for (const side of [1, -1]) {
    const J = (j: number) => (side > 0 ? j : 48 - j);
    const door = (s0: number, s1: number, j0: number, j1: number, al: number) => {
      const pts: V[] = [];
      for (let k = 0; k <= 8; k++) pts.push(tubeOn(lerp(s0, s1, k / 8), J(j0)));
      for (let k = 0; k <= 6; k++) pts.push(tubeOn(s1, J(lerp(j0, j1, k / 6))));
      for (let k = 0; k <= 8; k++) pts.push(tubeOn(lerp(s1, s0, k / 8), J(j1)));
      for (let k = 0; k <= 6; k++) pts.push(tubeOn(s0, J(lerp(j1, j0, k / 6))));
      pl(L, pts, al, true);
      rivets(L, pts, 0.018, 0.09, 0.16);
    };
    door(3.12, 4.2, 13.2, 17.6, 0.42);
    if (side > 0) door(4.5, 5.35, 13.6, 17.2, 0.36);
    else door(4.62, 5.18, 13.2, 16.4, 0.6); // boarding-ladder bay (door open, see ladder())
    // AOA vane + pitot probe with red-flag cover
    const ja = tubeJAtY(3.95, 2.42);
    const pa = tubeOn(3.95, J(ja), 0);
    const out = side;
    pl(L, [pa, add(pa, [0.07 * out, 0.02, -0.03]), add(pa, [0.07 * out, 0.07, 0.05]), add(pa, [0.0, 0.05, 0.08])], 0.6);
    const jp = tubeJAtY(3.3, 2.24);
    const pb = tubeOn(3.3, J(jp), 0);
    const mast = add(pb, [0.085 * out, 0, 0]);
    sg(L, pb, mast, 0.75);
    sg(L, add(pb, [0, 0, 0.06]), add(mast, [0, 0, 0.03]), 0.5);
    const tip = add(mast, [0, 0, -0.44]);
    sg(L, add(mast, [0, 0.012, 0]), add(tip, [0, 0.012, 0]), 0.75);
    sg(L, add(mast, [0, -0.012, 0]), add(tip, [0, -0.012, 0]), 0.75);
    // pitot cover sleeve + streamer
    const sl0 = add(tip, [0, 0, 0.02]);
    const sl1 = add(tip, [0, 0, 0.16]);
    for (const [dy, dx] of [
      [0.022, 0],
      [-0.022, 0],
      [0, 0.022],
      [0, -0.022],
    ])
      sg(L, add(sl0, [dx, dy, 0]), add(sl1, [dx, dy, 0]), 0.7);
    L.circle(sl0, 0.022, [1, 0, 0], [0, 1, 0], 10, 0.7);
    L.circle(sl1, 0.022, [1, 0, 0], [0, 1, 0], 10, 0.5);
    streamer(L, add(sl0, [0, -0.022, 0.06]), 0.42, [0.02 * out, 0, 0.03], [HANG_FA[0] * out, 0, HANG_FA[2]]);
  }

  // dorsal spine: speed brake (hinged at its front edge), UHF/TACAN blades
  {
    const s0 = 8.55;
    const s1 = 10.95;
    const jm = 9.2;
    const pts: V[] = [];
    for (let k = 0; k <= 16; k++) pts.push(tubeOn(s0, lerp(-jm, jm, k / 16), 0.005));
    for (let k = 1; k <= 12; k++) pts.push(tubeOn(lerp(s0, s1, k / 12), jm, 0.005));
    for (let k = 1; k <= 16; k++) pts.push(tubeOn(s1, lerp(jm, -jm, k / 16), 0.005));
    for (let k = 1; k < 12; k++) pts.push(tubeOn(lerp(s1, s0, k / 12), -jm, 0.005));
    pl(L, pts, 0.6, true);
    rivets(L, pts, 0.02, 0.08, 0.2);
    for (const j of [-6, -3, 3, 6]) pl(L, [tubeOn(s0 + 0.22, j, 0.005), tubeOn(s1 - 0.22, j, 0.005)], 0.16);
    for (const s of [9.35, 10.15]) {
      const q: V[] = [];
      for (let k = 0; k <= 10; k++) q.push(tubeOn(s, lerp(-jm + 0.8, jm - 0.8, k / 10), 0.005));
      pl(L, q, 0.16);
    }
    pl(L, Array.from({ length: 17 }, (_, k) => tubeOn(s0 + 0.06, lerp(-jm, jm, k / 16), 0.005)), 0.35);
  }
  blade(L, S, tubeAt(11.6, 0), 0.24, 0.26, 0.12, 1);
  blade(L, S, tubeAt(7.95, 0), 0.16, 0.22, 0.1, 1);
  blade(L, S, tubeAt(7.4, 24), 0.18, 0.24, 0.11, -1);

  // nose-gear bay outline + aft centre-fairing seam, arresting hook (stowed)
  {
    const bay: V[] = [];
    for (let k = 0; k <= 6; k++) bay.push(tubeOn(4.52, lerp(20.4, 27.6, k / 6), 0.004));
    for (let k = 1; k <= 8; k++) bay.push(tubeOn(lerp(4.52, 6.0, k / 8), 27.6, 0.004));
    for (let k = 1; k <= 6; k++) bay.push(tubeOn(6.0, lerp(27.6, 20.4, k / 6), 0.004));
    for (let k = 1; k < 8; k++) bay.push(tubeOn(lerp(6.0, 4.52, k / 8), 20.4, 0.004));
    pl(L, bay, 0.5, true);
    const h0 = tubeOn(16.35, 24, 0.01);
    const h1 = tubeOn(17.55, 24, 0.01);
    sg(L, h0, add(h1, [0, -0.04, 0]), 0.6);
    sg(L, add(h0, [0.04, 0, 0]), add(h1, [0.04, -0.04, 0]), 0.35);
    sg(L, add(h0, [-0.04, 0, 0]), add(h1, [-0.04, -0.04, 0]), 0.35);
    pl(L, [add(h1, [-0.07, -0.04, 0]), add(h1, [0.07, -0.04, 0]), add(h1, [0.07, -0.1, 0.08]), add(h1, [-0.07, -0.1, 0.08])], 0.6, true);
  }
}

/** Swept blade antenna standing on the skin at p (dir +1 up, −1 down). */
function blade(L: Lines, S: Solids, p: V, h: number, c0: number, c1: number, dir: number) {
  const a: V = [p[0], p[1], p[2] - c0 / 2];
  const b: V = [p[0], p[1], p[2] + c0 / 2];
  const c: V = [p[0], p[1] + h * dir, p[2] + c0 / 2 + 0.05];
  const d: V = [p[0], p[1] + h * dir, p[2] + c0 / 2 + 0.05 - c1];
  pl(L, [a, d, c, b], 0.75);
  S.quad(a, b, c, d);
}

/**
 * Streamer planes hang ~35° off the aircraft axes so every ribbon shows its width from the front, the
 * side and the 3/4 views alike (never a hairline). HANG for spanwise-hung ribbons, HANG_FA for fore-aft;
 * pass them through tf so the two sides mirror.
 */
const HANG: V = [Math.cos(35 * D2R), 0, Math.sin(35 * D2R)];
const HANG_FA: V = [Math.sin(30 * D2R), 0, Math.cos(30 * D2R)];

/**
 * Red "REMOVE BEFORE FLIGHT" streamer hanging from `top`: a flat ribbon `length` m long (keep it
 * 0.40–0.45), `w` wide across `across` (~1:6–1:8, like the real 2–3" flags). Constant width with only
 * a hint of twist (≤ 15 % narrower at the hem, never crossing), square-cut end and a stitched hem, so
 * it reads as a flag and not a spike.
 */
function streamer(L: Lines, top: V, length: number, sway: V, across: V, w = 0.05) {
  const n = 8;
  const ax = unit(across);
  const e1: V[] = [];
  const e2: V[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const c = add(add(top, [0, -length * t, 0]), scl(sway, t * t));
    const half = (w / 2) * (1 - 0.15 * t * t);
    e1.push(add(c, scl(ax, half)));
    e2.push(add(c, scl(ax, -half)));
  }
  pl(L, e1, 0.55);
  pl(L, e2, 0.55);
  sg(L, e1[0], e2[0], 0.55);
  sg(L, e1[n], e2[n], 0.55);
  sg(L, mix(e1[0], e1[1], 0.45), mix(e2[0], e2[1], 0.45), 0.22);
}

function canopy(L: Lines) {
  /** Curve across the upper arc (rail → top → rail) at s(u). */
  const across = (sOf: (u: number) => number, off: number, n = 24) => {
    const pts: V[] = [];
    for (let k = 0; k <= n; k++) {
      const u = Math.abs(1 - (2 * k) / n);
      const j = k < n / 2 ? 48 - jOfU(u) : jOfU(u);
      pts.push(tubeOn(sOf(u), j, off));
    }
    return pts;
  };
  /** Line along the skin at fixed u (one side), clipped to the glass and to [from, to]. */
  const along = (u: number, side: number, off: number, from = 0, to = 99, ds = 0.1) => {
    const j = side > 0 ? jOfU(u) : 48 - jOfU(u);
    const a = Math.max(glassS0(u), from);
    const b = Math.min(glassS1(u), to);
    const n = Math.max(2, Math.ceil((b - a) / ds));
    return Array.from({ length: n + 1 }, (_, k) => tubeOn(lerp(a, b, k / n), j, off));
  };
  /** Windscreen aft arch (the bow): it leans aft toward the crown, ~16° off vertical. */
  const bowS = (u: number) => BOW + 0.18 * (1 - u);
  // frames: windscreen base, bow, canopy aft frame (doubled where the metal is thick)
  pl(L, across(glassS0, 0.004), 0.92);
  pl(L, across((u) => bowS(u) - 0.04, 0.016), 0.92);
  pl(L, across((u) => bowS(u) + 0.045, 0.016), 0.6);
  pl(L, across((u) => glassS1(u) - 0.12, 0.012), 0.5);
  pl(L, across(glassS1, 0.004), 0.92);
  // glass: a few quiet form lines that stop at the bow, a faint centreline, one glint cluster
  const glass = (u: number, side: number, al: number) => {
    pl(L, along(u, side, 0.003, 0, bowS(u) - 0.075), al);
    pl(L, along(u, side, 0.003, bowS(u) + 0.08), al);
  };
  glass(0, 1, 0.25);
  for (let k = 0; k < 3; k++) {
    // three short parallel strokes high on the left windscreen panel (the boarding side), aft of the HUD
    const s0 = 4.98 + 0.042 * k;
    const u0 = 0.41 - 0.012 * k;
    const f = 1 - 0.28 * k;
    // each stroke runs aft and down the panel — against the HUD combiners' lean, so it reads as a reflection
    pl(L, Array.from({ length: 5 }, (_, q) => tubeOn(s0 + (0.068 * f * q) / 4, 48 - jOfU(u0 - 0.1 * f + (0.1 * f * q) / 4), 0.006)), 0.5 - 0.1 * k);
  }
  for (const side of [1, -1]) {
    const j = side > 0 ? 12 : 36;
    sg(L, tubeOn(bowS(1) - 0.04, j, 0.016), tubeOn(bowS(1) + 0.045, j, 0.016), 0.6);
    // canopy rail from the bow to the aft frame, its lower lip and fastener row
    const ss = stations([BOW, glassS1(1)], 0.1);
    pl(L, ss.map((s) => tubeOn(s, j, 0.006)), 0.9);
    pl(L, ss.map((s) => add(tubeOn(s, j, 0.006), [0, -0.04, 0])), 0.38);
    rivets(L, ss.map((s) => add(tubeOn(s, j, 0.008), [0, -0.075, 0])), 0.014, 0.07, 0.2);
    // two glass form lines per side
    glass(0.45, side, 0.15);
    glass(0.85, side, 0.12);
  }
}

function cockpit(L: Lines, S: Solids) {
  const fl = 2.38;
  const s0 = GLASS0 + 0.05;
  const s1 = GLASS1 - 0.1;
  const w = 0.53;
  const sill = (s: number) => tubeAt(s, 12);
  // tub: floor, walls, rails, bulkheads
  S.quad([-w, fl, Z(s0)], [w, fl, Z(s0)], [w, fl, Z(s1)], [-w, fl, Z(s1)]);
  const n = 12;
  for (let k = 0; k < n; k++) {
    const a = lerp(s0, s1, k / n);
    const b = lerp(s0, s1, (k + 1) / n);
    const ya = sill(a)[1] - 0.012;
    const yb = sill(b)[1] - 0.012;
    for (const sd of [1, -1]) {
      S.quad([sd * w, fl, Z(a)], [sd * w, fl, Z(b)], [sd * w, yb, Z(b)], [sd * w, ya, Z(a)]);
      S.quad([sd * w, ya, Z(a)], [sd * w, yb, Z(b)], [sd * sill(b)[0], sill(b)[1], Z(b)], [sd * sill(a)[0], sill(a)[1], Z(a)]);
    }
  }
  for (const sd of [1, -1]) pl(L, stations([s0, s1], 0.25).map((s) => [sd * w, sill(s)[1] - 0.012, Z(s)] as V), 0.2);
  // instrument panel + glareshield coaming
  const gz = 4.86;
  S.quad([-w, fl, Z(s0)], [w, fl, Z(s0)], [w, 2.99, Z(s0)], [-w, 2.99, Z(s0)]);
  S.quad([-w, 2.99, Z(s0)], [w, 2.99, Z(s0)], [0.46, 3.0, Z(gz)], [-0.46, 3.0, Z(gz)]);
  S.quad([-0.46, 3.0, Z(gz)], [0.46, 3.0, Z(gz)], [0.46, 2.6, Z(gz + 0.02)], [-0.46, 2.6, Z(gz + 0.02)]);
  const coam: V[] = [];
  for (let k = 0; k <= 16; k++) {
    const x = lerp(-0.46, 0.46, k / 16);
    coam.push([x, 3.0 - 0.08 * (x / 0.46) ** 2, Z(gz)]);
  }
  pl(L, coam, 0.6);
  pl(L, coam.map((p) => [p[0], p[1] - 0.05, p[2] + 0.01] as V), 0.3);
  // HUD: base, two combiner glasses leaning aft (tops ≥ 4 cm under the windscreen)
  const hb = 2.99;
  pl(L, [[-0.1, hb, Z(gz - 0.18)], [0.1, hb, Z(gz - 0.18)], [0.1, hb + 0.06, Z(gz - 0.12)], [-0.1, hb + 0.06, Z(gz - 0.12)]], 0.55, true);
  for (const dz of [0, 0.035]) {
    const a: V = [-0.08, hb + 0.06, Z(gz - 0.08 + dz)];
    const b: V = [0.08, hb + 0.06, Z(gz - 0.08 + dz)];
    const c: V = [0.08, hb + 0.165, Z(gz + 0.01 + dz)];
    const d: V = [-0.08, hb + 0.165, Z(gz + 0.01 + dz)];
    pl(L, [a, b, c, d], dz ? 0.4 : 0.7, true);
  }
  // ACES II seat
  const sb = 7.05; // seat-back station at the cushion
  const lean = 0.28;
  const back = (y: number) => Z(sb + (y - 2.55) * lean);
  const sw = 0.24;
  pl(L, [[-sw, 2.55, back(2.55)], [-sw, 3.12, back(3.12)], [sw, 3.12, back(3.12)], [sw, 2.55, back(2.55)]], 0.5);
  // headrest / parachute container (top ≥ 4 cm under the canopy)
  const ht = 3.28;
  const hd = 0.1;
  const hr: [number, number][] = [
    [-0.17, 3.1],
    [-0.17, ht],
    [0.17, ht],
    [0.17, 3.1],
  ];
  pl(L, hr.map(([x, y]) => [x, y, back(y) - 0.04] as V), 0.78, true);
  pl(L, hr.map(([x, y]) => [x, y, back(y) + hd] as V), 0.4, true);
  for (const [x, y] of hr) sg(L, [x, y, back(y) - 0.04], [x, y, back(y) + hd], 0.4);
  sg(L, [-0.17, 3.215, back(3.215) - 0.045], [0.17, 3.215, back(3.215) - 0.045], 0.35);
  S.quad([-0.17, 3.1, back(3.1) - 0.04], [0.17, 3.1, back(3.1) - 0.04], [0.17, ht, back(ht) - 0.04], [-0.17, ht, back(ht) - 0.04]);
  // catapult rails (ending under the headrest top), side bucket, ejection handle
  for (const x of [-0.12, 0.12]) sg(L, [x, 2.6, back(2.6) + 0.12], [x, 3.22, back(3.22) + 0.145], 0.4);
  pl(L, [[-0.11, 2.75, Z(6.5)], [-0.1, 2.83, Z(6.47)], [0.1, 2.83, Z(6.47)], [0.11, 2.75, Z(6.5)]], 0.6);
  // aft bulkhead behind the seat
  S.quad([-w, fl, Z(s1)], [w, fl, Z(s1)], [w, 3.05, Z(s1)], [-w, 3.05, Z(s1)]);
  sg(L, [-w, 3.05, Z(s1)], [w, 3.05, Z(s1)], 0.2);
}

function intake(L: Lines, S: Solids, tf: Tf, side: number, texts: TextItem[]) {
  const sD = stations([LIP, 7.3, 8.6, 12.0, 14.6, 16.0, 17.2, 17.95]);
  const P = sD.map((s) => ductRing(s).map(tf));
  const corners = new Set([6, 20, 32, 46]);
  const edges = new Set([4, 8, 18, 22, 30, 34, 44, 48]);
  grid(L, S, P, {
    closed: true,
    hide: hideDuct,
    ring: (i) => {
      const s = sD[i];
      if (i === 0) return 1;
      if (Math.abs(s - 7.3) < 1e-3) return 0.48;
      if (Math.abs(s - 14.6) < 1e-3) return 0.3;
      if (Math.abs(s - 17.2) < 1e-3) return 0.22;
      if (i === sD.length - 1) return 0.6;
      return isFrame(s) ? 0.12 : 0;
    },
    long: (k) => (corners.has(k) ? 0.6 : edges.has(k) ? 0.16 : k % 2 === 0 ? 0.11 : 0),
  });

  // lip thickness: inner lip ring + annulus
  const lip = P[0];
  const inner = ductRing(LIP, 0.038).map(tf);
  pl(L, inner, 0.55, true);
  for (let k = 0; k < lip.length; k++) S.quad(lip[k], lip[(k + 1) % lip.length], inner[(k + 1) % lip.length], inner[k]);

  const g = ductGeom(LIP);
  const face = (y: number, d: number) => Z(LIP + d + RAKE * clamp((g.ytp - y) / (g.ytp - g.ybt)));
  // first-ramp hinge across the intake roof
  for (const [d, al] of [
    [0.16, 0.4],
    [0.3, 0.2],
  ]) {
    const y = g.ytp - 0.06 - d * 0.12;
    sg(L, tf([g.xin + 0.045, y, face(y, d)]), tf([g.xout - 0.045, y, face(y, d)]), al);
  }
  // FOD cover (intake plug) seated just inside the lip, parallel to the raked face, so its stencil
  // reads whole from up to ~80° off the intake axis
  const ins = 0.08;
  const cov = rrect(g.cx, g.cy, g.hw - 0.045, g.hh - 0.045, 0.05, 8, 10, 3).map(([x, y]) => tf([x, y, face(y, ins)]));
  cap(S, cov);
  pl(L, cov, 0.58, true);
  pl(L, rrect(g.cx, g.cy, g.hw - 0.1, g.hh - 0.1, 0.04, 8, 10, 3).map(([x, y]) => tf([x, y, face(y, ins - 0.004)])), 0.22, true);
  const strapY = g.cy + 0.2;
  sg(L, tf([g.xin + 0.1, strapY, face(strapY, ins - 0.006)]), tf([g.xout - 0.1, strapY, face(strapY, ins - 0.006)]), 0.32);
  for (const hx of [g.cx - 0.2, g.cx + 0.2]) {
    const y0 = g.cy + 0.33;
    const y1 = g.cy + 0.4;
    pl(L, [tf([hx - 0.07, y0, face(y0, ins - 0.01)]), tf([hx - 0.07, y1, face(y1, ins - 0.03)]), tf([hx + 0.07, y1, face(y1, ins - 0.03)]), tf([hx + 0.07, y0, face(y0, ins - 0.01)])], 0.5);
  }
  const ty = g.cy - 0.1;
  // stencil: a vertical plane just in front of the raked cover, 1 cm (bottom) to 4 cm (top) behind the lip
  texts.push({ text: "REMOVE BEFORE FLIGHT", position: tf([g.cx, ty, face(ty, ins) - 0.052]), rotationY: Math.PI, height: 0.045, alpha: 0.85, style: "sans" });
  // streamer on a lanyard from the cover's lower outboard corner, over the bottom lip
  {
    const x = g.xout - 0.2;
    const cord: V[] = [
      [x, g.ybt + 0.1, face(g.ybt + 0.1, ins - 0.012)],
      [x, g.ybt + 0.032, face(g.ybt + 0.032, -0.006)],
      [x, g.ybt - 0.012, Z(LIP + RAKE - 0.012)],
    ];
    pl(L, cord.map(tf), 0.5);
    streamer(L, tf(cord[2]), 0.42, tf([0.015, 0, -0.02]), tf(HANG), 0.07);
  }
  // splitter-plate bleed perforations
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 9; c++) {
      const s = 5.72 + c * 0.16 + (r % 2) * 0.08;
      const y = 1.6 + r * 0.2;
      if (s < LIP + RAKE * clamp((g.ytp - y) / (g.ytp - g.ybt)) + 0.06) continue;
      sg(L, tf([g.xin - 0.003, y, Z(s)]), tf([g.xin - 0.003, y + 0.05, Z(s)]), 0.2);
    }

  // bypass / bleed-air louvres on the intake roof, behind the ramps
  {
    const yr = (s: number) => ductGeom(s).ytp + 0.004;
    const x0 = g.xin + 0.2;
    const x1 = g.xout - 0.2;
    pl(L, rrect(6.98, (x0 + x1) / 2, 0.24, (x1 - x0) / 2, 0.03, 4, 6, 3).map(([s, x]) => tf([x, yr(s), Z(s)])), 0.5, true);
    for (let k = 1; k < 6; k++) {
      const s = 6.74 + (0.48 * k) / 6;
      sg(L, tf([x0 + 0.03, yr(s), Z(s)]), tf([x1 - 0.03, yr(s), Z(s)]), 0.26);
    }
  }

  // --- outer wall: national insignia, access panels, gun port / refuel door
  const ox = (s: number) => ductGeom(s).xout + 0.004;
  insignia(L, tf, 7.98, 2.03, 0.27, ox(7.98));
  const panel = (s0: number, s1: number, y0: number, y1: number, al: number) => {
    const pts: V[] = rrect((s0 + s1) / 2, (y0 + y1) / 2, (s1 - s0) / 2, (y1 - y0) / 2, 0.04, 6, 6, 3).map(([s, y]) => tf([ox(s), y, Z(s)]));
    pl(L, pts, al, true);
    const inr = rrect((s0 + s1) / 2, (y0 + y1) / 2, (s1 - s0) / 2 - 0.035, (y1 - y0) / 2 - 0.035, 0.02, 6, 6, 3).map(([s, y]) => tf([ox(s), y, Z(s)]));
    rivets(L, inr, 0.016, 0.09, 0.15);
  };
  panel(8.75, 10.35, 1.62, 2.36, 0.3);
  panel(10.55, 12.15, 1.62, 2.36, 0.3);
  panel(12.35, 13.95, 1.66, 2.4, 0.3);
  panel(14.15, 15.05, 1.74, 2.42, 0.26);
  // rotating-inlet hinge line, low on the wall
  sg(L, tf([ox(6.3), 1.52, Z(6.3)]), tf([ox(7.3), 1.52, Z(7.3)]), 0.3);
  L.circle(tf([ox(7.3) + 0.002, 1.52, Z(7.3)]), 0.05, [0, 1, 0], [0, 0, 1], 12, 0.5);
  if (side > 0) {
    // M61A1 muzzle port in the right wing glove + gas vents
    const gp = rrect(8.85, 2.58, 0.1, 0.04, 0.035, 4, 2, 3).map(([s, y]) => tf([ox(s), y, Z(s)]));
    pl(L, gp, 0.75, true);
    for (let k = 0; k < 4; k++) sg(L, tf([ox(9.1 + k * 0.07), 2.52, Z(9.1 + k * 0.07)]), tf([ox(9.1 + k * 0.07), 2.64, Z(9.1 + k * 0.07)]), 0.4);
  } else {
    // air-refuelling receptacle door on the left glove
    const yr = (s: number) => ductGeom(s).ytp + 0.004;
    const d = rrect(9.15, 1.27, 0.3, 0.15, 0.05, 4, 4, 3).map(([s, x]) => tf([x, yr(s), Z(s)]));
    pl(L, d, 0.6, true);
    sg(L, tf([1.15, yr(8.9), Z(8.9)]), tf([1.39, yr(8.9), Z(8.9)]), 0.35);
  }

  // --- underside: main-gear well doors, Sparrow wells, engine bay doors
  const uy = (s: number) => ductGeom(s).ybt - 0.004;
  const under = (s0: number, s1: number, x0: number, x1: number, al: number) =>
    pl(L, rrect((s0 + s1) / 2, (x0 + x1) / 2, (s1 - s0) / 2, (x1 - x0) / 2, 0.04, 6, 4, 3).map(([s, x]) => tf([x, uy(s), Z(s)])), al, true);
  under(9.45, 10.62, 0.82, 1.56, 0.42);
  sg(L, tf([1.19, uy(9.45), Z(9.45)]), tf([1.19, uy(10.62), Z(10.62)]), 0.22);
  under(8.3, 11.55, 1.38, 1.66, 0.22);
  under(11.85, 14.6, 1.38, 1.66, 0.22);
  under(14.75, 16.0, 0.3, 1.1, 0.3);
}

/** US national insignia (low-vis outline) on a vertical wall at x = wx, centred (s0, y0). */
function insignia(L: Lines, tf: Tf, s0: number, y0: number, R: number, wx: number) {
  const P = (u: number, v: number): V => tf([wx, y0 + v, Z(s0 + u)]);
  const circ: V[] = [];
  for (let k = 0; k < 48; k++) circ.push(P(Math.cos((k / 48) * TAU) * R, Math.sin((k / 48) * TAU) * R));
  pl(L, circ, 0.62, true);
  const star: V[] = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 5;
    const r = k % 2 === 0 ? R * 0.97 : R * 0.97 * 0.382;
    star.push(P(Math.cos(a) * r, Math.sin(a) * r));
  }
  pl(L, star, 0.62, true);
  const top = R * 0.3;
  const bot = -R * 0.2;
  for (const sd of [1, -1]) {
    const ut = Math.sqrt(R * R - top * top) * sd;
    const ub = Math.sqrt(R * R - bot * bot) * sd;
    pl(L, [P(ut, top), P(2 * R * sd, top), P(2 * R * sd, bot), P(ub, bot)], 0.62);
    const st = top - (top - bot) / 3;
    const sb = bot + (top - bot) / 3;
    pl(L, [P(Math.sqrt(R * R - st * st) * sd, st), P(1.92 * R * sd, st), P(1.92 * R * sd, sb), P(Math.sqrt(R * R - sb * sb) * sd, sb)], 0.32);
  }
}

function boom(L: Lines, S: Solids, tf: Tf) {
  const sB = stations([12.6, 13.4, 14.3, 18.6, 19.0, 19.2]);
  const P = sB.map((s) => boomRing(s).map(tf));
  const corners = new Set([3, 15, 21, 33]);
  grid(L, S, P, {
    closed: true,
    hide: hideBoom,
    ring: (i) => (Math.abs(sB[i] - 18.6) < 1e-3 ? 0.4 : i === sB.length - 1 ? 0.5 : isFrame(sB[i]) ? 0.11 : 0),
    long: (k) => (corners.has(k) ? 0.5 : k % 2 === 1 ? 0.1 : 0),
  });
  cap(S, P[P.length - 1]);
  // stabilator pivot + actuator fairing seam, tail light
  L.circle(tf([1.795, STAB.y, Z(17.45)]), 0.11, [0, 1, 0], [0, 0, 1], 18, 0.55);
  L.circle(tf([1.795, STAB.y, Z(17.45)]), 0.045, [0, 1, 0], [0, 0, 1], 10, 0.4);
  pl(L, [tf([1.79, 2.62, Z(16.2)]), tf([1.79, 2.62, Z(18.5)])], 0.22);
  pl(L, [tf([1.79, 2.0, Z(16.2)]), tf([1.79, 2.0, Z(18.5)])], 0.22);
  L.circle(tf([1.63, 2.415, Z(19.205)]), 0.03, [1, 0, 0], [0, 1, 0], 8, 0.6);
}

function nozzle(L: Lines, S: Solids, tf: Tf) {
  const c: V = [NOZ.x, NOZ.y, 0];
  const base = { c, ax: [0, 0, 1] as V, u: [1, 0, 0] as V, v: [0, 1, 0] as V, tf };
  // outer convergent-divergent flaps
  lathe(L, S, {
    ...base,
    prof: [
      [Z(17.95), 0.57, 0.62],
      [Z(18.12), 0.566, 0.32],
      [Z(18.55), 0.532, 0.14],
      [Z(18.95), 0.49, 0.95],
    ],
    seg: 36,
    long: (j) => (j % 2 === 0 ? 0.34 : 0.12),
  });
  // exit lip + liner (seen from behind), turbine face
  const inner = lathe(L, S, {
    ...base,
    prof: [
      [Z(18.95), 0.468, 0.6],
      [Z(18.78), 0.455, 0.16],
      [Z(18.3), 0.44, 0.14],
      [Z(17.7), 0.43, 0.3],
    ],
    seg: 36,
    long: (j) => (j % 6 === 0 ? 0.12 : 0),
  });
  cap(S, inner[inner.length - 1]);
  const outerExit = Array.from({ length: 36 }, (_, j) => tf([NOZ.x + Math.cos((j / 36) * TAU) * 0.49, NOZ.y + Math.sin((j / 36) * TAU) * 0.49, Z(18.95)]));
  for (let j = 0; j < 36; j++) S.quad(outerExit[j], outerExit[(j + 1) % 36], inner[0][(j + 1) % 36], inner[0][j]);
  const fz = Z(17.72);
  for (const [r, al] of [
    [0.33, 0.32],
    [0.22, 0.3],
    [0.1, 0.4],
  ])
    L.circle(tf([NOZ.x, NOZ.y, fz]), r, [1, 0, 0], [0, 1, 0], 28, al);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    sg(L, tf([NOZ.x + Math.cos(a) * 0.1, NOZ.y + Math.sin(a) * 0.1, fz]), tf([NOZ.x + Math.cos(a) * 0.42, NOZ.y + Math.sin(a) * 0.42, fz]), 0.2);
  }
  // actuator ring
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.26;
    const p0: V = [NOZ.x + Math.cos(a) * 0.575, NOZ.y + Math.sin(a) * 0.575, Z(17.98)];
    const p1: V = [NOZ.x + Math.cos(a) * 0.545, NOZ.y + Math.sin(a) * 0.545, Z(18.42)];
    sg(L, tf(p0), tf(p1), 0.32);
  }
}

function wing(L: Lines, S: Solids, tf: Tf) {
  const us = [1.45, WING.root, ...stations([WING.root, 5.8], 0.24).slice(1), 5.98, 6.16, 6.34, WING.tip];
  foilSolid(S, wingFoil, us, tf);
  const vis = us.filter((u) => u >= WING.root);
  foilMesh(L, wingFoil, vis, WING.root, WING.tip, tf, { ribEvery: 0.48, mesh: 0.1, spars: [0.14, 0.66], le: 0.95, te: 0.9, tip: 0.9, root: 0.6 });
  // flap + aileron
  const surf = (x0: number, x1: number, hc: number) => {
    const hx = (x: number) => 1 - hc / (WING.te(x) - WING.le(x));
    for (const sd of [1, -1]) {
      foilSpan(L, wingFoil, vis, x0, x1, hx, sd, 0.6, tf);
      for (const x of [x0, x1]) foilRib(L, wingFoil, x, 0.6, tf, hx(x), 1, [sd]);
    }
  };
  surf(1.95, 3.95, 0.86);
  surf(4.06, 5.74, 0.62);
  // fuel / systems access panels: one spanwise band in the wing box between the spars, two rib bays
  // each, the gaps straddling the ribs (every 0.48 m from the root); formation-light strip outboard
  for (let k = 0; k < 3; k++) {
    const u0 = WING.root + 0.48 * (1 + 2 * k);
    foilPanel(L, wingFoil, u0 + 0.04, u0 + 0.92, 0.22, 0.44, 1, 0.2, tf, 0.1);
  }
  foilPanel(L, wingFoil, WING.root + 0.52, WING.root + 1.4, 0.22, 0.44, -1, 0.2, tf);
  foilPanel(L, wingFoil, 5.55, 5.61, 0.22, 0.5, 1, 0.55, tf);
  // wingtip position light
  const wt = foilPt(wingFoil, WING.tip, 0.1, 1);
  L.circle(tf(wt), 0.03, [1, 0, 0], [0, 0, 1], 8, 0.6);
  pylon(L, S, tf);
}

/** Wing pylon (station 2/8) with AIM-9 launch rails both sides. */
function pylon(L: Lines, S: Solids, tf: Tf) {
  const x = 3.85;
  const low = (s: number) => {
    const c = WING.te(x) - WING.le(x);
    const xi = clamp((s - WING.le(x)) / c);
    return WING.y(x) - yt(xi) * WING.t(x) * c;
  };
  const sa = 11.0;
  const sb = 13.55;
  const depth = 0.36;
  const prof = (k: number): [number, number] => {
    const t = k / 8;
    const s = lerp(sa, sb, t);
    return [s, low(s)];
  };
  const top: [number, number][] = Array.from({ length: 9 }, (_, k) => prof(k));
  const bot: [number, number][] = [
    [sa + 0.32, low(sa) - depth],
    [sb - 0.25, low(sb) - depth + 0.02],
  ];
  for (const dx of [-0.055, 0.055]) {
    const out: V[] = [...top.map(([s, y]) => [x + dx, y - 0.005, Z(s)] as V), [x + dx, bot[1][1], Z(bot[1][0])], [x + dx, bot[0][1], Z(bot[0][0])]];
    pl(L, out.map(tf), 0.72, true);
    for (let k = 0; k < out.length; k++) {
      const a = out[k];
      const b = out[(k + 1) % out.length];
      S.tri(tf([x + dx, a[1], a[2]]), tf([x + dx, b[1], b[2]]), tf([x + dx, bot[0][1], Z((sa + sb) / 2)]));
    }
  }
  for (const [s, y] of [top[0], [bot[0][0], bot[0][1]], [bot[1][0], bot[1][1]], top[8]] as [number, number][]) sg(L, tf([x - 0.055, y, Z(s)]), tf([x + 0.055, y, Z(s)]), 0.5);
  S.quad(tf([x - 0.055, bot[0][1], Z(bot[0][0])]), tf([x + 0.055, bot[0][1], Z(bot[0][0])]), tf([x + 0.055, bot[1][1], Z(bot[1][0])]), tf([x - 0.055, bot[1][1], Z(bot[1][0])]));
  // LAU-114 rails
  const ry = low(sa) - depth - 0.03;
  for (const dx of [-0.11, 0.11]) {
    const r0 = Z(11.25);
    const r1 = Z(13.15);
    const x0 = x + dx - 0.035;
    const x1 = x + dx + 0.035;
    L.box(tf([Math.min(x0, x1), ry - 0.035, r0]), tf([Math.max(x0, x1), ry + 0.035, r1]), 0.55);
    sg(L, tf([x + dx, ry + 0.035, r0]), tf([x + dx * 0.5, ry + 0.06, r0 + 0.2]), 0.4);
  }
  // RBF pin streamer from the rail
  streamer(L, tf([x + 0.15, ry - 0.035, Z(11.4)]), 0.4, tf([0.02, 0, 0.03]), tf(HANG_FA));
}

function stab(L: Lines, S: Solids, tf: Tf) {
  const inner = stations([STAB.root, STAB.notch - 0.0005], 0.24);
  const outer = stations([STAB.notch, STAB.tip], 0.24);
  const us = [1.66, ...inner, ...outer];
  foilSolid(S, stabFoil, us, tf);
  const vis = us.filter((u) => u >= STAB.root);
  foilMesh(L, stabFoil, vis, STAB.root, STAB.tip, tf, { ribEvery: 0.42, mesh: 0.1, spars: [0.2, 0.62], le: 0, te: 0.9, tip: 0.9, root: 0.55 });
  // leading edge with the dogtooth step
  foilSpan(L, stabFoil, inner, STAB.root, STAB.notch - 0.0005, () => 0, 1, 0.95, tf, 0);
  foilSpan(L, stabFoil, outer, STAB.notch, STAB.tip, () => 0, 1, 0.95, tf, 0);
  sg(L, tf(foilPt(stabFoil, STAB.notch - 0.0005, 0, 1)), tf(foilPt(stabFoil, STAB.notch, 0, 1)), 0.95);
  foilRib(L, stabFoil, STAB.notch, 0.5, tf, 0, 0.12);
}

function fin(L: Lines, S: Solids, tf: Tf) {
  const us = [-0.12, 0, 0.1, 0.2, 0.3, 0.4, ...stations([0.4, FIN.h], 0.22).slice(1)];
  foilSolid(S, finFoil, us, tf);
  const vis = us.filter((u) => u >= 0);
  foilMesh(L, finFoil, vis, 0, FIN.h, tf, { ribEvery: 0.3, mesh: 0.1, spars: [0.16, 0.64], le: 0.95, te: 0.9, tip: 0.9, root: 0.6 });
  // rudder (lower half of the trailing edge)
  const hx = (h: number) => 1 - 0.86 / (FIN.te(h) - FIN.le(h));
  for (const sd of [1, -1]) {
    foilSpan(L, finFoil, vis, 0.12, 1.42, hx, sd, 0.62, tf);
    for (const h of [0.12, 1.42]) foilRib(L, finFoil, h, 0.62, tf, hx(h), 1, [sd]);
    // tail flash band
    for (const h of [1.96, 2.22]) foilRib(L, finFoil, h, 0.42, tf, 0.02, 1, [sd]);
  }
  // formation-light strip (outboard face)
  foilPanel(L, finFoil, 1.55, 1.85, 0.38, 0.41, 1, 0.55, tf);
  // fin-tip antenna fairing
  const tip = finFoil.at(FIN.h).le;
  const cy = tip[1] + 0.046;
  const P = lathe(L, S, {
    c: [tip[0], cy, 0],
    ax: [0, 0, 1],
    u: [1, 0, 0],
    v: [0, 1, 0],
    prof: [
      [Z(17.22), 0.004, 0],
      [Z(17.3), 0.032, 0.3],
      [Z(17.44), 0.05, 0.5],
      [Z(18.06), 0.054, 0.3],
      [Z(18.22), 0.044, 0.6],
      [Z(18.3), 0.016, 0.4],
    ],
    seg: 12,
    long: (j) => (j % 3 === 0 ? 0.4 : 0),
    tf,
  });
  cap(S, P[P.length - 1]);
}

/** Tyre + wheel about the x axis, centre c. */
function wheel(L: Lines, S: Solids, c: V, r: number, w: number, hub: number) {
  const h = w / 2;
  const base = { c, ax: [1, 0, 0] as V, u: [0, 1, 0] as V, v: [0, 0, 1] as V };
  lathe(L, S, {
    ...base,
    prof: [
      [-h * 0.84, hub, 0.5],
      [-h, hub + 0.05, 0],
      [-h, r * 0.8, 0.72],
      [-h * 0.8, r * 0.975, 0.3],
      [-h * 0.3, r, 0.28],
      [h * 0.3, r, 0.28],
      [h * 0.8, r * 0.975, 0.3],
      [h, r * 0.8, 0.72],
      [h, hub + 0.05, 0],
      [h * 0.84, hub, 0.5],
    ],
    seg: 36,
    long: (j, i) => (i >= 2 && i <= 6 && j % 2 === 0 ? 0.14 : 0),
    capStart: true,
    capEnd: true,
  });
  for (const sd of [-1, 1]) {
    const hc: V = [c[0] + sd * h * 0.86, c[1], c[2]];
    L.circle(hc, hub * 0.62, [0, 1, 0], [0, 0, 1], 24, 0.4);
    L.circle(hc, hub * 0.22, [0, 1, 0], [0, 0, 1], 12, 0.55);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      const p: V = [hc[0], hc[1] + Math.cos(a) * hub * 0.42, hc[2] + Math.sin(a) * hub * 0.42];
      L.circle(p, hub * 0.05, [0, 1, 0], [0, 0, 1], 6, 0.35);
    }
  }
}

/** Oleo cylinder from a to b (radius r). */
function strut(L: Lines, a: V, b: V, r: number, al: number, seg = 10) {
  const ax = unit(sub(b, a));
  const u = unit(cross(ax, Math.abs(ax[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const v = cross(ax, u);
  const ring = (p: V) => Array.from({ length: seg }, (_, j) => add(p, add(scl(u, Math.cos((j / seg) * TAU) * r), scl(v, Math.sin((j / seg) * TAU) * r))));
  const A = ring(a);
  const B = ring(b);
  pl(L, A, al, true);
  pl(L, B, al, true);
  for (let j = 0; j < seg; j += 2) sg(L, A[j], B[j], j % 4 === 0 ? al * 0.75 : al * 0.35);
}

/** Wheel chock (wedge face toward the tyre at sFace), spanning x0…x1, with its tyre-side face sloped. */
function chock(L: Lines, S: Solids, x0: number, x1: number, sFace: number, dir: number) {
  const h = 0.15;
  const a = sFace;
  const b = sFace - dir * 0.28;
  const t = sFace - dir * 0.09;
  const sec: [number, number][] = [
    [a + dir * 0.035, 0],
    [b, 0],
    [b, h],
    [t, h],
  ];
  const A = sec.map(([s, y]) => [x0, y, Z(s)] as V);
  const B = sec.map(([s, y]) => [x1, y, Z(s)] as V);
  pl(L, A, 0.72, true);
  pl(L, B, 0.72, true);
  for (let k = 0; k < 4; k++) {
    sg(L, A[k], B[k], k === 3 || k === 2 ? 0.72 : 0.4);
    S.quad(A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]);
  }
  S.quad(A[0], A[1], A[2], A[3]);
  S.quad(B[0], B[1], B[2], B[3]);
  for (let k = 1; k < 4; k++) {
    const x = lerp(x0, x1, k / 4);
    sg(L, [x, h + 0.001, Z(t)], [x, h + 0.001, Z(b)], 0.2);
  }
}

function mainGear(L: Lines, S: Solids, tf: Tf) {
  const G = GEAR.main;
  const axle: V = [G.x, G.r, Z(G.s)];
  const P = (p: V) => tf(p);
  wheel(L, S, tf(axle), G.r, G.w, 0.24);
  const sx = G.strutX;
  const top: V = [sx, 1.43, Z(G.s - 0.14)];
  const mid: V = [sx, 0.98, Z(G.s - 0.05)];
  const bot: V = [sx, G.r + 0.05, Z(G.s)];
  strut(L, P(mid), P(top), 0.075, 0.75);
  strut(L, P(bot), P(add(mid, [0, 0.05, 0])), 0.056, 0.7);
  L.circle(P(mid), 0.085, [1, 0, 0], [0, 0, 1], 12, 0.55);
  // axle stub + brake housing
  sg(L, P([sx, G.r, Z(G.s)]), P([G.x - G.w * 0.42, G.r, Z(G.s)]), 0.7);
  L.circle(P([G.x - G.w * 0.44, G.r, Z(G.s)]), 0.11, [0, 1, 0], [0, 0, 1], 14, 0.4);
  // drag brace (forward) + side brace (inboard)
  const db: V = [sx, 1.05, Z(G.s - 0.07)];
  for (const dx of [-0.03, 0.03]) sg(L, P(add(db, [dx, 0, 0])), P([sx + dx, 1.43, Z(G.s - 0.95)]), 0.62);
  const sb: V = [sx, 1.12, Z(G.s - 0.06)];
  for (const dz of [-0.025, 0.025]) sg(L, P(add(sb, [0, 0, dz])), P([sx - 0.36, 1.43, Z(G.s - 0.1) + dz]), 0.55);
  // torque links
  pl(L, [P([sx, 0.95, Z(G.s - 0.1)]), P([sx, 0.74, Z(G.s - 0.27)]), P([sx, 0.56, Z(G.s - 0.08)])], 0.62);
  // brake line
  pl(L, [P([sx + 0.07, 1.4, Z(G.s - 0.12)]), P([sx + 0.07, 0.98, Z(G.s - 0.02)]), P([sx + 0.06, 0.62, Z(G.s + 0.03)]), P([G.x - G.w * 0.45, 0.56, Z(G.s + 0.02)])], 0.3);
  // gear pin streamer on the side brace
  const pin = P([sx - 0.16, 1.27, Z(G.s - 0.08)]);
  streamer(L, pin, 0.4, [0, 0, 0.04], tf(HANG), 0.06);
  // chocks fore and aft, joined by a rope round the outboard side
  const reach = Math.sqrt(G.r * G.r - (G.r - 0.12) ** 2);
  const x0 = G.x - 0.21;
  const x1 = G.x + 0.21;
  const c = (p: V) => P(p);
  const LL = new Lines();
  const SS = new Solids();
  chock(LL, SS, x0, x1, G.s - reach, 1);
  chock(LL, SS, x0, x1, G.s + reach, -1);
  L.add(LL.build(), c);
  const sol = SS.build();
  for (let i = 0; i < sol.length; i += 9) S.tri(c([sol[i], sol[i + 1], sol[i + 2]]), c([sol[i + 3], sol[i + 4], sol[i + 5]]), c([sol[i + 6], sol[i + 7], sol[i + 8]]));
  const rope: V[] = [];
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    const s = lerp(G.s - reach - 0.2, G.s + reach + 0.2, t);
    rope.push(P([x1 + 0.02, 0.1 + 0.05 * Math.cos((t - 0.5) * Math.PI) - 0.07 * Math.sin(t * Math.PI), Z(s)]));
  }
  pl(L, rope, 0.38);
}

function noseGear(L: Lines, S: Solids) {
  const G = GEAR.nose;
  const axle: V = [0, G.r, Z(G.s)];
  wheel(L, S, axle, G.r, G.w, 0.14);
  const top: V = [0, 1.62, Z(G.s - 0.1)];
  const mid: V = [0, 1.02, Z(G.s - 0.06)];
  strut(L, mid, top, 0.062, 0.75);
  strut(L, [0, 0.66, Z(G.s - 0.035)], add(mid, [0, 0.05, 0]), 0.047, 0.7);
  L.circle(mid, 0.072, [1, 0, 0], [0, 0, 1], 12, 0.55);
  L.circle([0, 1.45, Z(G.s - 0.09)], 0.085, [1, 0, 0], [0, 0, 1], 12, 0.5);
  // fork
  for (const x of [-0.105, 0.105]) pl(L, [[0, 0.66, Z(G.s - 0.035)], [x, 0.6, Z(G.s - 0.02)], [x, G.r, Z(G.s)]], 0.7);
  sg(L, [-0.105, G.r, Z(G.s)], [0.105, G.r, Z(G.s)], 0.6);
  // torque links (front)
  pl(L, [[0, 1.0, Z(G.s - 0.13)], [0, 0.84, Z(G.s - 0.25)], [0, 0.68, Z(G.s - 0.1)]], 0.62);
  // taxi / landing lights on the strut
  for (const [y, r] of [
    [1.2, 0.055],
    [1.33, 0.045],
  ]) {
    const c: V = [0, y, Z(G.s - 0.2)];
    L.circle(c, r, [1, 0, 0], [0, 1, 0], 14, 0.72);
    L.circle(c, r * 0.55, [1, 0, 0], [0, 1, 0], 10, 0.4);
    sg(L, [0, y, Z(G.s - 0.12)], c, 0.4);
  }
  // bay doors closed after extension (the bay outline is drawn with the fuselage): centre split,
  // and the slot the strut passes through
  const belly = (s: number, x: number) => tubeOn(s, tubeJAtX(s, x), 0.004);
  const slot = { s: G.s - 0.08, hs: 0.17, hx: 0.085 };
  for (const [a, b] of [
    [4.52, slot.s - slot.hs],
    [slot.s + slot.hs, 6.0],
  ])
    pl(L, Array.from({ length: 6 }, (_, k) => belly(lerp(a, b, k / 5), 0)), 0.36);
  pl(L, rrect(slot.s, 0, slot.hs, slot.hx, 0.04, 4, 2, 3).map(([s, x]) => belly(s, x)), 0.6, true);
  // pin streamer, chocks
  streamer(L, [0.075, 1.12, Z(G.s - 0.06)], 0.4, [0.03, 0, 0.02], HANG_FA, 0.06);
  const reach = Math.sqrt(G.r * G.r - (G.r - 0.1) ** 2);
  chock(L, S, -0.17, 0.17, G.s - reach, 1);
  chock(L, S, -0.17, 0.17, G.s + reach, -1);
}

/** Integral boarding ladder, extended from its bay in the left forward fuselage. */
function ladder(L: Lines) {
  const sa = 4.74;
  const sb = 5.06;
  const top = (s: number): V => {
    const p = tubeAt(s, 48 - tubeJAtY(s, 2.2));
    return [p[0] - 0.03, 2.2, Z(s)];
  };
  const foot = (s: number): V => [-1.0, 0.0, Z(s)];
  for (const s of [sa, sb]) {
    const a = top(s);
    const b = foot(s);
    sg(L, a, b, 0.85);
    sg(L, add(a, [-0.03, 0, 0]), add(b, [-0.03, 0, 0]), 0.45);
    // telescoping joints
    for (const t of [0.34, 0.67]) {
      const p = mix(a, b, t);
      sg(L, add(p, [0.02, 0, 0]), add(p, [-0.05, 0, 0]), 0.5);
    }
    pl(L, [add(b, [0.06, 0, -0.04]), add(b, [-0.1, 0, -0.04]), add(b, [-0.1, 0, 0.04]), add(b, [0.06, 0, 0.04])], 0.6, true);
  }
  for (let k = 1; k <= 7; k++) {
    const t = k / 8;
    const a = mix(top(sa), foot(sa), t);
    const b = mix(top(sb), foot(sb), t);
    sg(L, a, b, 0.62);
    sg(L, add(a, [-0.03, 0, 0]), add(b, [-0.03, 0, 0]), 0.3);
  }
}

/* ============================================================================== BUILD */

export function buildF15(): SceneGeo {
  const L = new Lines();
  const S = new Solids();
  const texts: TextItem[] = [];

  fuselage(L, S);
  canopy(L);
  cockpit(L, S);
  for (const [side, tf] of [
    [1, ID],
    [-1, MIR],
  ] as [number, Tf][]) {
    intake(L, S, tf, side, texts);
    boom(L, S, tf);
    nozzle(L, S, tf);
    wing(L, S, tf);
    stab(L, S, tf);
    fin(L, S, tf);
    mainGear(L, S, tf);
  }
  noseGear(L, S);
  ladder(L);

  const finTip = finFoil.at(FIN.h).le;
  const wingTip = foilPt(wingFoil, WING.tip, 0.5, 1);
  const iy = (DUCT(LIP)[2] + DUCT(LIP)[3]) / 2;
  const ix = (DUCT(LIP)[0] + DUCT(LIP)[1]) / 2;
  const anchors: Record<string, Vec3> = {
    nose: [0, tubeParams(0).yS, Z(0)],
    canopy: [0, 3.56, Z(6.3)],
    tail: [-finTip[0], finTip[1] + 0.08, Z(17.4)],
    intakeL: [-ix, iy, Z(LIP + RAKE / 2)],
    intakeR: [ix, iy, Z(LIP + RAKE / 2)],
    finL: [-finTip[0], finTip[1] + 0.08, Z(17.4)],
    finR: [finTip[0], finTip[1] + 0.08, Z(17.4)],
    wingtipL: [-wingTip[0], wingTip[1], wingTip[2]],
    wingtipR: wingTip,
    nozzleL: [-NOZ.x, NOZ.y, Z(18.95)],
    nozzleR: [NOZ.x, NOZ.y, Z(18.95)],
    ladder: [-0.85, 1.2, Z(4.9)],
    noseGear: [0, 0.9, Z(GEAR.nose.s)],
  };
  return { lines: [L.build()], solids: [S.build()], texts, anchors };
}
