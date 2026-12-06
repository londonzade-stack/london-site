/**
 * KJAX — Jacksonville International. Taxi & takeoff world for /fly, including the
 * 125th Fighter Wing (Florida Air National Guard) ramp.
 *
 * Frame: meters, y up, ground at y = 0, north = −z, east = +x. Drawn like a CAD plot of the
 * airfield: white hairlines, per-vertex alpha for hierarchy (structure ≈ 1, secondary ≈ 0.5,
 * joints / ground texture ≈ 0.1–0.2), black occluders for every building.
 *
 *   Taxiway B      centerline x = 0 from z = +120 to z = −900, then a right-hand lead-on quarter
 *                  circle (centre (80, −900), r 80 — the same curve story.ts flies) onto the
 *                  runway centerline at (80, −980).
 *   Hold short     across taxiway B where its centerline crosses z = −915 (just into the turn).
 *   Runway 08/26   centerline z = −980, threshold 8 at x = −40, threshold 26 at x = 2960,
 *                  45 m wide (edges z = −957.5 / −1002.5).
 *   125th FW ramp  x −30…−330, z −260…−700. Six F-15 spots at x = −110 (engine parks the jets
 *                  nose +x), two arch-roof maintenance hangars behind them (facades at x = −250).
 *   KJAX scenery   tower (300, −650), terminal + garages x 300…900 / z −150…−380,
 *                  tree-line ring ≈ 2.5–3 km out, approach lights off both runway ends.
 *
 * Anchors: f15_1…f15_6, rampLook, hangarSign, holdShort, lineup, rotate, tower.
 */
import { Lines, Points, Solids, rng } from "../geo";
import type { SceneGeo, TextItem, Vec3 } from "../types";

type P2 = [number, number];
const D2R = Math.PI / 180;

/* ------------------------------------------------------------------------------ layout */

const TWY_HALF = 11.5;
const TWY_START = 120;
/**
 * Lead-on: B's centerline leaves x = 0 at z = z0 heading north and turns right on a quarter circle
 * of radius r (centre (r, z0)) onto the runway centerline. Must satisfy z0 − r = RWY.z. Kept equal
 * to story.ts leadOn() so the camera rides the painted line.
 */
const LEAD = { z0: -900, r: 80 };
const HOLD_Z = -915;
const RWY = { z: -980, x0: -40, x1: 2960, half: 22.5 };
const RAMP = { x0: -330, x1: -30, z0: -700, z1: -260 };
const SPOT_X = -110;
const SPOT_Z = [-330, -390, -450, -510, -570, -630];
const LANE_X = -55; // ramp taxilane centerline
/** Ramp connectors (centre z). Their mouths on taxiway B's west edge, incl. 15 m fillets. */
const CONN = [-285, -675];
const H1 = { xf: -250, xb: -320, zs: -300, zn: -430 };
const H2 = { xf: -250, xb: -320, zs: -470, zn: -600 };
const OPS = { x0: -300, x1: -232, z0: -690, z1: -648, h: 8.6 };
/** KJAX tower: 20–40° right of the nose for the first half of the taxi, so the airport reads while its card is up. */
const TOWER = { x: 300, z: -650 };

/** Key numbers of the taxi/takeoff path, for the engine's camera rig. */
export const KJAX = {
  start: [0, 0, 60] as Vec3,
  taxiwayB: { x: 0, z0: TWY_START, z1: -900 },
  leadOn: { center: [LEAD.r, 0, LEAD.z0] as Vec3, radius: LEAD.r, from: [0, 0, LEAD.z0] as Vec3, to: [LEAD.r, 0, LEAD.z0 - LEAD.r] as Vec3 },
  holdShortZ: HOLD_Z,
  runway: { z: RWY.z, threshold8: RWY.x0, threshold26: RWY.x1, width: RWY.half * 2 },
} as const;

/* ----------------------------------------------------------------------------- helpers */

/** Points on a ground arc. Angles from +x toward +z (radians). */
function garc(cx: number, cz: number, r: number, a0: number, a1: number, y = 0, maxStep = 2.5): Vec3[] {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / maxStep));
  const out: Vec3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
  }
  return out;
}

/** Convex polygon → triangle fan (solid occluder). */
function fan(S: Solids, poly: Vec3[]) {
  for (let i = 1; i < poly.length - 1; i++) S.tri(poly[0], poly[i], poly[i + 1]);
}

/** Solid + outlined box. */
function block(L: Lines, S: Solids, min: Vec3, max: Vec3, alpha = 0.9) {
  S.box(min, max);
  L.box(min, max, alpha);
}

/** Rectangle in a vertical plane x = const (z0…z1, y0…y1). */
function rectX(L: Lines, x: number, z0: number, z1: number, y0: number, y1: number, alpha: number) {
  L.poly([[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], true, alpha);
}

/** Rectangle in a vertical plane z = const (x0…x1, y0…y1). */
function rectZ(L: Lines, z: number, x0: number, x1: number, y0: number, y1: number, alpha: number) {
  L.poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], true, alpha);
}

/** Elevated light fixture: a soft dot on a short stem. */
function lamp(L: Lines, P: Points, x: number, z: number, y = 0.35, size = 0.6, alpha = 0.8) {
  P.add([x, y, z], size, alpha);
  L.seg([x, 0, z], [x, y - 0.12, z], 0.3);
}

/** Free intervals of [a, b] after removing `cuts` (each [c0, c1]). */
function subtract(a: number, b: number, cuts: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [c0, c1] of cuts) {
    const next: [number, number][] = [];
    for (const [u, v] of out) {
      if (c1 <= u || c0 >= v) next.push([u, v]);
      else {
        if (c0 > u) next.push([u, c0]);
        if (c1 < v) next.push([c1, v]);
      }
    }
    out = next;
  }
  return out;
}

/* -------------------------------------------------------------------- painted figures */
// Ground lettering is the union outline of thick strokes in a 6 × 18 box (FAA runway-numeral
// proportions), so paint reads as clean outlined figures — like a CAD plot of the markings.

type Region = { loops: P2[][]; inside: (p: P2) => boolean };
const SW = 1.5; // stroke width in glyph units

function inPoly(poly: P2[], p: P2) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function stroke(raw: P2[], w = SW): Region {
  const path = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) > 1e-4);
  const h = w / 2;
  const n = path.length;
  const left: P2[] = [];
  const right: P2[] = [];
  const unit = (x: number, y: number): P2 => {
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  for (let i = 0; i < n; i++) {
    const b = path[i];
    const d0 = i > 0 ? unit(b[0] - path[i - 1][0], b[1] - path[i - 1][1]) : unit(path[1][0] - b[0], path[1][1] - b[1]);
    const d1 = i < n - 1 ? unit(path[i + 1][0] - b[0], path[i + 1][1] - b[1]) : d0;
    const m = unit(-d0[1] - d1[1], d0[0] + d1[0]);
    const k = h / Math.max(0.4, m[0] * -d1[1] + m[1] * d1[0]);
    left.push([b[0] + m[0] * k, b[1] + m[1] * k]);
    right.push([b[0] - m[0] * k, b[1] - m[1] * k]);
  }
  const poly = left.concat(right.reverse());
  return { loops: [poly], inside: (p) => inPoly(poly, p) };
}

function rrPoly(cx: number, cy: number, hw: number, hh: number, r: number): P2[] {
  const out: P2[] = [];
  const corners: [number, number, number][] = [
    [cx + hw - r, cy + hh - r, 0],
    [cx - hw + r, cy + hh - r, 90],
    [cx - hw + r, cy - hh + r, 180],
    [cx + hw - r, cy - hh + r, 270],
  ];
  for (const [ox, oy, a0] of corners)
    for (let k = 0; k <= 6; k++) {
      const a = (a0 + 15 * k) * D2R;
      out.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r]);
    }
  return out;
}

function rrSd(p: P2, cx: number, cy: number, hw: number, hh: number, r: number) {
  const qx = Math.abs(p[0] - cx) - (hw - r);
  const qy = Math.abs(p[1] - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Rounded-rectangle ring with outer box (x0,y0)–(x1,y1). */
function ring(x0: number, y0: number, x1: number, y1: number, r: number, w = SW): Region {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hw = (x1 - x0) / 2;
  const hh = (y1 - y0) / 2;
  const ri = Math.max(0.2, r - w);
  return {
    loops: [rrPoly(cx, cy, hw, hh, r), rrPoly(cx, cy, hw - w, hh - w, ri)],
    inside: (p) => rrSd(p, cx, cy, hw, hh, r) < 0 && rrSd(p, cx, cy, hw - w, hh - w, ri) > 0,
  };
}

/** Elliptic arc in glyph space; degrees, counter-clockwise positive. */
function earc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): P2[] {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 7));
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (a0 + ((a1 - a0) * i) / n) * D2R;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

const GLYPHS: Record<string, { w: number; parts: () => Region[] }> = {
  "0": { w: 6, parts: () => [ring(0, 0, 6, 18, 2.9)] },
  "1": { w: 6, parts: () => [stroke([[3.7, 0], [3.7, 18]]), stroke([[3.7, 17.1], [1.2, 14.8]], 1.35)] },
  "2": { w: 6, parts: () => [stroke([...earc(3, 14.25, 2.25, 3, 168, -38), [0.95, 1.3]]), stroke([[0, 0.75], [6, 0.75]])] },
  "3": {
    w: 6,
    parts: () => [stroke(earc(3, 13.9, 2.25, 3.35, 158, -90)), stroke(earc(3, 5, 2.25, 4.25, 90, -158)), stroke([[1.9, 9.95], [3.3, 9.95]])],
  },
  "4": { w: 6, parts: () => [stroke([[4.4, 0], [4.4, 18]]), stroke([[4.3, 17.3], [0.75, 5.4]]), stroke([[0, 5], [6, 5]])] },
  "5": { w: 6, parts: () => [stroke([[0.9, 17.25], [6, 17.25]]), stroke([[0.9, 17.9], [0.9, 9.3]]), stroke(earc(3, 5.6, 2.25, 4.85, 140, -150))] },
  "6": { w: 6, parts: () => [ring(0, 0, 6, 10.6, 2.9), stroke([[0.75, 5.3], ...earc(3, 14.25, 2.25, 3, 180, 22)])] },
  "7": { w: 6, parts: () => [stroke([[0, 17.25], [6, 17.25]]), stroke([[5.3, 17], [1.7, 0]])] },
  "8": { w: 6, parts: () => [ring(0, 0, 6, 9.9, 2.8), ring(0.35, 8.4, 5.65, 18, 2.5)] },
  "9": { w: 6, parts: () => [ring(0, 7.4, 6, 18, 2.9), stroke([[5.25, 12.7], ...earc(3, 3.75, 2.25, 3, 0, -158)])] },
  "-": { w: 4.4, parts: () => [stroke([[0.4, 9], [4, 9]])] },
  B: {
    w: 6,
    parts: () => [
      stroke([[0.75, 0], [0.75, 18]]),
      stroke([[0.75, 17.25], [2.9, 17.25], ...earc(2.9, 13.6, 2.35, 3.65, 90, -90), [0.75, 9.95]]),
      stroke([[0.75, 9.95], [3, 9.95], ...earc(3, 5.35, 2.25, 4.6, 90, -90), [0.75, 0.75]]),
    ],
  },
};

/** Draw the union outline of `regions` (glyph space) through `map` into world space. */
function drawUnion(L: Lines, regions: Region[], map: (p: P2) => Vec3, alpha: number, step: number) {
  regions.forEach((rg, i) => {
    for (const loop of rg.loops) {
      for (let k = 0; k < loop.length; k++) {
        const a = loop[k];
        const b = loop[(k + 1) % loop.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 1e-6) continue;
        const n = Math.max(1, Math.ceil(len / step));
        const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        let run = -1;
        for (let j = 0; j <= n; j++) {
          const vis = j < n && regions.every((o, oi) => oi === i || !o.inside(at((j + 0.5) / n)));
          if (vis && run < 0) run = j;
          else if (!vis && run >= 0) {
            L.seg(map(at(run / n)), map(at(j / n)), alpha);
            run = -1;
          }
        }
      }
    }
  });
}

/**
 * Paint `text` flat on the ground. `at` = (x, z) of the baseline centre, `up` = unit (x, z)
 * direction the reader faces (glyph tops point that way), `h` = glyph height in meters,
 * `stretch` widens the glyphs (surface signs are squatter than runway numerals).
 */
function paint(L: Lines, text: string, at: P2, up: P2, h: number, alpha: number, track = 2.4, stretch = 1) {
  const k = h / 18;
  const right: P2 = [-up[1], up[0]];
  const glyphs = [...text].map((c) => GLYPHS[c]).filter(Boolean);
  const total = glyphs.reduce((s, g) => s + g.w, 0) + track * (glyphs.length - 1);
  let pen = -total / 2;
  for (const g of glyphs) {
    const ox = pen;
    const map = (p: P2): Vec3 => {
      const gx = (ox + p[0]) * k * stretch;
      const gy = p[1] * k;
      return [at[0] + right[0] * gx + up[0] * gy, 0, at[1] + right[1] * gx + up[1] * gy];
    };
    drawUnion(L, g.parts(), map, alpha, 0.35);
    pen += g.w + track;
  }
}

/* ------------------------------------------------------------------------- taxiway B */

/** Taxiway B centerline frame at arc length s (s = 0 where the lead-on turn starts, s < 0 south of it). */
function twyFrame(s: number): { p: P2; t: P2; r: P2 } {
  if (s <= 0) return { p: [0, LEAD.z0 - s], t: [0, -1], r: [1, 0] };
  const a = Math.PI + Math.min(s / LEAD.r, Math.PI / 2);
  const c = Math.cos(a);
  const sn = Math.sin(a);
  return { p: [LEAD.r + LEAD.r * c, LEAD.z0 + LEAD.r * sn], t: [-sn, c], r: [-c, -sn] };
}

/** Ground point on taxiway B: arc length s along the centerline, `off` meters to its right. */
function twyAt(s: number, off: number, y = 0): Vec3 {
  const { p, r } = twyFrame(s);
  return [p[0] + r[0] * off, y, p[1] + r[1] * off];
}

/** Arc length of the hold-short line (z = HOLD_Z on the centerline). */
const S_HOLD = HOLD_Z >= LEAD.z0 ? LEAD.z0 - HOLD_Z : LEAD.r * Math.asin((LEAD.z0 - HOLD_Z) / LEAD.r);

function taxiwayB(L: Lines, P: Points, S: Solids, T: TextItem[]) {
  const cx = LEAD.r;
  const cz = LEAD.z0;
  const r = LEAD.r;
  const zRwyS = RWY.z + RWY.half; // −957.5
  /** Lead-on arc angle where a radius-rr arc (centre (cx, cz)) reaches z = zEnd. */
  const aTo = (rr: number, zEnd: number) => Math.PI + Math.asin((cz - zEnd) / rr);

  // centerline + lead-on curve
  L.seg([0, 0, TWY_START], [0, 0, cz], 0.95);
  L.poly(garc(cx, cz, r, Math.PI, 1.5 * Math.PI), false, 0.95);

  // edges, each a double line (taxiway edge marking): east = inside of the turn, west = outside
  for (const off of [0, 0.6]) {
    const al = off ? 0.42 : 0.95;
    const xe = TWY_HALF - off;
    L.seg([xe, 0, TWY_START], [xe, 0, cz], al);
    L.poly(garc(cx, cz, cx - xe, Math.PI, aTo(cx - xe, zRwyS)), false, al);

    const xw = -TWY_HALF + off;
    const rf = 15 + off;
    let z = TWY_START;
    for (const zc of CONN) {
      const zS = zc + TWY_HALF; // connector south edge
      const zN = zc - TWY_HALF; // connector north edge
      L.seg([xw, 0, z], [xw, 0, zS + 15], al);
      L.poly(garc(-26.5, zS + 15, rf, 0, -Math.PI / 2), false, al);
      L.seg([-26.5, 0, zS - off], [RAMP.x1, 0, zS - off], al);
      L.seg([RAMP.x1, 0, zN + off], [-26.5, 0, zN + off], al);
      L.poly(garc(-26.5, zN - 15, rf, Math.PI / 2, 0), false, al);
      z = zN - 15;
    }
    L.seg([xw, 0, z], [xw, 0, cz], al);
    L.poly(garc(cx, cz, cx - xw, Math.PI, aTo(cx - xw, zRwyS)), false, al);
  }

  // concrete joints on the straight (speed cue while taxiing)
  for (let z = TWY_START; z > cz + 2; z -= 7.5) L.seg([-TWY_HALF, 0, z], [TWY_HALF, 0, z], 0.09);
  for (const x of [-5.75, 5.75]) L.seg([x, 0, TWY_START], [x, 0, cz + 2], 0.06);

  // edge lights every 30 m — phased to sit 12 m / 18 m either side of the ramp stop (z −450) so
  // none glows in the middle of the look at the 125th — then tighter on the curves
  for (let z = TWY_START - 18; z >= cz - 0.1; z -= 30) {
    lamp(L, P, 13, z);
    const inMouth = CONN.some((zc) => z < zc + TWY_HALF + 18 && z > zc - TWY_HALF - 18);
    if (!inMouth) lamp(L, P, -13, z);
  }
  for (const [rr, spacing] of [[cx - 13, 12], [cx + 13, 15]] as const) {
    const a1 = aTo(rr, zRwyS + 2.5);
    const n = Math.max(1, Math.round(((a1 - Math.PI) * rr) / spacing));
    for (let i = 1; i <= n; i++) {
      const a = Math.PI + ((a1 - Math.PI) * i) / n;
      lamp(L, P, cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
    }
  }
  for (const zc of CONN) {
    for (const [ccz, a] of [[zc + TWY_HALF + 15, -Math.PI / 4], [zc - TWY_HALF - 15, Math.PI / 4]] as const) {
      lamp(L, P, -26.5 + Math.cos(a) * 13.5, ccz + Math.sin(a) * 13.5);
    }
  }

  // surface-painted location sign "B" just ahead of the start position
  L.groundRect(3.5, 27, 6.9, 21, 0, 0.85).groundRect(3.8, 26.7, 6.6, 21.3, 0, 0.35);
  paint(L, "B", [5.2, 26.2], [0, -1], 4.4, 0.9, 0, 1.6);

  // in-pavement centerline lights leading onto the runway
  for (let z = cz + 60; z > cz + 1; z -= 15) P.add([0, 0.06, z], 0.32, 0.55);
  const nArc = Math.round(((Math.PI / 2) * r) / 7.5);
  for (let i = 0; i <= nArc; i++) P.add(twyAt(((Math.PI / 2) * r * i) / nArc, 0, 0.06), 0.32, 0.6);

  // hold short (perpendicular to the centerline): 2 solid on the holding side, 2 dashed beyond
  const across = (s: number, a: number, dashed = false) => {
    const p0 = twyAt(s, -TWY_HALF);
    const p1 = twyAt(s, TWY_HALF);
    if (dashed) L.dashed(p0, p1, 0.9, 0.9, a);
    else L.seg(p0, p1, a);
  };
  across(S_HOLD - 1.1, 0.95);
  across(S_HOLD - 0.5, 0.95);
  across(S_HOLD + 0.5, 0.95, true);
  across(S_HOLD + 1.1, 0.95, true);
  // enhanced centerline: dashes either side of the centerline for the last 45 m
  for (const off of [-0.55, 0.55]) {
    for (let k = 0, s = S_HOLD - 47; s < S_HOLD - 2.2; k++, s += 0.9) if (k % 4 < 3) L.seg(twyAt(s, off), twyAt(s + 0.9, off), 0.6);
  }
  // in-pavement guard lights along the hold line + elevated wig-wags and mandatory signs
  for (let o = -9.75; o <= 9.8; o += 3.25) P.add(twyAt(S_HOLD - 2, o, 0.06), 0.3, 0.6);
  const { t: th, r: hw } = twyFrame(S_HOLD);
  for (const sx of [-1, 1]) {
    const c = twyAt(S_HOLD, sx * 15.5);
    L.seg([c[0], 0, c[2]], [c[0], 0.62, c[2]], 0.5);
    const e = (k: number, y: number): Vec3 => [c[0] + hw[0] * k, y, c[2] + hw[1] * k];
    L.poly([e(-0.55, 0.62), e(0.55, 0.62), e(0.55, 1.08), e(-0.55, 1.08)], true, 0.6);
    for (const k of [-0.27, 0.27]) P.add([c[0] + hw[0] * k - th[0] * 0.06, 0.85, c[2] + hw[1] * k - th[1] * 0.06], 0.34, 0.95);
    const sp = twyAt(S_HOLD, sx * 18);
    sign(L, S, T, "8-26", sp[0], sp[2], Math.atan2(-th[0], -th[1]));
  }
  // surface-painted holding position signs "8-26", either side of the centerline (kept below the
  // hold line's brightness: at a grazing angle their outlines would otherwise smear into a jumble)
  const sc = S_HOLD - 4.6;
  const { t: tc, r: rc } = twyFrame(sc);
  for (const sx of [-1, 1]) {
    const c = twyAt(sc, sx * 5.6);
    const corner = (u: number, v: number): Vec3 => [c[0] + rc[0] * u + tc[0] * v, 0, c[2] + rc[1] * u + tc[1] * v];
    L.poly([corner(-4, -2.7), corner(4, -2.7), corner(4, 2.7), corner(-4, 2.7)], true, 0.8);
    L.poly([corner(-3.65, -2.35), corner(3.65, -2.35), corner(3.65, 2.35), corner(-3.65, 2.35)], true, 0.2);
    paint(L, "8-26", [c[0] - tc[0] * 1.95, c[2] - tc[1] * 1.95], tc, 3.9, 0.6, 2);
  }
}

/* ---------------------------------------------------------------------------- runway */

function runway(L: Lines, P: Points, S: Solids, T: TextItem[]) {
  const { z: zc, x0, x1, half } = RWY;
  const zS = zc + half;
  const zN = zc - half;
  // taxiway B mouth on the south edge (where its curved edges meet the runway edge)
  const mouthW = LEAD.r - Math.sqrt((LEAD.r + TWY_HALF) ** 2 - (zS - LEAD.z0) ** 2);
  const mouthE = LEAD.r - Math.sqrt((LEAD.r - TWY_HALF) ** 2 - (zS - LEAD.z0) ** 2);

  // pavement edges + side stripes
  for (const [z, a] of [[zS, 1], [zS - 0.9, 0.5]] as const) {
    L.seg([x0, 0, z], [mouthW, 0, z], a).seg([mouthE, 0, z], [x1, 0, z], a);
  }
  for (const [z, a] of [[zN, 1], [zN + 0.9, 0.5]] as const) L.seg([x0, 0, z], [x1, 0, z], a);
  for (const x of [x0, x1]) L.seg([x, 0, zS], [x, 0, zN], 1);

  // blast pads with chevrons pointing at the runway
  for (const [thr, d] of [[x0, -1], [x1, 1]] as const) {
    const xe = thr + d * 60;
    L.seg([thr, 0, zS], [xe, 0, zS], 0.45).seg([thr, 0, zN], [xe, 0, zN], 0.45).seg([xe, 0, zS], [xe, 0, zN], 0.45);
    L.seg([thr + d * 1.2, 0, zS], [thr + d * 1.2, 0, zN], 0.35);
    for (let k = 0; k < 4; k++) {
      for (const w of [0, 1.1]) {
        const t0 = 8 + 15 * k + w;
        const len = Math.min(half - 2, 60 - t0 - 1);
        for (const sg of [-1, 1]) L.seg([thr + d * t0, 0, zc], [thr + d * (t0 + len), 0, zc + sg * len], 0.38);
      }
    }
  }

  // threshold markings, designators, aiming point, touchdown zone — per runway end
  const ends: [number, 1 | -1, string][] = [[x0, 1, "8"], [x1, -1, "26"]];
  for (const [thr, d, desig] of ends) {
    const X = (t: number) => thr + d * t;
    const bar = (t0: number, t1: number, o0: number, o1: number, a: number) => {
      for (const sg of [-1, 1]) L.groundRect(X(t0), zc + sg * o0, X(t1), zc + sg * o1, 0, a);
    };
    // Piano keys, 8 stripes each side. From the hold short they're seen nearly edge-on, where 32 long
    // edges stack into a few pixels; kept faint, they read as a quiet grey band and the crisp short ends
    // carry the stripe rhythm.
    for (let i = 0; i < 8; i++) {
      for (const sg of [-1, 1]) {
        const za = zc + sg * (2 + i * 2.5);
        const zb = zc + sg * (3.5 + i * 2.5);
        L.seg([X(6), 0, za], [X(51), 0, za], 0.13).seg([X(6), 0, zb], [X(51), 0, zb], 0.13);
        L.seg([X(6), 0, za], [X(6), 0, zb], 0.75).seg([X(51), 0, za], [X(51), 0, zb], 0.75);
      }
    }
    // designation 12 m past the threshold bars (FAA); behind the lineup point, so it stays quiet
    paint(L, desig, [X(63), zc], [d, 0], 18, 0.6, 3);
    bar(305, 350, 10, 18.5, 0.9); // aiming point
    for (const [t, n] of [[152, 3], [457, 2], [610, 2], [762, 1], [914, 1]] as const) {
      for (let j = 0; j < n; j++) bar(t, t + 22.5, 10 + j * 3.3, 11.8 + j * 3.3, 0.75);
    }
    // threshold / end lights + REIL strobes either side of the threshold
    for (let o = -21; o <= 21.01; o += 3) P.add([X(-1.2), 0.3, zc + o], 0.62, 1);
    for (const sg of [-1, 1]) {
      const z = zc + sg * (half + 12);
      L.seg([X(-2), 0, z], [X(-2), 0.9, z], 0.5);
      L.box([X(-2) - 0.3, 0.9, z - 0.25], [X(-2) + 0.3, 1.35, z + 0.25], 0.75);
      P.add([X(-2) - d * 0.32, 1.12, z], 0.55, 1);
    }
    // PAPI on the left of each runway
    const zp = (k: number) => zc - d * (half + 15 + 9 * k);
    for (let k = 0; k < 4; k++) {
      const x = X(330);
      const z = zp(k);
      for (const s of [-0.5, 0.5]) L.seg([x, 0, z + s], [x, 0.3, z + s], 0.4);
      L.box([x - 0.6, 0.3, z - 0.8], [x + 0.6, 1.05, z + 0.8], 0.75);
      for (const s of [-0.4, 0.4]) P.add([x - d * 0.66, 0.68, z + s], 0.34, 0.95);
    }
  }

  // centerline: 36 m stripes, ≈24 m gaps (spread evenly so both ends match), 0.9 m wide, starting 12 m
  // past each designator
  const cl0 = x0 + 93;
  const cl1 = x1 - 93;
  const nStripe = Math.floor((cl1 - cl0 + 24) / 60);
  const clGap = (cl1 - cl0 - nStripe * 36) / (nStripe - 1);
  for (let k = 0; k < nStripe; k++) {
    const a = cl0 + k * (36 + clGap);
    L.groundRect(a, zc - 0.45, a + 36, zc + 0.45, 0, 0.92);
  }

  // edge lights every 60 m (none across the taxiway B mouth), centerline + TDZ lights
  for (let x = x0; x <= x1 + 0.1; x += 60) {
    lamp(L, P, x, zN - 1.5, 0.4, 0.7, 0.9);
    if (x < mouthW - 4 || x > mouthE + 4) lamp(L, P, x, zS + 1.5, 0.4, 0.7, 0.9);
  }
  for (let x = x0 + 15; x < x1; x += 15) P.add([x, 0.05, zc - 0.6], 0.28, 0.5);
  for (let t = 30; t <= 900; t += 30) {
    for (const sg of [-1, 1]) for (const o of [11, 11.75, 12.5]) P.add([x0 + t, 0.05, zc + sg * o], 0.26, 0.42);
  }

  // distance-remaining signs (left of runway 8, every 1000 ft)
  for (let k = 9; k >= 1; k--) sign(L, S, T, String(k), x1 - k * 304.8, zN - 14, -Math.PI / 2, 1.2, 1.55);

  // windsocks (wind out of the east — runway 8 in use) and the 8 glideslope mast
  windsock(L, [175, RWY.z - 82]);
  windsock(L, [2790, RWY.z + 85]);
  const gx = 335;
  const gz = RWY.z - 140;
  L.seg([gx, 0, gz], [gx, 16, gz], 0.85);
  for (const y of [4.5, 8.8, 13.1]) L.box([gx - 0.5, y - 0.45, gz - 1.1], [gx - 0.1, y + 0.45, gz + 1.1], 0.7);
  L.box([gx + 2, 0, gz - 1.5], [gx + 5, 2.6, gz + 1.5], 0.6);
  P.add([gx, 16.3, gz], 0.5, 0.9);
}

function windsock(L: Lines, at: P2) {
  const [x, z] = at;
  const h = 6.5;
  L.seg([x, 0, z], [x, h + 0.4, z], 0.85);
  L.groundRect(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0, 0.35);
  // sock streams west (−x), drooping slightly
  const len = 3.8;
  const droop = 0.55;
  const ringAt = (t: number) => {
    const r = 0.45 * (1 - 0.45 * t);
    const c: Vec3 = [x - 0.15 - len * t, h - droop * t * t, z];
    return { c, r };
  };
  const rings = [0, 0.2, 0.4, 0.6, 0.8, 1].map(ringAt);
  rings.forEach(({ c, r }, i) => L.circle(c, r, [0, 1, 0], [0, 0, 1], 14, i === 0 ? 0.9 : 0.6));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    L.poly(rings.map(({ c, r }) => [c[0], c[1] + Math.cos(a) * r, c[2] + Math.sin(a) * r] as Vec3), false, 0.32);
  }
}

/** Geist semibold advance widths (em) of the glyphs used on airfield signs. */
const SIGN_ADV: Record<string, number> = {
  " ": 0.236, "-": 0.422, B: 0.695, "↑": 0.709, "→": 0.797,
  "0": 0.688, "1": 0.427, "2": 0.642, "3": 0.639, "4": 0.665, "5": 0.656, "6": 0.648, "7": 0.592, "8": 0.646, "9": 0.651,
};

/** Half width / half height (m) of a "sign" face as world.ts builds it: text + 0.55 em padding a side, 1.45 em tall. */
function signHalf(text: string, height: number): [number, number] {
  const em = [...text].reduce((s, c) => s + (SIGN_ADV[c] ?? 0.65), 0);
  const h = height * 1.45;
  return [(h * Math.ceil(112 * em + 123.2)) / Math.ceil(112 * 1.45) / 2, h / 2];
}

/**
 * Airfield sign: framed Geist label on two legs, with a black occluder just behind the face. Text draws
 * before lines and writes no depth, so without the occluder the ground lines and the horizon behind a sign
 * would be painted straight across it; the occluder depth-rejects them (inset to the face's border stroke).
 */
function sign(L: Lines, S: Solids, T: TextItem[], text: string, x: number, z: number, rotationY = 0, height = 0.9, y = 1.1) {
  T.push({ text, position: [x, y, z], rotationY, height, style: "sign" });
  const lx = Math.cos(rotationY); // along the face, left → right as read
  const lz = -Math.sin(rotationY);
  const nx = Math.sin(rotationY); // face normal, toward the reader
  const nz = Math.cos(rotationY);
  const [hw, hh] = signHalf(text, height);
  const inset = 0.045 * height;
  const bx = x - nx * 0.04;
  const bz = z - nz * 0.04;
  const at = (u: number, v: number): Vec3 => [bx + lx * u, y + v, bz + lz * u];
  const w = hw - inset;
  const h = hh - inset;
  S.quad(at(-w, -h), at(w, -h), at(w, h), at(-w, h));
  const leg = Math.max(0.32, hw * 0.55);
  for (const s of [-leg, leg]) L.seg([x + lx * s, 0, z + lz * s], [x + lx * s, y - hh, z + lz * s], 0.5);
}

/* ----------------------------------------------------------------- 125th FW ramp */

function ramp(L: Lines, P: Points, S: Solids) {
  const { x0, x1, z0, z1 } = RAMP;
  // apron outline (east edge opens onto the two connectors)
  L.seg([x0, 0, z1], [x1, 0, z1], 0.5).seg([x0, 0, z0], [x1, 0, z0], 0.5).seg([x0, 0, z1], [x0, 0, z0], 0.5);
  for (const [a, b] of subtract(z0, z1, CONN.map((zc) => [zc - TWY_HALF, zc + TWY_HALF] as [number, number]))) {
    L.seg([x1, 0, a], [x1, 0, b], 0.5);
  }

  // expansion-joint grid (7.5 m slabs), clipped around the buildings
  const blocks = [H1, H2].map((h) => ({ x0: h.xb, x1: h.xf, z0: h.zn, z1: h.zs })).concat([{ x0: OPS.x0, x1: OPS.x1, z0: OPS.z0, z1: OPS.z1 }]);
  const jointAlpha = (i: number) => (i % 4 === 0 ? 0.14 : 0.07);
  for (let i = 1, x = x1 - 7.5; x > x0 + 0.1; i++, x -= 7.5) {
    const cuts = blocks.filter((b) => x > b.x0 && x < b.x1).map((b) => [b.z0, b.z1] as [number, number]);
    for (const [a, b] of subtract(z0, z1, cuts)) L.seg([x, 0, a], [x, 0, b], jointAlpha(i));
  }
  for (let i = 1, z = z1 - 7.5; z > z0 + 0.1; i++, z -= 7.5) {
    const cuts = blocks.filter((b) => z > b.z0 && z < b.z1).map((b) => [b.x0, b.x1] as [number, number]);
    for (const [a, b] of subtract(x0, x1, cuts)) L.seg([a, 0, z], [b, 0, z], jointAlpha(i));
  }

  // taxilane + connector centerlines: lead-off from B (south), lead-on back to B (north)
  const C = 0.85;
  L.poly(garc(-30, -255, 30, 0, -Math.PI / 2), false, C);
  L.poly(garc(-30, -310, 25, Math.PI / 2, Math.PI), false, C);
  L.seg([LANE_X, 0, -310], [LANE_X, 0, -650], C);
  L.poly(garc(-30, -650, 25, Math.PI, 1.5 * Math.PI), false, C);
  L.poly(garc(-30, -705, 30, Math.PI / 2, 0), false, C);

  // F-15 spots: lead-in line, T stop bar, wingtip clearance box, spot number
  SPOT_Z.forEach((zs, i) => {
    L.seg([LANE_X, 0, zs], [-104, 0, zs], 0.88);
    L.seg([-104, 0, zs - 2.6], [-104, 0, zs + 2.6], 0.95).seg([-104.6, 0, zs - 2.6], [-104.6, 0, zs + 2.6], 0.95);
    L.seg([-104.6, 0, zs], [-128, 0, zs], 0.4);
    for (const [ax, az, bx, bz] of [
      [-131, zs - 10.5, -91, zs - 10.5],
      [-131, zs + 10.5, -91, zs + 10.5],
      [-131, zs - 10.5, -131, zs + 10.5],
    ]) {
      L.dashed([ax, 0, az], [bx, 0, bz], 1.8, 1.4, 0.24);
    }
    paint(L, String(i + 1), [-82, zs], [-1, 0], 5.2, 0.75);
    // grounding points
    for (const gz of [zs - 4.2, zs + 4.2]) L.circle([-112.5, 0, gz], 0.35, [1, 0, 0], [0, 0, 1], 10, 0.35);
    // blast deflector behind the jet (leans back, deflects exhaust up)
    const za = zs - 11;
    const zb = zs + 11;
    const xa = -140;
    const xt = -142.6;
    const hb = 3.4;
    L.seg([xa, 0, za], [xa, 0, zb], 0.5).seg([xt, hb, za], [xt, hb, zb], 0.75);
    L.seg([xa, 0, za], [xt, hb, za], 0.75).seg([xa, 0, zb], [xt, hb, zb], 0.75);
    for (let z = za + 1.1; z < zb - 0.5; z += 1.1) L.seg([xa, 0, z], [xt, hb, z], 0.14);
    for (let z = za + 1.8; z < zb; z += 3.66) L.seg([xt, hb, z], [-146, 0, z], 0.2);
    S.quad([xa, 0, za], [xa, 0, zb], [xt, hb, zb], [xt, hb, za]);
    flightLine(L, S, zs);
  });

  // flood-light poles (18 m) — front row at the apron edge, back row in front of the hangars
  for (const z of [-320, -615]) lightPole(L, P, -38, z); // kept clear of the ramp look (z −450)
  for (const z of [-300, -420, -540, -660]) lightPole(L, P, -186, z);
}

/** Crew-chief kit at a spot: AGE power cart off the left wingtip, fire bottle off the nose. */
function flightLine(L: Lines, S: Solids, zs: number) {
  const x0 = -121;
  const x1 = -118.2;
  const z0 = zs + 9;
  const z1 = zs + 10.2;
  block(L, S, [x0, 0.32, z0], [x1, 1.4, z1], 0.75);
  L.seg([x0, 1.05, z0 - 0.01], [x1, 1.05, z0 - 0.01], 0.3).seg([x0 + 0.9, 0.32, z0 - 0.01], [x0 + 0.9, 1.4, z0 - 0.01], 0.3);
  for (const x of [x0 + 0.45, x1 - 0.45]) for (const z of [z0 - 0.02, z1 + 0.02]) L.circle([x, 0.26, z], 0.26, [1, 0, 0], [0, 1, 0], 10, 0.5);
  L.seg([x1, 0.55, (z0 + z1) / 2], [x1 + 1.5, 0.08, (z0 + z1) / 2], 0.5); // tow bar
  // 150 lb Halon bottle on its cart
  frustum(L, S, -93, zs - 7.5, 0.3, 0.3, 0.2, 1.25, 0.55, 0.65, 10);
  L.seg([-93.3, 1.25, zs - 7.5], [-93.6, 1.75, zs - 7.5], 0.55).seg([-93.6, 1.75, zs - 7.8], [-93.6, 1.75, zs - 7.2], 0.55);
  L.circle([-93, 0.2, zs - 7.85], 0.2, [1, 0, 0], [0, 1, 0], 10, 0.45).circle([-93, 0.2, zs - 7.15], 0.2, [1, 0, 0], [0, 1, 0], 10, 0.45);
}

function lightPole(L: Lines, P: Points, x: number, z: number, h = 18) {
  L.seg([x, 0, z], [x, h, z], 0.85);
  L.groundRect(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 0, 0.35);
  L.seg([x, h - 0.2, z - 1.7], [x, h - 0.2, z + 1.7], 0.85);
  for (const s of [-1.3, -0.45, 0.45, 1.3]) {
    L.box([x - 0.35, h - 0.72, z + s - 0.26], [x + 0.35, h - 0.3, z + s + 0.26], 0.7);
    P.add([x + 0.1, h - 0.82, z + s], 0.5, 0.95);
  }
}

/* ------------------------------------------------------------- maintenance hangars */

const HG = { eave: 14, crown: 24, door: 12.5, header: 14.4, pier: 6 };

/**
 * Arch-roof maintenance hangar, doors on the +x facade. `open` = half-width of a doorway
 * left open at the centre (0 = closed) — the interior shows through it.
 */
function hangar(L: Lines, S: Solids, P: Points, o: { xf: number; xb: number; zs: number; zn: number }, open = 0) {
  const zc = (o.zs + o.zn) / 2;
  const half = (o.zs - o.zn) / 2;
  const sag = HG.crown - HG.eave;
  const R = (half * half + sag * sag) / (2 * sag);
  const y0 = HG.crown - R;
  const yA = (s: number, r = R) => y0 + Math.sqrt(Math.max(0, r * r - s * s));
  const N = 44;
  const ss = Array.from({ length: N + 1 }, (_, i) => -half + (2 * half * i) / N);
  const F = (s: number, y: number): Vec3 => [o.xf + 0.05, y, zc + s];
  const Bk = (s: number, y: number): Vec3 => [o.xb - 0.05, y, zc + s];

  /* solids */
  const archF = ss.map((s) => [o.xf, yA(s), zc + s] as Vec3);
  const archB = ss.map((s) => [o.xb, yA(s), zc + s] as Vec3);
  const topF = archF.slice().reverse();
  if (open) {
    const q = (a: number, b: number, y1: number) => S.quad([o.xf, 0, zc + a], [o.xf, 0, zc + b], [o.xf, y1, zc + b], [o.xf, y1, zc + a]);
    q(-half, -open, HG.door);
    q(open, half, HG.door);
    fan(S, [[o.xf, HG.door, zc - half], [o.xf, HG.door, zc + half], ...topF]);
  } else {
    fan(S, [[o.xf, 0, zc - half], [o.xf, 0, zc + half], ...topF]);
  }
  fan(S, [[o.xb, 0, zc - half], [o.xb, 0, zc + half], ...archB.slice().reverse()]);
  for (const sg of [-1, 1]) {
    const z = zc + sg * half;
    S.quad([o.xb, 0, z], [o.xf, 0, z], [o.xf, HG.eave, z], [o.xb, HG.eave, z]);
  }
  for (let i = 0; i < N; i++) S.quad(archF[i], archF[i + 1], archB[i + 1], archB[i]);

  /* facade */
  L.seg(F(-half, 0), F(half, 0), 0.9);
  L.seg(F(-half, 0), F(-half, HG.eave), 1).seg(F(half, 0), F(half, HG.eave), 1);
  L.poly(ss.map((s) => F(s, yA(s))), false, 1);
  L.poly(ss.map((s) => F(s, yA(s, R - 0.9))), false, 0.45); // fascia
  // translucent daylight band following the arch
  const band = Array.from({ length: 41 }, (_, i) => -50 + 2.5 * i);
  L.poly(band.map((s) => F(s, yA(s, R - 1.5))), false, 0.42).poly(band.map((s) => F(s, yA(s, R - 2.6))), false, 0.42);
  band.forEach((s, i) => L.seg(F(s, yA(s, R - 1.5)), F(s, yA(s, R - 2.6)), i === 0 || i === 40 ? 0.42 : 0.18));
  L.seg(F(-half, HG.door), F(half, HG.door), 0.95);
  L.seg(F(-half, HG.header), F(half, HG.header), 0.7);
  for (let s = -half + 2.5; s < half; s += 5) L.seg(F(s, HG.door), F(s, HG.header), 0.2);
  const DS = half - HG.pier;
  L.seg(F(-DS, 0), F(-DS, HG.door), 0.9).seg(F(DS, 0), F(DS, HG.door), 0.9);
  for (const sg of [-1, 1]) L.seg(F(sg * (DS + 3), 0), F(sg * (DS + 3), HG.door), 0.22);

  // sliding door leaves
  const nL = 8;
  const lw = (2 * DS) / nL;
  const leaf = (a: number, b: number, at: (s: number, y: number) => Vec3, framed: boolean) => {
    const a1 = a + 0.14;
    const b1 = b - 0.14;
    const top = HG.door - 0.12;
    L.seg(at(a1, 0.05), at(a1, top), 0.75).seg(at(b1, 0.05), at(b1, top), 0.75);
    if (framed) L.seg(at(a1, top), at(b1, top), 0.75).seg(at(a1, 0.05), at(b1, 0.05), 0.5);
    L.seg(at(a1, 0.55), at(b1, 0.55), 0.35);
    L.seg(at(a1, 4.2), at(b1, 4.2), 0.26).seg(at(a1, 8), at(b1, 8), 0.26);
    L.seg(at(a1, 9.1), at(b1, 9.1), 0.55).seg(at(a1, 11.5), at(b1, 11.5), 0.55);
    for (let j = 1; j < 8; j++) {
      const s = a1 + ((b1 - a1) * j) / 8;
      L.seg(at(s, 9.1), at(s, 11.5), 0.32);
      L.seg(at(s, 0.55), at(s, 9.1), 0.09);
    }
  };
  for (let k = 0; k < nL; k++) {
    const a = -DS + k * lw;
    const b = a + lw;
    const m = (a + b) / 2;
    if (open && Math.abs(m) < open) {
      // rolled outward on the front track: stacked in front of its neighbour, overshooting it a little so
      // both leaves' edges show (the doubled verticals of a real stacked door)
      const sh = Math.sign(m) * (lw + 0.35);
      const xt = o.xf + 0.7;
      S.quad([xt, 0, zc + a + sh], [xt, 0, zc + b + sh], [xt, HG.door - 0.1, zc + b + sh], [xt, HG.door - 0.1, zc + a + sh]);
      leaf(a, b, (s, y) => [xt + 0.05, y, zc + s + sh], true);
      continue;
    }
    leaf(a, b, F, false);
    if (k === 1 || k === nL - 2) L.poly([F(m - 0.6, 0.05), F(m - 0.6, 2.4), F(m + 0.6, 2.4), F(m + 0.6, 0.05)], false, 0.6);
  }

  /* side walls */
  for (const sg of [-1, 1]) {
    const z = zc + sg * (half + 0.05);
    const W = (x: number, y: number): Vec3 => [x, y, z];
    L.seg(W(o.xb, 0), W(o.xf, 0), 0.7);
    L.seg(W(o.xb, HG.eave), W(o.xf, HG.eave), 0.95);
    L.seg(W(o.xb, 0), W(o.xb, HG.eave), 0.8);
    L.seg(W(o.xb, 2.4), W(o.xf, 2.4), 0.16);
    for (let k = 1; k < 10; k++) L.seg(W(o.xf - 7 * k, 0), W(o.xf - 7 * k, HG.eave), 0.26);
    for (let k = 0; k < 10; k++) {
      const xa = o.xf - 7 * k - 0.8;
      const xb = o.xf - 7 * (k + 1) + 0.8;
      rectZ(L, z, xb, xa, 10.2, 12.2, 0.4);
      L.seg(W((xa + xb) / 2, 10.2), W((xa + xb) / 2, 12.2), 0.25);
    }
    L.poly([W(o.xf - 9.6, 0), W(o.xf - 9.6, 2.3), W(o.xf - 8.5, 2.3), W(o.xf - 8.5, 0)], false, 0.6);
    const rx0 = o.xf - 47.5;
    const rx1 = rx0 - 5;
    L.poly([W(rx0, 0), W(rx0, 5.2), W(rx1, 5.2), W(rx1, 0)], false, 0.6);
    for (let y = 0.65; y < 5.2; y += 0.65) L.seg(W(rx0, y), W(rx1, y), 0.2);
  }

  /* roof: standing seams, transverse ribs, crown skylight */
  const phiMax = Math.asin(half / R);
  for (let j = -5; j <= 5; j++) {
    const phi = (phiMax * j) / 6;
    const s = R * Math.sin(phi);
    const y = y0 + R * Math.cos(phi) + 0.05;
    L.seg([o.xf, y, zc + s], [o.xb, y, zc + s], j === 0 ? 0.3 : 0.15);
  }
  for (let k = 1; k < 10; k++) {
    const x = o.xf - 7 * k;
    L.poly(ss.map((s) => [x, yA(s) + 0.05, zc + s] as Vec3), false, 0.22);
  }
  for (const s of [-2.6, 2.6]) L.seg([o.xf - 3.5, yA(s) + 0.3, zc + s], [o.xb + 3.5, yA(s) + 0.3, zc + s], 0.42);

  /* back wall */
  L.poly(ss.map((s) => Bk(s, yA(s))), false, 0.75);
  L.seg(Bk(-half, 0), Bk(half, 0), 0.55);

  /* ground in front: door tracks + hatched door-clear zone */
  const G = (dx: number, s: number): Vec3 => [o.xf + dx, 0, zc + s];
  L.seg(G(0.7, -half), G(0.7, half), 0.3).seg(G(1.3, -half), G(1.3, half), 0.3);
  L.seg(G(3, -DS), G(3, DS), 0.3).seg(G(8, -DS), G(8, DS), 0.3);
  L.seg(G(3, -DS), G(8, -DS), 0.3).seg(G(3, DS), G(8, DS), 0.3);
  for (let s = -DS; s <= DS - 5; s += 3.5) L.seg(G(3, s), G(8, s + 5), 0.14);

  /* interior, seen through an open doorway */
  if (open) {
    const xi = o.xb + 0.06;
    const I = (s: number, y: number): Vec3 => [xi, y, zc + s];
    for (let s = -half + 6.5; s < half - 1; s += 6.5) L.seg(I(s, 0), I(s, yA(s) - 0.3), 0.22);
    L.seg(I(-half, 4.6), I(half, 4.6), 0.42).seg(I(-half, 5.1), I(half, 5.1), 0.3);
    for (let s = -half + 8; s < half - 6; s += 6.5) rectX(L, xi, zc + s, zc + s + 4.2, 1.3, 3.4, 0.36);
    for (const y of [8, 11]) L.seg(I(-half, y), I(half, y), 0.14);
    for (let k = 1; k < 10; k++) {
      const x = o.xf - 7 * k;
      L.poly(ss.map((s) => [x, yA(s) - 0.4, zc + s] as Vec3), false, 0.3);
      const lo = ss.map((s) => [x, yA(s, R - 2.2), zc + s] as Vec3);
      L.poly(lo, false, 0.22);
      for (let i = 0; i < N; i += 2) L.seg(lo[i], [x, yA(ss[i + 1]) - 0.4, zc + ss[i + 1]], 0.14).seg([x, yA(ss[i + 1]) - 0.4, zc + ss[i + 1]], lo[i + 2], 0.14);
    }
    for (const dx of [12, 26, 40, 54]) for (const s of [-27, -9, 9, 27]) P.add([o.xf - dx, 11.2, zc + s], 0.75, 0.85);
    L.seg([o.xf - 2, 0, zc], [o.xb + 9, 0, zc], 0.32).seg([o.xb + 9, 0, zc - 2.5], [o.xb + 9, 0, zc + 2.5], 0.4);
  }
}

/* ------------------------------------------------------------ ops building + ramp tower */

function opsBuilding(L: Lines, S: Solids, P: Points) {
  const { x0, x1, z0, z1, h } = OPS;
  block(L, S, [x0, 0, z0], [x1, h, z1], 0.9);
  L.poly([[x0, h - 0.8, z0], [x1, h - 0.8, z0], [x1, h - 0.8, z1], [x0, h - 0.8, z1]], true, 0.25);
  // window bands, two storeys, on the east + north + south faces
  for (const [ya, yb] of [[1.3, 2.9], [5, 6.6]]) {
    rectX(L, x1 + 0.05, z0 + 2, z1 - 2, ya, yb, 0.55);
    for (let z = z0 + 4.4; z < z1 - 2; z += 2.4) L.seg([x1 + 0.05, ya, z], [x1 + 0.05, yb, z], 0.28);
    for (const z of [z0 - 0.05, z1 + 0.05]) {
      rectZ(L, z, x0 + 2, x1 - 2, ya, yb, 0.5);
      for (let x = x0 + 4.4; x < x1 - 2; x += 2.4) L.seg([x, ya, z], [x, yb, z], 0.26);
    }
  }
  // entrance canopy (east face)
  L.box([x1, 3.3, -672], [x1 + 3.2, 3.7, -664], 0.7);
  for (const z of [-671.6, -664.4]) L.seg([x1 + 3, 0, z], [x1 + 3, 3.3, z], 0.5);
  // rooftop units
  block(L, S, [-290, h, -662], [-282, h + 1.8, -656], 0.55);
  block(L, S, [-276, h, -662], [-268, h + 1.8, -656], 0.55);

  // flagpole out front; the flag streams west in the same east wind as the windsocks
  const fx = -221;
  const fz = -642;
  L.seg([fx, 0, fz], [fx, 15.2, fz], 0.85).circle([fx, 15.3, fz], 0.12, [1, 0, 0], [0, 1, 0], 8, 0.8);
  L.groundRect(fx - 0.8, fz - 0.8, fx + 0.8, fz + 0.8, 0, 0.35);
  const flagPt = (u: number, v: number): Vec3 => [fx - 0.1 - u * 3.4, 15 - v * 1.8 - u * 0.12, fz + 0.16 * Math.sin(u * 5.2)];
  const us = Array.from({ length: 13 }, (_, i) => i / 12);
  const fly = us.filter((u) => u >= 5 / 12 - 1e-6); // stripes beside the canton start at its edge
  for (let k = 0; k <= 13; k++) {
    const edge = k === 0 || k === 13;
    L.poly((edge || k > 7 ? us : fly).map((u) => flagPt(u, k / 13)), false, edge ? 0.85 : k % 2 ? 0.28 : 0.18);
  }
  L.seg(flagPt(1, 0), flagPt(1, 1), 0.85);
  L.poly(us.filter((u) => u <= 5 / 12 + 1e-6).map((u) => flagPt(u, 7 / 13)), false, 0.6).seg(flagPt(5 / 12, 0), flagPt(5 / 12, 7 / 13), 0.6);
  for (let i = 0; i < 12; i++) S.quad(flagPt(us[i], 0), flagPt(us[i + 1], 0), flagPt(us[i + 1], 1), flagPt(us[i], 1));

  // ramp tower on the north-east corner
  const tx = -242;
  const tz = -681;
  block(L, S, [tx - 2.6, h, tz - 2.6], [tx + 2.6, 18.6, tz + 2.6], 0.85);
  for (let y = h + 2.4; y < 18.6; y += 2.4) L.poly([[tx - 2.6, y, tz - 2.6], [tx + 2.6, y, tz - 2.6], [tx + 2.6, y, tz + 2.6], [tx - 2.6, y, tz + 2.6]], true, 0.14);
  const cab = (r0: number, r1: number, ya: number, yb: number, a: number) => {
    const sq = (r: number, y: number): Vec3[] => [[tx - r, y, tz - r], [tx + r, y, tz - r], [tx + r, y, tz + r], [tx - r, y, tz + r]];
    const b = sq(r0, ya);
    const t = sq(r1, yb);
    L.poly(b, true, a).poly(t, true, a);
    for (let i = 0; i < 4; i++) {
      L.seg(b[i], t[i], a);
      S.quad(b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]);
      // mid mullions
      const mb: Vec3 = [(b[i][0] + b[(i + 1) % 4][0]) / 2, ya, (b[i][2] + b[(i + 1) % 4][2]) / 2];
      const mt: Vec3 = [(t[i][0] + t[(i + 1) % 4][0]) / 2, yb, (t[i][2] + t[(i + 1) % 4][2]) / 2];
      L.seg(mb, mt, a * 0.6);
    }
    fan(S, t);
    fan(S, b);
  };
  cab(3.4, 3.4, 18.6, 19.2, 0.8); // sill
  cab(3.4, 4, 19.2, 22.4, 0.85); // glass, leaning out
  cab(4.4, 4.4, 22.4, 23, 0.85); // roof slab
  L.seg([tx, 23, tz], [tx, 28.5, tz], 0.75).seg([tx + 1.8, 23, tz + 1.8], [tx + 1.8, 26, tz + 1.8], 0.5);
  P.add([tx, 28.7, tz], 0.6, 1);
}

/* --------------------------------------------------------------------- KJAX tower */

/** n-gon frustum (vertical edges + rings), solid. */
function frustum(L: Lines, S: Solids, cx: number, cz: number, r0: number, r1: number, ya: number, yb: number, a: number, aRing = a, n = 8, mid = false) {
  const rot = Math.PI / n;
  const ringPts = (r: number, y: number) =>
    Array.from({ length: n }, (_, i) => [cx + Math.cos(rot + (i * 2 * Math.PI) / n) * r, y, cz + Math.sin(rot + (i * 2 * Math.PI) / n) * r] as Vec3);
  const b = ringPts(r0, ya);
  const t = ringPts(r1, yb);
  L.poly(b, true, aRing).poly(t, true, aRing);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    L.seg(b[i], t[i], a);
    if (mid) L.seg([(b[i][0] + b[j][0]) / 2, ya, (b[i][2] + b[j][2]) / 2], [(t[i][0] + t[j][0]) / 2, yb, (t[i][2] + t[j][2]) / 2], a * 0.55);
    S.quad(b[i], b[j], t[j], t[i]);
  }
  fan(S, t);
  return { b, t };
}

function controlTower(L: Lines, S: Solids, P: Points) {
  const { x, z } = TOWER;
  // base building (TRACON)
  block(L, S, [x - 26, 0, z - 22], [x + 22, 10, z + 16], 0.8);
  for (const [ya, yb] of [[1.5, 3.6], [5.8, 7.9]]) {
    rectX(L, x - 26.05, z - 20, z + 14, ya, yb, 0.4);
    for (const zf of [z - 22.05, z + 16.05]) {
      rectZ(L, zf, x - 24, x + 20, ya, yb, 0.4);
      for (let xx = x - 21; xx < x + 20; xx += 3) L.seg([xx, ya, zf], [xx, yb, zf], 0.2);
    }
    for (let zz = z - 17; zz < z + 14; zz += 3) L.seg([x - 26.05, ya, zz], [x - 26.05, yb, zz], 0.2);
  }
  // shaft
  frustum(L, S, x, z, 4.6, 3.9, 10, 40.5, 0.9, 0.5);
  for (let y = 13.75; y < 40; y += 3.75) {
    const r = 4.6 - ((y - 10) / 30.5) * 0.7;
    L.poly(Array.from({ length: 8 }, (_, i) => [x + Math.cos(Math.PI / 8 + (i * Math.PI) / 4) * r, y, z + Math.sin(Math.PI / 8 + (i * Math.PI) / 4) * r] as Vec3), true, 0.13);
  }
  // stair window slit on the airfield face
  for (const dz of [-0.45, 0.45]) L.seg([x - 4.3, 12, z + dz], [x - 3.75, 39, z + dz], 0.35);
  // junction level, catwalk, cab (glass leans out), roof
  frustum(L, S, x, z, 6.2, 6.2, 40.5, 43.4, 0.75);
  frustum(L, S, x, z, 6.6, 7.6, 43.4, 48.6, 0.9, 0.9, 8, true);
  const rail = (r: number, y: number, a: number) =>
    L.poly(Array.from({ length: 8 }, (_, i) => [x + Math.cos(Math.PI / 8 + (i * Math.PI) / 4) * r, y, z + Math.sin(Math.PI / 8 + (i * Math.PI) / 4) * r] as Vec3), true, a);
  rail(8.2, 43.4, 0.55);
  rail(8.2, 44.5, 0.35);
  rail(6.75, 44.4, 0.4); // sill line inside the glass
  frustum(L, S, x, z, 8.3, 8.3, 48.6, 49.5, 0.95);
  frustum(L, S, x, z, 3, 3, 49.5, 50.6, 0.6);
  L.seg([x, 50.6, z], [x, 58, z], 0.8).seg([x + 1.5, 50.6, z + 1], [x + 1.5, 55, z + 1], 0.5).seg([x - 1.4, 50.6, z - 1.2], [x - 1.4, 54, z - 1.2], 0.45);
  P.add([x, 58.3, z], 0.8, 1);
}

/* ---------------------------------------------------------------- terminal + garages */

function terminal(L: Lines, S: Solids, P: Points) {
  // main terminal: glass curtain wall facing the airfield, long canopy roof, clerestory
  const t = { x0: 360, x1: 860, z0: -372, z1: -300 };
  block(L, S, [t.x0, 0, t.z0], [t.x1, 14, t.z1], 0.85);
  for (let x = t.x0 + 4.5; x < t.x1; x += 4.5) L.seg([x, 0, t.z0 - 0.05], [x, 14, t.z0 - 0.05], 0.28);
  for (const y of [4.8, 9.6]) L.seg([t.x0, y, t.z0 - 0.05], [t.x1, y, t.z0 - 0.05], 0.32);
  for (let z = t.z0 + 4.5; z < t.z1; z += 4.5) L.seg([t.x0 - 0.05, 0, z], [t.x0 - 0.05, 14, z], 0.26);
  for (const y of [4.8, 9.6]) L.seg([t.x0 - 0.05, y, t.z0], [t.x0 - 0.05, y, t.z1], 0.3);
  block(L, S, [t.x0 - 8, 14, t.z0 - 8], [t.x1 + 8, 15.3, t.z1 + 4], 0.9);
  L.seg([t.x0 - 8, 14.6, t.z0 - 8.05], [t.x1 + 8, 14.6, t.z0 - 8.05], 0.35);
  block(L, S, [t.x0 + 70, 15.3, t.z0 + 14], [t.x1 - 70, 20.5, t.z1 - 22], 0.75);
  for (let x = t.x0 + 74; x < t.x1 - 70; x += 4) L.seg([x, 15.3, t.z0 + 13.95], [x, 20.5, t.z0 + 13.95], 0.2);
  // canopy columns along the airside
  for (let x = t.x0; x <= t.x1; x += 25) L.seg([x, 0, t.z0 - 7], [x, 14, t.z0 - 7], 0.35);

  // parking garages: deck slabs + columns, stair towers
  const garage = (x0: number, x1: number, z0: number, z1: number, decks: number) => {
    const h = decks * 3.3;
    S.box([x0, 0, z0], [x1, h + 1.1, z1]);
    L.box([x0, 0, z0], [x1, h + 1.1, z1], 0.8);
    for (let d = 1; d <= decks; d++) {
      const y = d * 3.3;
      for (const yy of [y - 0.45, y]) {
        L.poly([[x0, yy, z0], [x1, yy, z0], [x1, yy, z1], [x0, yy, z1]], true, yy === y ? 0.55 : 0.3);
      }
    }
    for (let x = x0 + 9; x < x1; x += 9) for (const z of [z0 - 0.05, z1 + 0.05]) L.seg([x, 0, z], [x, h, z], 0.2);
    for (let z = z0 + 9; z < z1; z += 9) L.seg([x0 - 0.05, 0, z], [x0 - 0.05, h, z], 0.2);
    block(L, S, [x0 - 1, 0, z0 - 1], [x0 + 6, h + 5, z0 + 6], 0.8);
    block(L, S, [x1 - 6, 0, z0 - 1], [x1 + 1, h + 5, z0 + 6], 0.8);
    for (let x = x0 + 30; x < x1 - 20; x += 45) {
      L.seg([x, h + 1.1, (z0 + z1) / 2], [x, h + 7.5, (z0 + z1) / 2], 0.5);
      P.add([x, h + 7.6, (z0 + z1) / 2], 0.5, 0.9);
    }
  };
  garage(430, 700, -255, -168, 5);
  garage(740, 885, -250, -160, 4);
}

/* ---------------------------------------------------------------- approach lights */

function approachLights(L: Lines, P: Points) {
  for (const [thr, d] of [[RWY.x0, -1], [RWY.x1, 1]] as const) {
    for (let k = 1; k <= 15; k++) {
      const x = thr + d * 30 * k;
      const y = 0.9 + k * 0.09;
      const z = RWY.z;
      L.seg([x, 0, z], [x, y, z], 0.32);
      L.seg([x, y, z - 2.3], [x, y, z + 2.3], 0.55);
      for (let i = -2; i <= 2; i++) P.add([x, y + 0.14, z + i * 1.05], 0.45, 0.92);
      if (k === 10) {
        for (const sg of [-1, 1]) {
          L.seg([x, y, z + sg * 4.4], [x, y, z + sg * 15.4], 0.55);
          for (const o of [8, 15]) L.seg([x, 0, z + sg * o], [x, y, z + sg * o], 0.32);
          for (let o = 4.9; o <= 15.01; o += 1.5) P.add([x, y + 0.14, z + sg * o], 0.45, 0.92);
        }
      }
    }
  }
}

/* ------------------------------------------------------- radar + localizer arrays */

/** ASR surveillance radar on a lattice tower, north of the runway. Antenna frozen mid-sweep. */
function radar(L: Lines, S: Solids, P: Points) {
  const cx = 980;
  const cz = -1290;
  const h = 20;
  // lattice tower: tapered square, X-braced panels
  const leg = (y: number) => 3.6 - (y / h) * 2;
  const corner = (i: number, y: number): Vec3 => {
    const r = leg(y);
    return [cx + (i === 0 || i === 3 ? -r : r), y, cz + (i < 2 ? -r : r)];
  };
  for (let i = 0; i < 4; i++) L.seg(corner(i, 0), corner(i, h), 0.85);
  for (let y = 0; y < h - 0.1; y += 4) {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      L.seg(corner(i, y + 4), corner(j, y + 4), 0.45);
      L.seg(corner(i, y), corner(j, y + 4), 0.28).seg(corner(j, y), corner(i, y + 4), 0.28);
    }
  }
  // platform + railing
  L.poly([0, 1, 2, 3].map((i) => [cx + (i === 0 || i === 3 ? -2.6 : 2.6), h, cz + (i < 2 ? -2.6 : 2.6)] as Vec3), true, 0.8);
  L.poly([0, 1, 2, 3].map((i) => [cx + (i === 0 || i === 3 ? -2.6 : 2.6), h + 1.1, cz + (i < 2 ? -2.6 : 2.6)] as Vec3), true, 0.4);
  block(L, S, [cx - 0.7, h, cz - 0.7], [cx + 0.7, h + 1.8, cz + 0.7], 0.8);
  // reflector: doubly-curved "orange peel", turned toward the takeoff roll, tilted back
  const yaw = 150 * D2R;
  const fx = Math.cos(yaw);
  const fz = Math.sin(yaw); // facing direction
  const rx = -fz;
  const rz = fx; // across the reflector
  const peel = (u: number, v: number): Vec3 => {
    const depth = 0.55 * u * u + 0.35 * v * v; // dish curvature (concave toward the face)
    const back = 0.45 * v; // tilt back with height
    return [cx + rx * u * 3 - fx * (depth + back), h + 2.9 + v * 1.45, cz + rz * u * 3 - fz * (depth + back)];
  };
  const grid = (n: number) => Array.from({ length: n + 1 }, (_, i) => -1 + (2 * i) / n);
  for (const v of grid(4)) L.poly(grid(12).map((u) => peel(u, v)), false, Math.abs(v) === 1 ? 0.9 : 0.4);
  for (const u of grid(6)) L.poly(grid(6).map((v) => peel(u, v)), false, Math.abs(u) === 1 ? 0.9 : 0.35);
  for (let i = 0; i < 12; i++) {
    const [u0, u1] = [grid(12)[i], grid(12)[i + 1]];
    S.quad(peel(u0, -1), peel(u1, -1), peel(u1, 1), peel(u0, 1));
  }
  // feed horn boom + SSR bar on top
  const feed: Vec3 = [cx + fx * 2.4, h + 2.1, cz + fz * 2.4];
  L.seg(peel(0, -1), feed, 0.6).seg(peel(0, 0.2), feed, 0.4);
  const bar = (u: number, y: number): Vec3 => [cx + rx * u * 4.2 - fx * 0.9, h + 4.6 + y, cz + rz * u * 4.2 - fz * 0.9];
  L.poly([bar(-1, 0), bar(1, 0), bar(1, 0.8), bar(-1, 0.8)], true, 0.8);
  for (const u of grid(10)) L.seg(bar(u, 0), bar(u, 0.8), 0.3);
  P.add([cx, h + 5.8, cz], 0.5, 0.9);
  // equipment shelter
  block(L, S, [cx + 6, 0, cz - 2], [cx + 14, 3, cz + 2], 0.7);
}

/** Localizer antenna arrays beyond each runway end (across the extended centerline). */
function localizers(L: Lines) {
  for (const x of [RWY.x0 - 480, RWY.x1 + 480]) {
    const z0 = RWY.z - 27;
    const z1 = RWY.z + 27;
    L.seg([x, 2.2, z0], [x, 2.2, z1], 0.7).seg([x, 1.6, z0], [x, 1.6, z1], 0.35);
    for (let z = z0; z <= z1 + 0.01; z += 3.6) {
      L.seg([x, 0, z], [x, 2.2, z], 0.4);
      L.seg([x, 2.2, z], [x, 3.4, z - 0.7], 0.6).seg([x, 2.2, z], [x, 3.4, z + 0.7], 0.6);
    }
    L.box([x + 10, 0, RWY.z + 34], [x + 14, 2.6, RWY.z + 37], 0.55);
  }
}

/* --------------------------------------------------------------------- horizon */

function treeLine(L: Lines, rand: () => number) {
  const cx = 1460;
  const cz = -760;
  const rings: [number, number, number, number][] = [
    [3350, 2600, 0.3, 1],
    [3720, 2950, 0.19, 1.2],
  ];
  for (const [rx, rz, alpha, hMul] of rings) {
    const N = Math.round((2 * Math.PI * Math.sqrt((rx * rx + rz * rz) / 2)) / 3);
    // a skyline made of overlapping crowns (round oaks, pointed pines)
    const H = new Float32Array(N).fill(4.5 * hMul);
    let i = 0;
    while (i < N) {
      const w = 2 + Math.floor(rand() * 3); // half-width in samples
      const pine = rand() < 0.45;
      const top = (9 + rand() * 9) * hMul;
      for (let j = -w; j <= w; j++) {
        const u = Math.abs(j) / (w + 0.5);
        const prof = pine ? Math.pow(1 - u, 0.9) * 1.08 : Math.sqrt(1 - u * u);
        const idx = (i + j + N) % N;
        H[idx] = Math.max(H[idx], top * prof);
      }
      i += 1 + Math.floor(rand() * 3);
    }
    const pts: Vec3[] = [];
    for (let k = 0; k < N; k++) {
      const t = (k / N) * Math.PI * 2;
      const j = 1 + 0.03 * Math.sin(3 * t + 1.3) + 0.018 * Math.sin(11 * t + 0.4);
      const x = cx + Math.cos(t) * rx * j;
      const z = cz + Math.sin(t) * rz * j;
      const clear = Math.abs(z - RWY.z) < 160 ? 0.5 : 1; // approach clear zones
      pts.push([x, H[k] * clear, z]);
    }
    L.poly(pts, true, alpha);
  }
}

/**
 * Survey "+" ticks on the grass, ≈50 m apart — a quiet ground plane and a speed cue. The lattice sits half a
 * cell off the taxi path (x = 0 and the stop points never fall on a row or column) and every tick is
 * jittered a few meters, so rows of ticks never line up end-on into "ladders" along a line of sight.
 */
function datumGrid(L: Lines, rand: () => number) {
  const paved = (x: number, z: number) =>
    (Math.abs(x) < 24 && z < TWY_START + 20 && z > -965) ||
    (x > -25 && x < LEAD.r + 25 && z < LEAD.z0 + 20 && z > RWY.z - 20) ||
    (Math.abs(z - RWY.z) < 42 && x > RWY.x0 - 75 && x < RWY.x1 + 75) ||
    (Math.abs(z - RWY.z) < 20 && (x < RWY.x0 || x > RWY.x1) && x > RWY.x0 - 500 && x < RWY.x1 + 500) ||
    (x > RAMP.x0 - 15 && x < RAMP.x1 + 25 && z > RAMP.z0 - 15 && z < RAMP.z1 + 15) ||
    (x > 330 && x < 900 && z > -460 && z < -150) ||
    (Math.abs(x - TOWER.x) < 34 && Math.abs(z - TOWER.z) < 30);
  const cx = 1460;
  const cz = -760;
  for (let gx = -1525; gx <= 3900; gx += 50) {
    for (let gz = -2875; gz <= 1300; gz += 50) {
      const x = gx + (rand() * 2 - 1) * 4;
      const z = gz + (rand() * 2 - 1) * 4;
      const e = ((x - cx) / 3200) ** 2 + ((z - cz) / 2450) ** 2;
      if (e > 1 || paved(x, z)) continue;
      L.seg([x - 1, 0, z], [x + 1, 0, z], 0.2).seg([x, 0, z - 1], [x, 0, z + 1], 0.2);
    }
  }
}

/* ----------------------------------------------------------------------- build */

export function buildAirport(): SceneGeo {
  const L = new Lines();
  const P = new Points();
  const S = new Solids();
  const T: TextItem[] = [];
  const rand = rng(0x4a4158); // "JAX"

  taxiwayB(L, P, S, T);
  runway(L, P, S, T);
  approachLights(L, P);
  ramp(L, P, S);
  hangar(L, S, P, H1);
  hangar(L, S, P, H2, 14.75);
  opsBuilding(L, S, P);
  controlTower(L, S, P);
  terminal(L, S, P);
  radar(L, S, P);
  localizers(L);
  treeLine(L, rand);
  datumGrid(L, rng(0x67726964)); // "grid"

  // 125th FW lockup on hangar 1's gable, between the door header (14.4 m) and the clerestory band (its
  // lower edge ≈ 20.5 m where the wordmark ends). Geist semibold caps are 0.71 em, centred on the text
  // position; the wordmark's ink is 10.4 em wide, the sub-line's 15.2 em (the rule matches the sub-line).
  const zc1 = (H1.zs + H1.zn) / 2;
  const WM = { y: 18.42, h: 3.8, rule: 16.63, subY: 15.54, subH: 1.7 };
  T.push({ text: "125TH FIGHTER WING", position: [H1.xf + 0.4, WM.y, zc1], rotationY: Math.PI / 2, height: WM.h });
  T.push({ text: "FLORIDA AIR NATIONAL GUARD", position: [H1.xf + 0.4, WM.subY, zc1], rotationY: Math.PI / 2, height: WM.subH, alpha: 0.95 });
  L.seg([H1.xf + 0.06, WM.rule, zc1 - 13], [H1.xf + 0.06, WM.rule, zc1 + 13], 0.55);
  // Hangar 2 carries the unit's short form: in a phone's narrow side-window frame only hangar 1's north end
  // and hangar 2 show, so the ramp still reads "125 FW" there. Narrow and centred on the gable.
  const zc2 = (H2.zs + H2.zn) / 2;
  T.push({ text: "125 FW", position: [H2.xf + 0.4, 17.75, zc2], rotationY: Math.PI / 2, height: 5 });

  // taxiway B signs (face traffic coming from +z); the direction signs are one two-panel array
  sign(L, S, T, "B", -17, -120);
  sign(L, S, T, "B", -17, -560);
  const xArr = 15.5;
  const [hwB] = signHalf("B ↑", 0.9);
  const [hwR] = signHalf("8-26 →", 0.9);
  sign(L, S, T, "B ↑", xArr, -880);
  sign(L, S, T, "8-26 →", xArr + hwB + 0.04 + hwR, -880);

  const anchors: Record<string, Vec3> = {};
  SPOT_Z.forEach((z, i) => (anchors[`f15_${i + 1}`] = [SPOT_X, 0, z]));
  anchors.rampLook = [-200, 8, -450];
  // just past "WING" (ink ends 5.18 em north of centre) so the popup's reticle never sits on the letters
  anchors.hangarSign = [H1.xf + 0.4, WM.y, zc1 - 5.18 * WM.h - 7];
  anchors.holdShort = [0, 0, HOLD_Z];
  anchors.lineup = [LEAD.r, 0, RWY.z];
  anchors.rotate = [760, 0, RWY.z];
  anchors.tower = [TOWER.x, 46, TOWER.z];

  return { lines: [L.build()], points: [P.build()], texts: T, solids: [S.build()], anchors };
}
