/**
 * Cessna 421C Golden Eagle — left-seat forward view (the ZADE Aviation leg of /fly).
 *
 * Built from the shared kit in ../art/svg plus a few local helpers in the same style.
 * Canvas 1920×1080, horizon ≈ y 430, vanishing point (960, 430). Layout (x ranges):
 *   0–194        left side window — left nacelle on the wing + 3-blade prop (desktop only)
 *   216–1290     left windshield pane        1260–1324  centre post, leaning right (wet compass on top)
 *   1288–1734    right windshield pane       1726–1920  right side window — right nacelle
 *   glareshield  glass line y≈557 (centre) … 587 (edges), lip y≈611 … 651, annunciator strip on the post
 *   panel        x 240–1800: Hobbs + ice protection x≈304, small gauges x≈412, RMI/clock x≈556,
 *                six-pack x 646–1154 (rows y 704 / 872), engine column (MAP/RPM/FF) x≈1232,
 *                MFD + engine monitor x 1316–1516, quadrant/pedestal x 1304–1520, gear x≈1124,
 *                flaps x≈1560, copilot cabin gauges x≈1612, pressurisation controller x≈1732
 *   yokes        pilot hub (900, 1032), copilot hub (1800, 1050) — both data-part="yoke"
 * Nacelles are a tiny 3-D model (metres from the pilot's eye) projected through a virtual
 * side-window camera, so the cowl, wing and prop disc stay in believable perspective.
 */
import { svg, g, el, path, line, rect, circle, text, polar, arc, smoothPath, display, nd, annunciator, prop, knob } from "../art/svg";
import { rng } from "../geo";
import type { CockpitArt } from "../types";

type Pt = [number, number];
type V3 = [number, number, number];

const q1 = (v: number) => Math.round(v * 10) / 10;
let R = rng(421);

// ---------------------------------------------------------------------------------------------
// small geometry helpers
// ---------------------------------------------------------------------------------------------

/** Polyline → path data. */
function pd(pts: Pt[], closed = false) {
  let d = "";
  pts.forEach((p, i) => (d += `${i ? "L" : "M"}${q1(p[0])} ${q1(p[1])}`));
  return closed ? d + "Z" : d;
}

/** A small circle as a sub-path, so rivets / screw heads batch into one element. */
function dot(cx: number, cy: number, r: number) {
  return `M${q1(cx - r)} ${q1(cy)}a${q1(r)} ${q1(r)} 0 1 0 ${q1(2 * r)} 0a${q1(r)} ${q1(r)} 0 1 0 ${q1(-2 * r)} 0`;
}

/** Sampled outline builder (so outlines can be offset for seals / rivet rows). */
class Pen {
  readonly pts: Pt[];
  constructor(start: Pt) {
    this.pts = [start];
  }
  private get end(): Pt {
    return this.pts[this.pts.length - 1];
  }
  l(p: Pt, steps = 6) {
    const a = this.end;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this.pts.push([a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]);
    }
    return this;
  }
  q(c: Pt, p: Pt, steps = 10) {
    const a = this.end;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      this.pts.push([u * u * a[0] + 2 * u * t * c[0] + t * t * p[0], u * u * a[1] + 2 * u * t * c[1] + t * t * p[1]]);
    }
    return this;
  }
  c(c1: Pt, c2: Pt, p: Pt, steps = 28) {
    const a = this.end;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
      this.pts.push([w0 * a[0] + w1 * c1[0] + w2 * c2[0] + w3 * p[0], w0 * a[1] + w1 * c1[1] + w2 * c2[1] + w3 * p[1]]);
    }
    return this;
  }
  /** Follow y = fn(x) to x1. */
  f(fn: (x: number) => number, x1: number, steps = 30) {
    const x0 = this.end[0];
    for (let i = 1; i <= steps; i++) {
      const x = x0 + ((x1 - x0) * i) / steps;
      this.pts.push([x, fn(x)]);
    }
    return this;
  }
}

/** Drop a closing point that repeats the first. */
function closeup(pts: Pt[]) {
  const a = pts[0], b = pts[pts.length - 1];
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01 ? pts.slice(0, -1) : pts;
}

/** Offset a clockwise outline outward by d (screen coords, y down). */
function offset(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const L = Math.hypot(tx, ty) || 1;
    tx /= L;
    ty /= L;
    return [p[0] + ty * d, p[1] - tx * d] as Pt;
  });
}

/** Points every `step` px along a closed outline. */
function along(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  let carry = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = carry;
    while (t < L) {
      out.push([a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L]);
      t += step;
    }
    carry = t - L;
  }
  return out;
}

function hull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  lo.pop();
  up.pop();
  return lo.concat(up);
}

const mirror = (pts: Pt[]) => pts.map(([x, y]) => [1920 - x, y] as Pt).reverse();

// ---------------------------------------------------------------------------------------------
// cabin geometry
// ---------------------------------------------------------------------------------------------

/** Where the glass meets the glareshield. */
const WS = (x: number) => 557 + 30 * ((x - 1000) / 800) ** 2;
/** Glareshield lip (near edge). */
const LIP = (x: number) => 611 + 40 * ((x - 1000) / 800) ** 2;
/** Panel side edges. */
const PL = 240, PR = 1800;
/** Interior vanishing point (straight ahead). */
const VP: Pt = [960, 430];
/**
 * The side windows (and the windshield's outer posts) sit this far inboard of the screen edges, so
 * narrower-than-16:9 viewports (16:10 laptops, ~1.5:1 tablets) still show both spinners.
 */
const SWX = 44;

function paneL(): Pt[] {
  const o = SWX;
  return closeup(
    new Pen([216 + o, 240])
      .q([210 + o, 168], [272 + o, 152])
      .c([540 + o * 0.6, 84], [968, 52], [1272, 47])
      .q([1292, 47], [1290, 68])
      .l([1260, 536], 18)
      .q([1258, WS(1258)], [1240, WS(1240)])
      .f(WS, 292 + o, 40)
      .q([270 + o, WS(270 + o)], [268 + o, WS(270 + o) - 18])
      .c([258 + o, 470], [230 + o, 350], [216 + o, 240]).pts,
  );
}

function paneR(): Pt[] {
  const o = SWX;
  return closeup(
    new Pen([1324, 68])
      .q([1322, 47], [1346, 47])
      .c([1500, 50], [1630 - o * 0.6, 72], [1698 - o, 106])
      .q([1736 - o, 124], [1734 - o, 160])
      .l([1690 - o, 536], 18)
      .q([1688 - o, WS(1688 - o)], [1670 - o, WS(1670 - o)])
      .f(WS, 1306, 30)
      .q([1286, WS(1286)], [1288, 538])
      .l([1324, 68], 18).pts,
  );
}

function sideL(): Pt[] {
  const o = SWX;
  return closeup(
    new Pen([0, 224])
      .l([110 + o, 198], 8)
      .q([148 + o, 188], [151 + o, 226])
      .l([194 + o, 600], 16)
      .q([197 + o, 638], [160 + o, 645])
      .l([0, 680], 10)
      .l([0, 224], 20).pts,
  );
}

// ---------------------------------------------------------------------------------------------
// engine nacelles seen through the side windows (tiny 3-D projection → line art)
// ---------------------------------------------------------------------------------------------

function nacelle(right: boolean, uid: string): string {
  const D = Math.PI / 180;
  const yaw = -66 * D, pitch = -18 * D, F = 320;
  const fw: V3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const rt: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up: V3 = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch)];
  const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const depth = (p: V3) => dot3(p, fw);
  const proj = (p: V3): Pt => {
    const z = Math.max(0.2, depth(p));
    return [(F * dot3(p, rt)) / z, (-F * dot3(p, up)) / z];
  };

  // left engine, metres from the pilot's eye (x right, y up, z forward); the right one is mirrored
  const AX = -2.35, AY = -0.55, ZP = 1.9, ZLE = 1.0;
  const Z = (dz: number) => ZP + dz;
  const hub: V3 = [AX, AY, ZP];
  const h0 = proj(hub);
  const s = right ? 0.86 : 1;
  const tgt: Pt = right ? [1920 - 106, 410] : [102, 404];
  const T = (p: V3): Pt => {
    const [x, y] = proj(p);
    const X = (x - h0[0]) * s, Y = (y - h0[1]) * s;
    return [tgt[0] + (right ? -X : X), tgt[1] + Y];
  };
  const ring = (z: number, rad: number, n = 64): V3[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return [AX + Math.cos(a) * rad, AY + Math.sin(a) * rad, z] as V3;
    });
  const wingY = (x: number) => -0.98 + 0.07 * (Math.abs(x) - 0.8);
  const exposed = (p: V3) => p[2] > ZLE || p[1] > wingY(p[0]) - 0.01;
  const facing = (p: V3) => p[0] * (p[0] - AX) + p[1] * (p[1] - AY) < 0;
  const near = (p: V3) => depth(p) > 0.45;
  /** Visible runs of a point list as polylines. */
  const runs = (pts: V3[], keep: (p: V3) => boolean, closed = true) => {
    const n = pts.length;
    let start = 0;
    if (closed) {
      const k = pts.findIndex((p) => !keep(p));
      if (k < 0) return [pts.map(T).concat([T(pts[0])])];
      start = k;
    }
    const out: Pt[][] = [];
    let cur: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const p = pts[(start + i) % n];
      if (keep(p)) cur.push(T(p));
      else if (cur.length) {
        out.push(cur);
        cur = [];
      }
    }
    if (cur.length) out.push(cur);
    return out.filter((r) => r.length > 1);
  };

  const out: string[] = [];

  // wing: the outboard panel sits behind the nacelle, the inboard panel in front of its lower half
  const line3 = (a: V3, b: V3, cls: string) => {
    const pts: V3[] = [];
    for (let k = 0; k <= 16; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / 16, a[1] + ((b[1] - a[1]) * k) / 16, a[2] + ((b[2] - a[2]) * k) / 16]);
    return runs(pts, near, false).map((r) => path(pd(r), cls));
  };
  const xf = AX + Math.sqrt(Math.max(0, 0.48 ** 2 - (wingY(AX) - AY) ** 2));
  const xo = AX - (xf - AX);
  const drop = (pts: Pt[]): Pt[] => [...pts, [pts[pts.length - 1][0], 1200], [pts[0][0], 1200]];
  {
    const outb: V3[] = [];
    for (let z = ZLE - 2.2; z <= ZLE; z += 0.1) outb.push([xo, wingY(xo), z]);
    for (let x = xo; x >= -9; x -= 0.2) outb.push([x, wingY(x), ZLE]);
    out.push(path(pd(drop(outb.filter(near).map(T)), true), "f s"));
    out.push(...line3([xo - 0.1, wingY(xo) + 0.03, ZLE - 0.26], [-9, wingY(-9) + 0.03, ZLE - 0.26], "s1"));
    for (const x of [-3.4, -4.5, -5.7]) out.push(...line3([x, wingY(x), ZLE - 0.02], [x, wingY(x) + 0.05, ZLE - 1.6], "s1 dim"));
  }
  const inboard: string[] = [];
  {
    const inb: V3[] = [];
    for (let z = ZLE - 2.2; z <= ZLE; z += 0.1) inb.push([xf, wingY(xf), z]);
    for (let x = xf; x <= -0.2; x += 0.1) inb.push([x, wingY(x), ZLE]);
    inboard.push(path(pd(drop(inb.filter(near).map(T)), true), "f s"));
    inboard.push(...line3([xf + 0.05, wingY(xf) + 0.03, ZLE - 0.26], [-0.3, wingY(-0.3) + 0.03, ZLE - 0.26], "s1"));
    for (const x of [-1.25, -0.85]) inboard.push(...line3([x, wingY(x), ZLE - 0.02], [x, wingY(x) + 0.05, ZLE - 1.8], "s1 dim"));
    inboard.push(...line3([xf + 0.1, wingY(xf) + 0.04, ZLE - 0.9], [-0.3, wingY(-0.3) + 0.04, ZLE - 0.9], "s1 dim"));
    const cap = ring(0, 0.07, 24).map(([x, , z]) => [x + 1.18, wingY(x + 1.18) + 0.05, z + ZLE - 0.55] as V3);
    inboard.push(path(pd(cap.filter(near).map(T), true), "s1"));
  }

  // nacelle body: convex hull of the exposed cowl rings
  const prof: [number, number][] = [[Z(-0.03), 0.29], [Z(-0.09), 0.37], [Z(-0.21), 0.43], [Z(-0.41), 0.465], [Z(-0.78), 0.48], [Z(-1.23), 0.48], [Z(-1.93), 0.465], [Z(-2.9), 0.43]];
  const pts: Pt[] = [];
  for (const [z, rad] of prof) for (const p of ring(z, rad)) if (exposed(p) && near(p)) pts.push(T(p));
  out.push(path(pd(hull(pts), true), "f s"));

  // cowl seams (visible halves only)
  for (const [z, rad] of [[Z(-0.09), 0.37], [Z(-0.33), 0.452], [Z(-0.81), 0.48], [Z(-1.58), 0.474]] as [number, number][]) {
    for (const r of runs(ring(z, rad, 72), (p) => facing(p) && exposed(p))) out.push(path(pd(r), "s1"));
  }
  // longitudinal lines: cowl split line and the top access-panel edges
  for (const a of [-6, 40, 74]) {
    const ln: V3[] = [];
    for (let z = Z(-0.13); z >= Z(-2.9); z -= 0.08) {
      const rad = z > Z(-0.41) ? 0.43 + ((Z(-0.13) - z) / 0.28) * 0.035 : 0.476;
      ln.push([AX + Math.cos(a * D) * rad, AY + Math.sin(a * D) * rad, z]);
    }
    for (const r of runs(ln, (p) => facing(p) && exposed(p) && near(p), false)) out.push(path(pd(r), a === 40 ? "s1 dim" : "s1"));
  }
  // cowl latches on the split line
  let latch = "";
  for (const z of [Z(-0.49), Z(-0.71), Z(-1.03)]) {
    const p = T([AX + Math.cos(-6 * D) * 0.48, AY + Math.sin(-6 * D) * 0.48, z]);
    latch += `M${q1(p[0] - 2.5 * s)} ${q1(p[1] - 1.5 * s)}h${q1(5 * s)}v${q1(3 * s)}h${q1(-5 * s)}z`;
  }
  out.push(path(latch, "s1"));
  // cooling louvres on the cowl top
  let louv = "";
  for (let k = 0; k < 5; k++) {
    const z = Z(-0.55) - k * 0.07;
    const a = T([AX + Math.cos(58 * D) * 0.48, AY + Math.sin(58 * D) * 0.48, z]);
    const b = T([AX + Math.cos(68 * D) * 0.48, AY + Math.sin(68 * D) * 0.48, z]);
    louv += `M${q1(a[0])} ${q1(a[1])}L${q1(b[0])} ${q1(b[1])}`;
  }
  out.push(path(louv, "s1"));
  out.push(...inboard);

  // propeller: disc = projected prop circle; blades spin on data-part="prop" (clipped to the disc)
  const disc = ring(ZP, 0.96, 72).map(T);
  const xs = disc.map((p) => p[0]), ys = disc.map((p) => p[1]);
  const rx = (Math.max(...xs) - Math.min(...xs)) / 2, ry = (Math.max(...ys) - Math.min(...ys)) / 2;
  const hc = T(hub);
  const clip = `c421-prop-${uid}`;
  out.push(el("clipPath", { id: clip }, el("ellipse", { cx: q1(hc[0]), cy: q1(hc[1]), rx: q1(rx + 3), ry: q1(ry + 3) })));
  out.push(g({ "clip-path": `url(#${clip})` }, prop(q1(hc[0]), q1(hc[1]), q1(rx), q1(ry), 3)));

  // spinner on top
  const sp: Pt[] = [];
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    const z = Z(0.03) + t * 0.46;
    const rad = 0.22 * Math.pow(Math.max(0, 1 - Math.pow(t, 1.7)), 0.62);
    for (const p of ring(z, Math.max(rad, 0.004), 36)) sp.push(T(p));
  }
  out.push(path(pd(hull(sp), true), "f s"));
  for (const r of runs(ring(Z(0.07), 0.215, 48), facing)) out.push(path(pd(r), "s1"));
  return g({}, ...out);
}

// ---------------------------------------------------------------------------------------------
// instruments
// ---------------------------------------------------------------------------------------------

interface DialOpts {
  cx: number;
  cy: number;
  r: number;
  from?: number;
  to?: number;
  minor?: number;
  major?: number;
  tick?: [number, number];
  labels?: [number, string][];
  lr?: number;
  ls?: number;
  arcs?: [number, number, number, string?][];
  radials?: [number, number, number, string?][];
  cap?: string[];
  capY?: number;
  capS?: number;
  /** Corner screws to leave out (gauge degrees 45/135/225/315), e.g. where a knob sits. */
  skip?: number[];
  noTicks?: boolean;
}

function screws(cx: number, cy: number, d: number, skip: number[] = [], rs = 4.2) {
  let heads = "", slots = "";
  for (const a of [45, 135, 225, 315]) {
    if (skip.includes(a)) continue;
    const [x, y] = polar(cx, cy, d, a);
    heads += dot(x, y, rs);
    const t = R() * Math.PI, c = Math.cos(t) * rs * 0.72, s = Math.sin(t) * rs * 0.72;
    slots += `M${q1(x - c)} ${q1(y - s)}L${q1(x + c)} ${q1(y + s)}`;
  }
  return heads ? [path(heads, "s1"), path(slots, "s1")] : [];
}

/** Round instrument: bezel, ring, face, batched ticks, arcs, labels, captions, mounting screws. */
function dial(o: DialOpts): string {
  const { cx, cy, r } = o;
  const from = o.from ?? -135, to = o.to ?? 135, minor = o.minor ?? 40, major = o.major ?? 5;
  const [tm, tM] = o.tick ?? [7, 13];
  const parts: string[] = [circle(cx, cy, r + 8, "f s"), circle(cx, cy, r + 3, "s1"), circle(cx, cy, r, "face s1")];
  if (!o.noTicks) {
    let dMin = "", dMaj = "";
    const full = Math.abs(to - from) >= 360;
    for (let i = 0; i <= minor; i++) {
      if (full && i === minor) break;
      const deg = from + ((to - from) * i) / minor;
      const big = i % major === 0;
      const [x0, y0] = polar(cx, cy, r - (big ? tM : tm), deg);
      const [x1, y1] = polar(cx, cy, r - 2, deg);
      const seg = `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
      if (big) dMaj += seg;
      else dMin += seg;
    }
    if (dMin) parts.push(path(dMin, "s1"));
    if (dMaj) parts.push(path(dMaj, "s"));
  }
  for (const [a0, a1, rr, cls] of o.arcs ?? []) parts.push(path(arc(cx, cy, rr, a0, a1), cls ?? "s3"));
  for (const [deg, r0, r1, cls] of o.radials ?? []) {
    const [x0, y0] = polar(cx, cy, r0, deg);
    const [x1, y1] = polar(cx, cy, r1, deg);
    parts.push(line(x0, y0, x1, y1, cls ?? "s3"));
  }
  for (const [deg, l] of o.labels ?? []) {
    const [x, y] = polar(cx, cy, o.lr ?? r - 27, deg);
    parts.push(text(x, y, l, { size: o.ls ?? Math.max(10, r * 0.17), cls: "tm" }));
  }
  const cs = o.capS ?? Math.max(8, r * 0.115);
  (o.cap ?? []).forEach((c, i) => parts.push(text(cx, cy + (o.capY ?? r * 0.4) + i * cs * 1.3, c, { size: cs, cls: "tm dim" })));
  parts.push(...screws(cx, cy, r + 18, o.skip));
  return parts.join("");
}

type NeedleKind = "lance" | "slim" | "broad" | "open";

/** Needle drawn pointing up, rotated to `deg` — the engine re-rotates it about (cx, cy). */
function needle(name: string | null, cx: number, cy: number, len: number, deg: number, kind: NeedleKind = "lance") {
  let d: string;
  const x = cx, y = cy;
  if (kind === "lance")
    d = `M${q1(x - 3)} ${q1(y + len * 0.2)}L${q1(x - 4.2)} ${q1(y)}L${q1(x - 2.2)} ${q1(y - len * 0.8)}L${q1(x)} ${q1(y - len)}L${q1(x + 2.2)} ${q1(y - len * 0.8)}L${q1(x + 4.2)} ${q1(y)}L${q1(x + 3)} ${q1(y + len * 0.2)}Z`;
  else if (kind === "slim")
    d = `M${q1(x - 2)} ${q1(y + len * 0.16)}L${q1(x - 2.6)} ${q1(y)}L${q1(x - 1)} ${q1(y - len * 0.86)}L${q1(x)} ${q1(y - len)}L${q1(x + 1)} ${q1(y - len * 0.86)}L${q1(x + 2.6)} ${q1(y)}L${q1(x + 2)} ${q1(y + len * 0.16)}Z`;
  else if (kind === "broad")
    d = `M${q1(x - 6)} ${q1(y + 9)}L${q1(x - 5.5)} ${q1(y - len * 0.72)}L${q1(x)} ${q1(y - len)}L${q1(x + 5.5)} ${q1(y - len * 0.72)}L${q1(x + 6)} ${q1(y + 9)}Z`;
  else
    d = `M${q1(x - 1.5)} ${q1(y + 8)}L${q1(x - 1.5)} ${q1(y - len * 0.66)}L${q1(x - 6)} ${q1(y - len * 0.66)}L${q1(x)} ${q1(y - len)}L${q1(x + 6)} ${q1(y - len * 0.66)}L${q1(x + 1.5)} ${q1(y - len * 0.66)}L${q1(x + 1.5)} ${q1(y + 8)}Z`;
  const a = name
    ? { "data-needle": name, "data-cx": q1(cx), "data-cy": q1(cy), transform: `rotate(${q1(deg)} ${q1(cx)} ${q1(cy)})` }
    : { transform: `rotate(${q1(deg)} ${q1(cx)} ${q1(cy)})` };
  return g(a, path(d, "f s"));
}

const hubCap = (cx: number, cy: number, r = 7) => circle(cx, cy, r, "f s") + circle(cx, cy, r * 0.35, "s1");

/** Knurled knob seen face-on, sitting on a bezel corner. */
function cornerKnob(cx: number, cy: number, deg: number, d: number, r = 11, label?: string) {
  const [x, y] = polar(cx, cy, d, deg);
  let k = "";
  for (let i = 0; i < 16; i++) {
    const [a0, b0] = polar(x, y, r - 3.5, i * 22.5);
    const [a1, b1] = polar(x, y, r - 0.5, i * 22.5);
    k += `M${q1(a0)} ${q1(b0)}L${q1(a1)} ${q1(b1)}`;
  }
  const parts = [circle(x, y, r, "f s"), path(k, "s1"), circle(x, y, r * 0.45, "s1")];
  if (label) parts.push(text(x, y + r + 9, label, { size: 8, cls: "tm dim" }));
  return parts.join("");
}

function asi(cx: number, cy: number, r: number) {
  const v = (kt: number) => -135 + ((kt - 40) / 220) * 270;
  return [
    dial({
      cx, cy, r, minor: 44, major: 4,
      labels: [40, 80, 120, 160, 200, 240].map((k) => [v(k), String(k)] as [number, string]),
      lr: r - 29, ls: 13,
      arcs: [[v(92), v(202), r - 5.5, "s3"], [v(82), v(176), r - 15, "s"], [v(202), v(237), r - 3.5, "s1"], [v(202), v(237), r - 8, "s1"]],
      radials: [[v(237), r - 24, r - 1, "s3"], [v(80), r - 22, r - 1, "s"], [v(111), r - 26, r - 1, "s"]],
      cap: ["AIRSPEED", "KNOTS"], capY: r * 0.34,
    }),
    needle("asi", cx, cy, r - 11, v(172)),
    hubCap(cx, cy),
  ].join("");
}

/** Attitude indicator; the inner group carries data-part="attitude" like the kit's attitude(). */
function adi(cx: number, cy: number, r: number) {
  const id = "c421-adi";
  const k = r * 0.024; // px per degree of pitch
  let ladder = "", fan = "";
  for (const p of [-25, -20, -15, -10, -5, 5, 10, 15, 20, 25]) {
    const y = cy - p * k;
    const w = p % 10 === 0 ? r * 0.3 : r * 0.13;
    ladder += `M${q1(cx - w)} ${q1(y)}H${q1(cx + w)}`;
  }
  for (const a of [-70, -50, -32, -16, 0, 16, 32, 50, 70]) {
    const y0 = cy + r * 0.06, y1 = cy + r * 2.1;
    const t = Math.tan((a * Math.PI) / 180);
    fan += `M${q1(cx + t * r * 0.08)} ${q1(y0)}L${q1(cx + t * (y1 - cy))} ${q1(y1)}`;
  }
  const horizon = g(
    { "data-part": "attitude", "data-cx": cx, "data-cy": cy },
    rect(cx - r * 2.2, cy - r * 2.2, r * 4.4, r * 2.2, "face"),
    rect(cx - r * 2.2, cy, r * 4.4, r * 2.2, "scr"),
    path(fan, "s1"),
    path(ladder, "s1"),
    line(cx - r * 2.2, cy, cx + r * 2.2, cy, "s"),
    ...[-10, 10, -20, 20].map((p) => text(cx - r * 0.42, cy - p * k, String(Math.abs(p)), { size: 9, cls: "tm dim" })),
    path(`M${q1(cx)} ${q1(cy - r + 15)}l-7 12h14z`, "f s"),
  );
  let bank = "";
  for (const d of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
    const big = Math.abs(d) === 30 || Math.abs(d) === 60;
    const [x0, y0] = polar(cx, cy, r - (big ? 13 : Math.abs(d) === 45 ? 9 : 7), d);
    const [x1, y1] = polar(cx, cy, r - 1, d);
    bank += `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
  }
  return [
    circle(cx, cy, r + 8, "f s"),
    circle(cx, cy, r + 3, "s1"),
    el("clipPath", { id }, circle(cx, cy, r, "")),
    g({ "clip-path": `url(#${id})` }, circle(cx, cy, r, "face"), horizon),
    circle(cx, cy, r, "s1"),
    path(bank, "s"),
    path(`M${q1(cx)} ${q1(cy - r + 2)}l-6 -0.5l6 11l6 -11z`, "f s"),
    // fixed miniature aeroplane + its support
    path(`M${q1(cx)} ${q1(cy + r * 0.12)}V${q1(cy + r - 6)}`, "s1"),
    path(`M${q1(cx - r * 0.2)} ${q1(cy + r - 2)}Q${q1(cx)} ${q1(cy + r * 0.62)} ${q1(cx + r * 0.2)} ${q1(cy + r - 2)}`, "f s1"),
    path(`M${q1(cx - r * 0.6)} ${q1(cy)}H${q1(cx - r * 0.22)}L${q1(cx)} ${q1(cy + r * 0.13)}L${q1(cx + r * 0.22)} ${q1(cy)}H${q1(cx + r * 0.6)}`, "s3"),
    circle(cx, cy, 3.2, "f s"),
    ...screws(cx, cy, r + 18, [135]),
    cornerKnob(cx, cy, 135, r + 17, 10, "CAGE"),
  ].join("");
}

function altimeter(cx: number, cy: number, r: number) {
  return [
    dial({
      cx, cy, r, from: 0, to: 360, minor: 50, major: 5,
      labels: Array.from({ length: 10 }, (_, i) => [i * 36, String(i)] as [number, string]),
      lr: r - 26, ls: 16, cap: ["ALT", "100 FT"], capY: -r * 0.42, capS: 8.5, skip: [225],
    }),
    rect(cx + r * 0.2, cy - 9, r * 0.52, 18, "scr s1", 2),
    text(cx + r * 0.46, cy, "29.92", { size: 10, cls: "tm" }),
    rect(cx - r * 0.66, cy - 7, r * 0.34, 14, "scr s1", 2),
    path(`M${q1(cx - r * 0.66)} ${q1(cy + 7)}l8 -14M${q1(cx - r * 0.56)} ${q1(cy + 7)}l8 -14M${q1(cx - r * 0.46)} ${q1(cy + 7)}l8 -14`, "s1"),
    needle(null, cx, cy, r * 0.56, 126, "broad"),
    needle(null, cx, cy, r - 4, 13, "open"),
    needle("alt", cx, cy, r - 10, 198),
    hubCap(cx, cy),
    cornerKnob(cx, cy, 225, r + 17, 10, "BARO"),
  ].join("");
}

function turnCoord(cx: number, cy: number, r: number) {
  const tube = cy - r * 0.62, tr = r * 1.18;
  const [ta0, ta1] = [166, 194];
  return [
    dial({ cx, cy, r, noTicks: true, radials: [[-90, r - 16, r - 2, "s"], [90, r - 16, r - 2, "s"], [-112, r - 18, r - 2, "s3"], [112, r - 18, r - 2, "s3"]] }),
    text(...polar(cx, cy, r - 29, -122), "L", { size: 12, cls: "tm" }),
    text(...polar(cx, cy, r - 29, 122), "R", { size: 12, cls: "tm" }),
    text(cx, cy - r * 0.5, "TURN COORDINATOR", { size: 7.5, cls: "tm dim" }),
    text(cx, cy + r * 0.3, "2 MIN", { size: 8, cls: "tm dim" }),
    text(cx, cy - r * 0.34, "D.C. ELEC", { size: 6.5, cls: "tm dim" }),
    // aeroplane, rear view
    path(`M${q1(cx - r * 0.66)} ${q1(cy)}H${q1(cx - 9)}M${q1(cx + 9)} ${q1(cy)}H${q1(cx + r * 0.66)}`, "s3"),
    circle(cx, cy, 8, "f s"),
    path(`M${q1(cx)} ${q1(cy - 8)}V${q1(cy - 21)}M${q1(cx - 11)} ${q1(cy - 13)}H${q1(cx + 11)}`, "s"),
    // inclinometer
    path(arc(cx, tube, tr + 7, ta0, ta1), "s1"),
    path(arc(cx, tube, tr - 7, ta0, ta1), "s1"),
    path(`M${q1(cx - 8)} ${q1(tube + tr - 8)}v15M${q1(cx + 8)} ${q1(tube + tr - 8)}v15`, "s1"),
    circle(cx, tube + tr, 5.5, "f s"),
    text(cx, cy + r * 0.82, "NO PITCH INFORMATION", { size: 5.5, cls: "tm dim" }),
  ].join("");
}

function hsi(cx: number, cy: number, r: number, hdg = 80, crs = 74) {
  const cr = r - 4;
  let minor = "", major = "";
  for (let d = 0; d < 360; d += 5) {
    const big = d % 30 === 0, mid = d % 10 === 0;
    const [x0, y0] = polar(cx, cy, cr - (big ? 12 : mid ? 9 : 5), d);
    const [x1, y1] = polar(cx, cy, cr, d);
    const seg = `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
    if (big || mid) major += seg;
    else minor += seg;
  }
  const names = ["N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33"];
  const card = g(
    { "data-needle": "hdg", "data-cx": cx, "data-cy": cy, transform: `rotate(${-hdg} ${cx} ${cy})` },
    path(minor, "s1"),
    path(major, "s"),
    ...names.map((nm, i) => {
      const [x, y] = polar(cx, cy, cr - 22, i * 30);
      return text(x, y, nm, { size: nm.length > 1 ? 11 : 13, cls: "tm", a: { transform: `rotate(${i * 30} ${q1(x)} ${q1(y)})` } });
    }),
    // heading bug on the card ring
    path(`M${q1(polar(cx, cy, cr + 1, hdg - 4)[0])} ${q1(polar(cx, cy, cr + 1, hdg - 4)[1])}L${q1(polar(cx, cy, cr - 6, hdg - 4)[0])} ${q1(polar(cx, cy, cr - 6, hdg - 4)[1])}L${q1(polar(cx, cy, cr - 6, hdg + 4)[0])} ${q1(polar(cx, cy, cr - 6, hdg + 4)[1])}L${q1(polar(cx, cy, cr + 1, hdg + 4)[0])} ${q1(polar(cx, cy, cr + 1, hdg + 4)[1])}`, "s"),
    // course pointer, CDI and dots (rotate with the card)
    g(
      { transform: `rotate(${crs} ${cx} ${cy})` },
      path(`M${q1(cx)} ${q1(cy - cr + 26)}l-6 11h4v14h4v-14h4z`, "f s"),
      path(`M${q1(cx)} ${q1(cy + cr - 26)}V${q1(cy + cr - 44)}`, "s3"),
      path(`M${q1(cx + 6)} ${q1(cy - 26)}V${q1(cy + 26)}`, "s3"),
      path(dot(cx - 28, cy, 2.6) + dot(cx - 14, cy, 2.6) + dot(cx + 14, cy, 2.6) + dot(cx + 28, cy, 2.6), "s1"),
      path(`M${q1(cx - 7)} ${q1(cy - 15)}l7 -9l7 9z`, "s1"),
    ),
  );
  const marks = [45, 135, 225, 315]
    .map((d) => {
      const [x0, y0] = polar(cx, cy, r + 2, d);
      const [x1, y1] = polar(cx, cy, r - 6, d);
      return `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
    })
    .join("");
  return [
    circle(cx, cy, r + 8, "f s"),
    circle(cx, cy, r + 3, "s1"),
    circle(cx, cy, r, "face s1"),
    card,
    path(marks, "s"),
    path(`M${q1(cx)} ${q1(cy - r + 1)}l-6 -8h12z`, "f s"),
    // fixed aeroplane symbol
    path(`M${q1(cx)} ${q1(cy - 17)}V${q1(cy + 15)}M${q1(cx - 15)} ${q1(cy - 3)}H${q1(cx + 15)}M${q1(cx - 7)} ${q1(cy + 13)}H${q1(cx + 7)}`, "s"),
    ...screws(cx, cy, r + 18, [135, 225]),
    cornerKnob(cx, cy, 225, r + 17, 10, "CRS"),
    cornerKnob(cx, cy, 135, r + 17, 10, "HDG"),
  ].join("");
}

function vsiGauge(cx: number, cy: number, r: number) {
  const v = (fpm: number) => -90 + (fpm / 2000) * 170;
  return [
    dial({
      cx, cy, r, from: v(-2000), to: v(2000), minor: 40, major: 5,
      labels: [[v(0), "0"], [v(500), ".5"], [v(1000), "1"], [v(1500), "1.5"], [v(-500), ".5"], [v(-1000), "1"], [v(-1500), "1.5"], [90, "2"]],
      lr: r - 28, ls: 12,
      cap: ["VERTICAL SPEED"], capY: r * 0.27, capS: 6,
    }),
    text(cx - r * 0.3, cy - r * 0.16, "UP", { size: 8, cls: "tm dim" }),
    text(cx - r * 0.3, cy + r * 0.16, "DN", { size: 8, cls: "tm dim" }),
    needle("vsi", cx, cy, r - 11, v(0)),
    hubCap(cx, cy),
  ].join("");
}

/** Dual-needle engine gauge (left and right engine share one dial). */
function twinGauge(o: {
  cx: number; cy: number; r: number; name: string; min: number; max: number;
  labels: number[]; minor: number; major: number; green: [number, number]; red: number; cap: string[]; vals: [number, number];
}) {
  const { cx, cy, r } = o;
  const v = (x: number) => -135 + ((x - o.min) / (o.max - o.min)) * 270;
  return [
    dial({
      cx, cy, r, minor: o.minor, major: o.major, tick: [6, 11],
      labels: o.labels.map((l) => [v(l), String(l)] as [number, string]),
      lr: r - 23, ls: 11,
      arcs: [[v(o.green[0]), v(o.green[1]), r - 4.5, "s3"]],
      radials: [[v(o.red), r - 17, r - 1, "s3"]],
      cap: o.cap, capY: r * 0.5, capS: 7,
    }),
    text(cx - r * 0.24, cy + r * 0.76, "L", { size: 7.5, cls: "tm dim" }),
    text(cx + r * 0.24, cy + r * 0.76, "R", { size: 7.5, cls: "tm dim" }),
    needle(o.name, cx, cy, r - 13, v(o.vals[1]), "open"),
    needle(o.name, cx, cy, r - 8, v(o.vals[0]), "slim"),
    hubCap(cx, cy, 6),
  ].join("");
}

function smallGauge(cx: number, cy: number, r: number, labels: [number, string][], cap: string, val: number, from = -60, to = 60, twin = false) {
  const parts = [
    dial({ cx, cy: cy, r, from, to, minor: 12, major: 3, tick: [4, 8], labels, lr: r - 15, ls: 8, cap: [cap], capY: r * 0.42, capS: 6.5, skip: [45, 135, 225, 315] }),
  ];
  parts.push(needle(null, cx, cy + r * 0.18, r * 0.86, val, "slim"));
  if (twin) parts.push(needle(null, cx, cy + r * 0.18, r * 0.7, val + 14, "open"));
  parts.push(circle(cx, cy + r * 0.18, 3.5, "f s"));
  return parts.join("");
}

function rmi(cx: number, cy: number, r: number) {
  let t = "", T = "";
  for (let d = 0; d < 360; d += 5) {
    const big = d % 30 === 0;
    const [x0, y0] = polar(cx, cy, r - (big ? 10 : 5), d);
    const [x1, y1] = polar(cx, cy, r - 1, d);
    if (big) T += `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
    else t += `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
  }
  const names = ["N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33"];
  return [
    circle(cx, cy, r + 8, "f s"),
    circle(cx, cy, r + 3, "s1"),
    circle(cx, cy, r, "face s1"),
    path(t, "s1"),
    path(T, "s"),
    ...names.map((nm, i) => {
      const [x, y] = polar(cx, cy, r - 19, i * 30);
      return text(x, y, nm, { size: 9, cls: "tm", a: { transform: `rotate(${i * 30} ${q1(x)} ${q1(y)})` } });
    }),
    // double-bar (VOR) and single-bar (ADF) pointers
    g({ transform: `rotate(52 ${cx} ${cy})` }, path(`M${q1(cx - 3)} ${q1(cy + r - 12)}V${q1(cy - r + 22)}M${q1(cx + 3)} ${q1(cy + r - 12)}V${q1(cy - r + 22)}M${q1(cx - 8)} ${q1(cy - r + 24)}L${q1(cx)} ${q1(cy - r + 10)}L${q1(cx + 8)} ${q1(cy - r + 24)}`, "s")),
    g({ transform: `rotate(-24 ${cx} ${cy})` }, path(`M${q1(cx)} ${q1(cy + r - 14)}V${q1(cy - r + 20)}M${q1(cx - 6)} ${q1(cy - r + 22)}L${q1(cx)} ${q1(cy - r + 12)}L${q1(cx + 6)} ${q1(cy - r + 22)}`, "s1")),
    path(`M${q1(cx)} ${q1(cy - r + 1)}l-5 -7h10z`, "f s"),
    hubCap(cx, cy, 5),
    text(cx, cy + r * 0.36, "RMI", { size: 8, cls: "tm dim" }),
    ...screws(cx, cy, r + 16, [135, 225]),
    cornerKnob(cx, cy, 225, r + 15, 9, "ADF"),
    cornerKnob(cx, cy, 135, r + 15, 9, "VOR"),
  ].join("");
}

function clock(cx: number, cy: number, r: number) {
  return [
    dial({
      cx, cy, r, from: 0, to: 360, minor: 60, major: 5, tick: [4, 9],
      labels: [12, 3, 6, 9].map((h) => [h * 30, String(h)] as [number, string]), lr: r - 18, ls: 11,
      cap: ["CHRONO"], capY: r * 0.3, capS: 7, skip: [45, 315],
    }),
    needle(null, cx, cy, r * 0.52, 304, "broad"),
    needle(null, cx, cy, r * 0.82, 62, "slim"),
    g({ transform: `rotate(200 ${cx} ${cy})` }, line(cx, cy + 10, cx, cy - r + 6, "s1")),
    hubCap(cx, cy, 4.5),
    circle(...polar(cx, cy, r + 15, 315), 6, "f s"),
    circle(...polar(cx, cy, r + 15, 45), 6, "f s"),
  ].join("");
}

// ---------------------------------------------------------------------------------------------
// centre stack
// ---------------------------------------------------------------------------------------------

const MX = 1326, MW = 180;

function mfd() {
  const x = MX, y = 652, w = MW, h = 122;
  const extra = [
    // the kit's nd() prints jet speeds — cover them with piston-twin numbers
    rect(x + 4, y + 18, 66, 18, "scr"),
    rect(x + w - 74, y + 18, 70, 18, "scr"),
    text(x + 10, y + 27, "GS 214", { size: 11, anchor: "start", cls: "tm" }),
    text(x + w - 10, y + 27, "TAS 222", { size: 11, anchor: "end", cls: "tm" }),
    path(`M${x} ${y + 14}H${x + w}`, "s1"),
    text(x + 7, y + 7, "MAP", { size: 8.5, anchor: "start", cls: "tm" }),
    text(x + w - 7, y + 7, "KJAX → KTPA", { size: 8, anchor: "end", cls: "tm dim" }),
    text(x + w * 0.8, y + h * 0.52, "CRG", { size: 7.5, cls: "tm dim" }),
    path(dot(x + w * 0.22, y + h * 0.6, 8) + dot(x + w * 0.22, y + h * 0.6, 2.5), "s1 dim"),
    text(x + w * 0.22, y + h * 0.6 + 15, "NIP", { size: 7, cls: "tm dim" }),
    path(`M${x + 6} ${y + h - 6}h20M${x + 6} ${y + h - 9}v6M${x + 26} ${y + h - 9}v6`, "s1"),
    text(x + 16, y + h - 15, "10", { size: 7, cls: "tm dim" }),
  ].join("");
  return [
    rect(x - 16, y - 16, w + 32, h + 48, "f s", 10),
    display(x, y, w, h, nd(x, y + 12, w, h - 12) + extra),
    knob(x + 6, y + h + 20, 8, -40),
    knob(x + w - 8, y + h + 20, 10, 30),
    circle(x + w - 8, y + h + 20, 5, "s1"),
    text(x + 36, y + h + 21, "COM", { size: 7, cls: "tm dim" }),
    text(x + w - 40, y + h + 21, "CRSR", { size: 7, cls: "tm dim" }),
  ].join("");
}

/** Twin engine monitor: six EGT bars + CHT ticks per engine. */
function engineMonitor() {
  const x = MX, y = 822, w = MW, h = 48;
  const parts: string[] = [];
  const egt = [0.78, 0.86, 0.74, 0.9, 0.8, 0.76, 0.8, 0.74, 0.88, 0.79, 0.84, 0.77];
  const cht = [0.5, 0.6, 0.48, 0.64, 0.56, 0.5, 0.55, 0.5, 0.62, 0.54, 0.58, 0.52];
  let bars = "", marks = "";
  for (let e = 0; e < 2; e++) {
    const x0 = x + 24 + e * 88;
    for (let c = 0; c < 6; c++) {
      const bx = x0 + c * 10.5, base = y + h - 6, top = base - (h - 12) * egt[e * 6 + c];
      bars += `M${q1(bx)} ${q1(base)}V${q1(top)}h6V${q1(base)}`;
      marks += `M${q1(bx - 1.5)} ${q1(base - (h - 12) * cht[e * 6 + c])}h9`;
    }
    parts.push(text(x0 - 11, y + h / 2, e ? "R" : "L", { size: 8.5, cls: "tm" }));
  }
  parts.push(path(bars, "s1"), path(marks, "s"));
  return [rect(x - 10, y - 10, w + 20, h + 20, "f s", 6), display(x, y, w, h, parts.join(""))].join("");
}

function annunciatorStrip() {
  const cx = 1268, w = 46, h = 20, gap = 4;
  const x0 = cx - (6 * w + 5 * gap) / 2;
  const rows: [string, "caution" | "warning" | undefined][][] = [
    [["L ALT", "caution"], ["L FUEL", "caution"], ["L VAC", "caution"], ["R VAC", "caution"], ["R FUEL", "caution"], ["R ALT", "caution"]],
    [["DOOR", "warning"], ["CABIN", "warning"], ["HEATER", "caution"], ["DE-ICE", undefined], ["BATT", "caution"], ["WSHLD", undefined]],
  ];
  const parts = [rect(x0 - 40, 551, 6 * w + 5 * gap + 80, 60, "f s", 8), rect(x0 - 34, 556, 6 * w + 5 * gap + 68, 50, "s1", 6)];
  rows.forEach((row, j) => row.forEach(([l, light], i) => parts.push(annunciator(x0 + i * (w + gap), 559 + j * (h + 4), w, h, l, light))));
  parts.push(circle(x0 - 20, 581, 8, "f s"), circle(x0 - 20, 581, 4, "s1"), text(x0 - 20, 563, "TEST", { size: 6.5, cls: "tm dim" }));
  parts.push(circle(x0 + 6 * w + 5 * gap + 20, 581, 8, "f s"), line(x0 + 6 * w + 5 * gap + 20, 581, x0 + 6 * w + 5 * gap + 25, 575, "s"), text(x0 + 6 * w + 5 * gap + 20, 563, "DIM", { size: 6.5, cls: "tm dim" }));
  return parts.join("");
}

// ---------------------------------------------------------------------------------------------
// power quadrant + pedestal
// ---------------------------------------------------------------------------------------------

/** Point pulled toward the vanishing point by k (0 = in place) — for faces receding from view. */
const recede = (p: Pt, k: number): Pt => [p[0] + (VP[0] - p[0]) * k, p[1] + (VP[1] - p[1]) * k];

function scallop(cx: number, cy: number, r: number, n = 12) {
  const pts: Pt[] = [];
  for (let i = 0; i < n * 4; i++) {
    const a = (i / (n * 4)) * Math.PI * 2;
    const rr = r * (1 - 0.11 * Math.pow(Math.abs(Math.sin((a * n) / 2)), 1.4));
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return smoothPath(pts, true);
}

function crenel(cx: number, cy: number, r: number, n = 10) {
  let d = "";
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 0.5) / n) * Math.PI * 2, a2 = ((i + 1) / n) * Math.PI * 2;
    const P = (a: number, rr: number) => `${q1(cx + Math.cos(a) * rr)} ${q1(cy + Math.sin(a) * rr)}`;
    d += `${i ? "L" : "M"}${P(a0, r)}L${P(a1, r)}L${P(a1, r * 0.82)}L${P(a2, r * 0.82)}`;
  }
  return d + "Z";
}

function quadrant() {
  const parts: string[] = [];
  const x0 = 1330, x1 = 1510, top = 906, bot = 990, k = 0.045;
  // housing: front face, top face and left cheek receding toward the panel
  const tl = recede([x0, top], k), tr = recede([x1, top], k), bl = recede([x0, bot], k);
  parts.push(path(`M${x0} ${top}L${q1(tl[0])} ${q1(tl[1])}L${q1(tr[0])} ${q1(tr[1])}L${x1} ${top}Z`, "f s"));
  parts.push(path(`M${x0} ${top}L${q1(tl[0])} ${q1(tl[1])}L${q1(bl[0])} ${q1(bl[1])}L${x0} ${bot}Z`, "f s"));
  parts.push(rect(x0, top, x1 - x0, bot - top, "f s", 3));
  parts.push(rect(x0 + 5, top + 5, x1 - x0 - 10, bot - top - 10, "s1", 2));
  // pedestal below, with its own receding cheek
  const pb = recede([x0, 1080], k);
  parts.push(path(`M${x0} ${bot}L${q1(bl[0])} ${q1(bl[1])}L${q1(pb[0])} ${q1(pb[1])}L${x0} 1080Z`, "f s"));
  parts.push(path(`M${x0} ${bot}H${x1}V1080H${x0}Z`, "f s"));
  // gate labels and slots
  const xs = [1350, 1376, 1410, 1436, 1470, 1496];
  const pos = [0.22, 0.24, 0.16, 0.16, 0.36, 0.38];
  parts.push(text(1363, top + 13, "THROTTLE", { size: 6.5, cls: "tm dim" }));
  parts.push(text(1423, top + 13, "PROP", { size: 6.5, cls: "tm dim" }));
  parts.push(text(1483, top + 13, "MIXTURE", { size: 6.5, cls: "tm dim" }));
  let slots = "", ticks = "";
  for (const x of xs) slots += `M${x - 2.5} ${top + 22}V${bot - 10}M${x + 2.5} ${top + 22}V${bot - 10}M${x - 2.5} ${bot - 10}h5M${x - 2.5} ${top + 22}h5`;
  for (let i = 0; i <= 5; i++) {
    const y = top + 24 + i * 11;
    ticks += `M${x0 + 8} ${y}h5M${x1 - 13} ${y}h5`;
  }
  parts.push(path(slots, "s1"), path(ticks, "s1"));
  // levers protrude toward the pilot: knob sits below/right of its slot (perspective)
  xs.forEach((x, i) => {
    const sy = top + 24 + (bot - top - 36) * pos[i];
    const kx = x + (x - VP[0]) * 0.022, ky = sy + 34;
    parts.push(path(`M${x - 2.6} ${q1(sy)}L${q1(kx - 3.4)} ${q1(ky)}M${x + 2.6} ${q1(sy)}L${q1(kx + 3.4)} ${q1(ky)}`, "s"));
    parts.push(rect(x - 4.5, sy - 3, 9, 6, "f s1", 1.5));
    if (i < 2) {
      parts.push(rect(kx - 13.5, ky - 10, 27, 20, "f s", 5), path(`M${q1(kx - 8.5)} ${q1(ky - 3)}H${q1(kx + 8.5)}M${q1(kx - 8.5)} ${q1(ky + 3)}H${q1(kx + 8.5)}`, "s1"));
    } else if (i < 4) {
      parts.push(path(scallop(kx, ky, 13.5), "f s"), circle(kx, ky, 5, "s1"));
    } else {
      parts.push(path(crenel(kx, ky, 13.5), "f s"), circle(kx, ky, 5, "s1"));
    }
  });
  // pedestal front: cowl flaps, friction lock, rudder + aileron trim
  parts.push(text(1366, 1004, "COWL FLAPS", { size: 6.5, cls: "tm dim" }));
  parts.push(switchRow(1352, 1022, ["L", "R"], 28, [true, true]));
  parts.push(knob(1490, 1022, 9, 60), text(1490, 1040, "FRICTION", { size: 6, cls: "tm dim" }));
  parts.push(el("ellipse", { cx: 1428, cy: 1066, rx: 30, ry: 9, class: "f s" }));
  let rk = "";
  for (let i = -5; i <= 5; i++) rk += `M${1428 + i * 5} 1059v14`;
  parts.push(path(rk, "s1"), text(1428, 1048, "RUDDER TRIM", { size: 6, cls: "tm dim" }));
  // elevator trim wheel on the left cheek (seen edge-on) + its scale
  const wc = recede([x0, 1032], k * 0.5);
  let kn = "";
  for (let y = 980; y <= 1076; y += 5) kn += `M${q1(wc[0] - 6)} ${y}h12`;
  parts.push(rect(wc[0] - 8, 972, 16, 112, "f s", 8), path(kn, "s1"));
  parts.push(text(wc[0], 962, "TRIM", { size: 6, cls: "tm dim" }));
  parts.push(path(`M${q1(wc[0] - 15)} 984V1070M${q1(wc[0] - 18)} 984h3M${q1(wc[0] - 18)} 1006h3M${q1(wc[0] - 18)} 1027h3M${q1(wc[0] - 18)} 1048h3M${q1(wc[0] - 18)} 1070h3`, "s1"));
  parts.push(path(`M${q1(wc[0] - 12)} 1021l-5 4l5 4z`, "f s1"));
  return parts.join("");
}

/** Landing-gear switch (wheel-shaped knob) with the three gear-down lights. */
function gearSwitch(x: number, y: number) {
  return [
    rect(x - 26, y - 58, 52, 120, "f s", 6),
    text(x, y - 48, "GEAR", { size: 7.5, cls: "tm dim" }),
    path(dot(x - 13, y - 32, 5.5) + dot(x, y - 32, 5.5) + dot(x + 13, y - 32, 5.5), "s"),
    rect(x - 7, y - 16, 14, 56, "s1", 7),
    path(`M${x - 3} ${y + 22}V${y - 2}M${x + 3} ${y + 22}V${y - 2}`, "s"),
    circle(x, y - 4, 11, "f s"),
    circle(x, y - 4, 6.5, "s1"),
    text(x, y + 48, "DN", { size: 6.5, cls: "tm dim" }),
  ].join("");
}

/** Flap selector with an airfoil-shaped knob and detents. */
function flapSelector(x: number, y: number) {
  return [
    rect(x - 22, y - 50, 44, 104, "f s", 6),
    text(x, y - 40, "FLAPS", { size: 7, cls: "tm dim" }),
    path(`M${x - 2.5} ${y - 28}V${y + 40}M${x + 2.5} ${y - 28}V${y + 40}`, "s1"),
    path(`M${x - 14} ${y - 24}h6M${x - 14} ${y + 6}h6M${x - 14} ${y + 36}h6`, "s1"),
    text(x + 13, y - 24, "0", { size: 6.5, cls: "tm dim" }),
    text(x + 13, y + 6, "15", { size: 6.5, cls: "tm dim" }),
    text(x + 13, y + 36, "45", { size: 6.5, cls: "tm dim" }),
    path(`M${x - 15} ${y - 22}C${x - 13} ${y - 31} ${x + 6} ${y - 31} ${x + 15} ${y - 24}C${x + 6} ${y - 18} ${x - 12} ${y - 15} ${x - 15} ${y - 22}Z`, "f s"),
  ].join("");
}

/** Cabin pressurisation controller: cabin-altitude dial, rate knob, dump switch. */
function pressController(cx: number, cy: number) {
  const r = 30;
  let t = "";
  for (let i = 0; i <= 20; i++) {
    const d = -140 + (280 * i) / 20;
    const [x0, y0] = polar(cx, cy, r - (i % 5 === 0 ? 9 : 5), d);
    const [x1, y1] = polar(cx, cy, r - 2, d);
    t += `M${q1(x0)} ${q1(y0)}L${q1(x1)} ${q1(y1)}`;
  }
  return [
    rect(cx - 46, cy - 62, 92, 150, "f s", 8),
    rect(cx - 41, cy - 57, 82, 140, "s1", 6),
    text(cx, cy - 46, "CABIN PRESS", { size: 6.5, cls: "tm dim" }),
    circle(cx, cy, r + 6, "f s"),
    circle(cx, cy, r, "face s1"),
    path(t, "s1"),
    ...([[-140, "0"], [0, "8"], [140, "16"]] as [number, string][]).map(([d, l]) => text(...polar(cx, cy, r - 16, d), l, { size: 7.5, cls: "tm" })),
    needle(null, cx, cy, r - 5, 34, "slim"),
    hubCap(cx, cy, 4.5),
    knob(cx - 18, cy + 56, 10, 40),
    text(cx - 18, cy + 74, "RATE", { size: 6, cls: "tm dim" }),
    rect(cx + 10, cy + 44, 16, 24, "s1", 3),
    line(cx + 18, cy + 56, cx + 23, cy + 47, "s"),
    text(cx + 18, cy + 76, "DUMP", { size: 6, cls: "tm dim" }),
  ].join("");
}

// ---------------------------------------------------------------------------------------------
// switches, breakers, sidewalls
// ---------------------------------------------------------------------------------------------

function switchRow(x: number, y: number, labels: string[], gap = 40, up: boolean[] = [], ls = 7) {
  let bases = "", bats = "", tips = "";
  const parts: string[] = [];
  labels.forEach((l, i) => {
    const cx = x + i * gap;
    bases += `M${q1(cx - 9)} ${y}h18v26h-18z`;
    const on = up[i] ?? i % 3 !== 1;
    const ty = on ? y + 3 : y + 23;
    bats += `M${q1(cx)} ${y + 13}L${q1(cx)} ${ty}`;
    tips += dot(cx, ty, 3);
    if (l) parts.push(text(cx, y - 9, l, { size: ls, cls: "tm dim" }));
  });
  parts.push(path(bases, "s1"), path(bats, "s"), path(tips, "f s1"));
  return parts.join("");
}

/** Lines on the side walls converge on the vanishing point straight ahead. */
function wallY(x: number, yAtEdge: number, edgeX: number) {
  return VP[1] + ((yAtEdge - VP[1]) * (VP[0] - x)) / (VP[0] - edgeX);
}

function breakerPanel() {
  const parts: string[] = [];
  const xL = 20, xR = 214;
  const top = (x: number) => wallY(x, 760, xL), bot = (x: number) => wallY(x, 1010, xL);
  parts.push(path(`M${xL} ${q1(top(xL))}L${xR} ${q1(top(xR))}L${xR} ${q1(bot(xR))}L${xL} ${q1(bot(xL))}Z`, "f s"));
  parts.push(path(`M${xL + 6} ${q1(top(xL + 6) + 6)}L${xR - 6} ${q1(top(xR - 6) + 6)}L${xR - 6} ${q1(bot(xR - 6) - 6)}L${xL + 6} ${q1(bot(xL + 6) - 6)}Z`, "s1"));
  parts.push(text(xL + 14, top(xL) + 18, "CIRCUIT BREAKERS", { size: 7, anchor: "start", cls: "tm dim" }));
  for (let row = 0; row < 4; row++) {
    let d = "";
    for (let c = 0; c < 6; c++) {
      const x = xL + 24 + c * 30;
      const f = (VP[0] - x) / (VP[0] - xL);
      const y = top(x) + (bot(x) - top(x)) * (0.28 + row * 0.19);
      d += dot(x, y, 7 * f) + dot(x, y, 3 * f);
    }
    parts.push(path(d, "s1"));
  }
  return parts.join("");
}

function sidewalls() {
  const parts: string[] = [];
  parts.push(path(`M0 ${q1(wallY(0, 724, 0))}L${PL} ${q1(wallY(PL, 724, 0))}`, "s1"));
  parts.push(path(`M0 ${q1(wallY(0, 1046, 0))}L${PL} ${q1(wallY(PL, 1046, 0))}`, "s1"));
  parts.push(breakerPanel());
  parts.push(path(`M1920 ${q1(wallY(1920, 724, 1920))}L${PR} ${q1(wallY(PR, 724, 1920))}`, "s1"));
  parts.push(el("ellipse", { cx: 1862, cy: 800, rx: 28, ry: 32, class: "f s" }), el("ellipse", { cx: 1862, cy: 800, rx: 17, ry: 20, class: "s1" }));
  let grill = "";
  for (let i = -2; i <= 2; i++) grill += `M${1862 + i * 6} 785v30`;
  parts.push(path(grill, "s1"), text(1862, 846, "CABIN AIR", { size: 7, cls: "tm dim" }));
  return parts.join("");
}

// ---------------------------------------------------------------------------------------------
// yokes
// ---------------------------------------------------------------------------------------------

function yokeShaft(cx: number, cy: number, s: number) {
  return [
    rect(cx - 34 * s, cy - 76 * s, 68 * s, 24 * s, "f s1", 6 * s),
    rect(cx - 12 * s, cy - 62 * s, 24 * s, 42 * s, "f s"),
    el("ellipse", { cx: q1(cx), cy: q1(cy - 62 * s), rx: q1(18 * s), ry: q1(5.5 * s), class: "f s" }),
    path(`M${q1(cx - 12 * s)} ${q1(cy - 44 * s)}h${q1(24 * s)}M${q1(cx - 12 * s)} ${q1(cy - 36 * s)}h${q1(24 * s)}`, "s1"),
  ].join("");
}

/** Cessna-style twin-horn yoke; the whole wheel rotates about its hub (data-part="yoke"). */
function cessnaYoke(cx: number, cy: number, s: number, weight = "s3") {
  const half: Pt[] = [
    [0, 40], [-60, 37], [-118, 32], [-156, 23], [-176, 5], [-184, -24], [-185, -56], [-178, -77], [-163, -85], [-148, -78], [-143, -56], [-141, -27], [-131, -7], [-104, 1], [-64, -2], [0, -5],
  ];
  const right = half.slice(1, -1).map(([x, y]) => [-x, y] as Pt).reverse();
  const outline = half.concat(right).map(([x, y]) => [cx + x * s, cy + y * s] as Pt);
  const P = (x: number, y: number): string => `${q1(cx + x * s)} ${q1(cy + y * s)}`;
  let grooves = "";
  for (const sx of [-1, 1]) for (const y of [-64, -50, -36]) grooves += `M${P(sx * 143, y)}Q${P(sx * 137.5, y + 7)} ${P(sx * 142, y + 14)}`;
  return g(
    { "data-part": "yoke", "data-cx": q1(cx), "data-cy": q1(cy) },
    path(smoothPath(outline, true, 0.55), `f ${weight}`),
    path(`M${P(-163, -78)}C${P(-176, -52)} ${P(-176, -6)} ${P(-148, 16)}M${P(163, -78)}C${P(176, -52)} ${P(176, -6)} ${P(148, 16)}`, "s1"),
    path(grooves, "s1"),
    path(`M${P(-100, 12)}Q${P(-60, 22)} ${P(-40, 22)}M${P(100, 12)}Q${P(60, 22)} ${P(40, 22)}`, "s1"),
    rect(cx - 58 * s, cy - 24 * s, 116 * s, 52 * s, "f s", 16 * s),
    rect(cx - 49 * s, cy - 16 * s, 98 * s, 36 * s, "s1", 10 * s),
    text(cx, cy + 2 * s, "421", { size: 13 * s, cls: "tm dim" }),
    // electric trim rocker + AP disconnect on the left horn, PTT on the right
    rect(cx - 171 * s, cy - 92 * s, 16 * s, 8 * s, "f s1", 2 * s),
    line(cx - 163 * s, cy - 92 * s, cx - 163 * s, cy - 84 * s, "s1"),
    circle(cx - 152 * s, cy - 44 * s, 4.2 * s, "f s1"),
    circle(cx + 152 * s, cy - 44 * s, 4.2 * s, "f s1"),
  );
}

// ---------------------------------------------------------------------------------------------
// the cockpit
// ---------------------------------------------------------------------------------------------

export function c421(): CockpitArt {
  R = rng(421);
  const holes = [sideL(), paneL(), paneR(), mirror(sideL())];
  const parts: string[] = [];

  // seen through the side windows (drawn first; the frame masks them)
  parts.push(nacelle(false, "l"), nacelle(true, "r"));

  // airframe: one opaque sheet with the windows cut out
  parts.push(path("M0 0H1920V1080H0Z" + holes.map((h) => pd(h, true)).join(""), "f s", { "fill-rule": "evenodd" }));
  for (const h of holes) parts.push(path(pd(offset(h, 8), true), "s1"));
  // rivets around the frame (not on the post / glareshield)
  let rv = "";
  const placed: Pt[] = [];
  for (const h of holes) {
    for (const [x, y] of along(offset(h, 21), 30)) {
      if (x < 4 || x > 1916 || y < 4 || y > 700) continue;
      if (y > WS(x) - 28 && x > 200 && x < 1760) continue;
      if (x > 1236 && x < 1346 && y > 60) continue;
      if (placed.some(([px, py]) => Math.hypot(px - x, py - y) < 16)) continue;
      placed.push([x, y]);
      rv += dot(x, y, 1.7);
    }
  }
  parts.push(path(rv, "s1"));
  // centre post: seam and a single rivet row
  parts.push(path(`M1307 62L1274 556`, "s1"));
  let pr = "";
  for (let t = 0.12; t < 0.95; t += 0.07) pr += dot(1307 + (1274 - 1307) * t + 7, 62 + (556 - 62) * t, 1.5);
  parts.push(path(pr, "s1"));
  // header trim line
  parts.push(path(`M300 18C700 6 1100 4 1700 22`, "s1 dim"));

  // wet compass hung from the header on the centre post
  {
    const cx = 1307, y0 = 30;
    let tk = "";
    for (let i = -6; i <= 6; i++) tk += `M${cx + i * 4} ${y0 + 30}v${i % 3 === 0 ? -7 : -4}`;
    parts.push(
      path(`M${cx - 12} 0V${y0}M${cx + 12} 0V${y0}`, "s1"),
      rect(cx - 42, y0, 84, 58, "f s", 12),
      rect(cx - 35, y0 + 7, 70, 44, "s1", 8),
      rect(cx - 28, y0 + 12, 56, 24, "scr s1", 4),
      path(tk, "s1"),
      text(cx - 12, y0 + 18, "6", { size: 8, cls: "tm" }),
      text(cx, y0 + 18, "E", { size: 9, cls: "tm" }),
      text(cx + 12, y0 + 18, "12", { size: 8, cls: "tm" }),
      line(cx, y0 + 10, cx, y0 + 38, "s"),
      path(dot(cx - 15, y0 + 44, 2.4) + dot(cx + 15, y0 + 44, 2.4), "s1"),
      rect(cx + 48, y0 + 8, 34, 26, "f s1", 3),
      path(`M${cx + 52} ${y0 + 16}h26M${cx + 52} ${y0 + 22}h26M${cx + 52} ${y0 + 28}h26M${cx + 65} ${y0 + 12}v20`, "s1 dim"),
    );
  }

  // glareshield: lip, underside, stitching, defrost grilles, annunciator strip on the centreline
  {
    const lip = new Pen([PL, LIP(PL)]).f(LIP, PR, 60).pts;
    parts.push(path(pd(lip), "s3"));
    parts.push(path(pd(lip.map(([x, y]) => [x, y + 9] as Pt)), "s1"));
    for (const [x0, x1] of [[300, 1080], [1458, 1690]]) {
      const crown = new Pen([x0, (WS(x0) + LIP(x0)) / 2 - 6]).f((x) => (WS(x) + LIP(x)) / 2 - 6, x1, 40).pts;
      parts.push(path(pd(crown), "s1 dim"));
    }
    let st = "";
    for (let x = PL + 18; x < PR - 24; x += 13) {
      if (x > 1084 && x < 1452) continue;
      st += `M${q1(x)} ${q1(LIP(x) - 9)}L${q1(x + 6)} ${q1(LIP(x + 6) - 9)}`;
    }
    parts.push(path(st, "s1"));
    for (const [x0, x1] of [[330, 1050], [1480, 1660]]) {
      let d = "";
      for (let x = x0; x <= x1; x += 8) d += `M${x} ${q1(WS(x) + 8)}v7`;
      parts.push(path(d, "s1 dim"));
    }
    parts.push(annunciatorStrip());
  }

  // panel structure
  parts.push(
    line(PL, LIP(PL) + 10, PL, 1080, "s"),
    line(PR, LIP(PR) + 10, PR, 1080, "s"),
    line(1163, LIP(1163) + 10, 1163, 1080, "s1"),
    line(1530, LIP(1530) + 10, 1530, 1080, "s1"),
    line(PL, 962, 1163, 962, "s1"),
  );
  {
    let ps = "";
    for (const [x, y] of [[PL + 12, 662], [PL + 12, 950], [1151, 640], [1175, 640], [1518, 648], [1542, 648], [PR - 12, 668], [PL + 12, 976], [1151, 976], [PR - 12, 1066]] as Pt[]) ps += dot(x, y, 3.2);
    parts.push(path(ps, "s1"));
  }

  // left end of the panel: Hobbs, ice protection, alternate air / park brake
  parts.push(
    rect(258, 664, 92, 24, "f s1", 3),
    text(304, 676, "4821.6", { size: 10, cls: "tm" }),
    text(304, 698, "HOBBS", { size: 6.5, cls: "tm dim" }),
    rect(256, 716, 96, 190, "f s1", 6),
    text(304, 730, "ICE PROTECTION", { size: 6.5, cls: "tm dim" }),
    switchRow(276, 758, ["PROP", "SURF", "WSHLD"], 28, [true, false, true], 6),
    switchRow(276, 816, ["PITOT", "STALL", "LIGHT"], 28, [true, true, false], 6),
    switchRow(276, 874, ["L HT", "R HT", "FUEL"], 28, [true, true, true], 6),
  );
  for (const [y, l] of [[934, "ALT AIR"]] as [number, string][]) {
    parts.push(rect(286, y - 9, 36, 18, "f s", 9), line(296, y, 312, y, "s1"), text(304, y + 17, l, { size: 6.5, cls: "tm dim" }));
  }

  // far-left column + pilot's left column
  parts.push(smallGauge(412, 690, 32, [[-60, "3"], [0, "4.5"], [60, "6"]], "GYRO", -18));
  parts.push(smallGauge(412, 790, 32, [[-60, "E"], [0, "½"], [60, "F"]], "FUEL L·R", 32, -60, 60, true));
  parts.push(smallGauge(412, 890, 32, [[-60, "-40"], [0, "0"], [60, "+40"]], "OAT °C", -12));
  parts.push(rmi(556, 704, 58), clock(556, 872, 46));

  // six-pack
  const C1 = 724, C2 = 900, C3 = 1076, R1 = 704, R2 = 872, GR = 70;
  parts.push(asi(C1, R1, GR), adi(C2, R1, GR), altimeter(C3, R1, GR));
  parts.push(turnCoord(C1, R2, GR), hsi(C2, R2, GR), vsiGauge(C3, R2, GR));

  // engine column: dual-needle MAP / RPM / FF
  parts.push(
    text(1232, 634, "L · ENGINE · R", { size: 7, cls: "tm dim" }),
    twinGauge({ cx: 1232, cy: 704, r: 52, name: "man", min: 10, max: 45, labels: [20, 30, 40], minor: 35, major: 5, green: [15, 35], red: 39.5, cap: ["MAN PRESS"], vals: [29.4, 28.4] }),
    twinGauge({ cx: 1232, cy: 862, r: 52, name: "rpm", min: 0, max: 35, labels: [10, 20, 30], minor: 35, major: 5, green: [18, 22.35], red: 22.35, cap: ["RPM X100"], vals: [22, 21.4] }),
    twinGauge({ cx: 1232, cy: 1012, r: 44, name: "ff", min: 0, max: 30, labels: [10, 20], minor: 30, major: 5, green: [4, 24], red: 26, cap: ["FUEL FLOW"], vals: [17, 16.2] }),
  );

  // centre stack
  parts.push(mfd(), engineMonitor());
  parts.push(gearSwitch(1124, 1010));
  parts.push(quadrant());
  parts.push(flapSelector(1560, 1006));

  // copilot side: cabin altitude / differential, cabin rate, pressurisation controller, fuel
  parts.push(
    dial({ cx: 1612, cy: 704, r: 50, from: -150, to: 150, minor: 30, major: 5, tick: [6, 11], labels: [[-75, "10"], [0, "20"], [75, "30"]], lr: 29, ls: 9.5, cap: ["CABIN ALT"], capY: 30, capS: 6.5 }),
    path(arc(1612, 704, 22, -120, 60), "s1"),
    needle(null, 1612, 704, 40, -40, "slim"),
    needle(null, 1612, 704, 26, 30, "open"),
    hubCap(1612, 704, 5),
    dial({ cx: 1612, cy: 852, r: 42, from: -170, to: -10, minor: 20, major: 5, tick: [5, 10], labels: [[-170, "−"], [-90, "0"], [-10, "+"]], lr: 26, ls: 10, cap: ["CABIN", "RATE"], capY: 12, capS: 6.5 }),
    needle(null, 1612, 852, 34, -78, "slim"),
    hubCap(1612, 852, 5),
    pressController(1732, 726),
  );

  // limitation placard
  parts.push(
    rect(1594, 914, 126, 30, "f s1", 3),
    text(1657, 924, "MANEUVERING SPEED 160 KIAS", { size: 5.5, cls: "tm dim" }),
    text(1657, 935, "NORMAL CATEGORY · NO ACROBATICS", { size: 5.5, cls: "tm dim" }),
  );

  // lower pilot panel: ignition / start, electrical, lights
  parts.push(
    text(318, 980, "L ENG", { size: 7, cls: "tm dim" }),
    text(478, 980, "R ENG", { size: 7, cls: "tm dim" }),
    switchRow(292, 1000, ["MAG", "MAG"], 26, [true, true]),
    switchRow(452, 1000, ["MAG", "MAG"], 26, [true, true]),
    circle(370, 1013, 10, "f s"),
    circle(370, 1013, 5, "s1"),
    text(370, 991, "START", { size: 7, cls: "tm dim" }),
    circle(530, 1013, 10, "f s"),
    circle(530, 1013, 5, "s1"),
    text(530, 991, "START", { size: 7, cls: "tm dim" }),
    switchRow(292, 1052, ["BAT", "L ALT", "R ALT", "AVN"], 38, [true, true, true, true]),
    switchRow(470, 1052, ["NAV", "BCN", "STRB", "LDG", "TAXI"], 36, [true, true, true, false, false]),
  );
  parts.push(sidewalls());

  // yokes on top of everything (pilot's in front, copilot's at the right edge)
  parts.push(yokeShaft(900, 1032, 0.92), cessnaYoke(900, 1032, 0.92));
  parts.push(yokeShaft(1800, 1050, 0.78), cessnaYoke(1800, 1050, 0.78, "s"));

  return { id: "c421", front: svg(...parts) };
}
