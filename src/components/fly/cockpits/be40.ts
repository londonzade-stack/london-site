/**
 * Beechjet 400A (Hawker 400XP family) — First Officer's (right-seat) view.
 *
 * Collins Pro Line 4 flight deck: PFD + MFD for each pilot, centre EICAS, flight-guidance panel
 * on the glareshield flanked by MASTER WARNING / MASTER CAUTION push-lights on both sides,
 * pedestal with thrust levers, speed brake, flap lever, pitch-trim wheel and twin FMS CDUs.
 *
 * Drawing model: one-point perspective. Everything facing the pilot (panel, glareshield face,
 * displays) is a flat elevation; surfaces that recede (glareshield top, pedestal, sidewall) run
 * toward the vanishing point VP — the engine's view axis, art x 960 on the y 430 horizon row (the
 * same contract as the c421 and crj cockpits), so the interior and the 3D world converge together.
 * Aircraft centreline on the panel is x = 760; the FO sits on x ≈ 1323, the captain on x ≈ 197.
 * The static readouts show the Wheels Up scene: FL410, 280 KIAS.
 */
import { attitude, circle, display, eicas, el, g, gauge, line, nd, path, pfd, polar, rect, smoothPath, svg, text, type Attrs } from "../art/svg";
import type { CockpitArt } from "../types";

type P = [number, number];
type Quad = [P, P, P, P];
type Map2 = (u: number, v: number) => P;

const f1 = (v: number) => +v.toFixed(1);
const pt = (p: P) => `${f1(p[0])} ${f1(p[1])}`;
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const polyD = (pts: P[], closed = false) => pts.map((p, i) => (i ? "L" : "M") + pt(p)).join("") + (closed ? "Z" : "");

/** World straight-ahead (engine camera axis) on the horizon row. Receding edges converge here. */
const VP: P = [960, 430];
/** Point on the ray from the vanishing point through p, at image row y. */
function toward(p: P, y: number): P {
  const t = (y - VP[1]) / (p[1] - VP[1]);
  return [VP[0] + (p[0] - VP[0]) * t, y];
}

/** Quadratic Bézier sampled into points (gently curved frame edges). */
function qcurve(a: P, c: P, b: P, n = 6): P[] {
  const out: P[] = [];
  for (let i = 0; i <= n; i++) out.push(lerp(lerp(a, c, i / n), lerp(c, b, i / n), i / n));
  return out;
}

/** Polyline/polygon with rounded corners (radius per vertex). Open paths keep sharp ends. */
function roundPath(pts: P[], r: number[] | number, closed = true): string {
  const N = pts.length;
  const R = (i: number) => (typeof r === "number" ? r : r[i] ?? 0);
  let d = "";
  for (let i = 0; i < N; i++) {
    const v = pts[i];
    const ri = !closed && (i === 0 || i === N - 1) ? 0 : R(i);
    if (ri <= 0) {
      d += (d ? "L" : "M") + pt(v);
      continue;
    }
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const la = Math.hypot(a[0] - v[0], a[1] - v[1]), lb = Math.hypot(b[0] - v[0], b[1] - v[1]);
    const p1 = lerp(v, a, Math.min(ri / la, 0.5)), p2 = lerp(v, b, Math.min(ri / lb, 0.5));
    d += (d ? "L" : "M") + pt(p1) + "Q" + pt(v) + " " + pt(p2);
  }
  return d + (closed ? "Z" : "");
}

function intersect(a: P, b: P, c: P, d: P): P | null {
  const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0]);
  if (Math.abs(den) < 1e-6) return null;
  const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/** Offset a convex polygon outward by `dist` (negative = inward). Vertex order is preserved. */
function offsetPoly(pts: P[], dist: number): P[] {
  const N = pts.length;
  let A = 0;
  for (let i = 0; i < N; i++) A += pts[i][0] * pts[(i + 1) % N][1] - pts[(i + 1) % N][0] * pts[i][1];
  const s = A > 0 ? 1 : -1;
  const edges = pts.map((p, i): [P, P] => {
    const q = pts[(i + 1) % N];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = ((q[1] - p[1]) / L) * s * dist, ny = (-(q[0] - p[0]) / L) * s * dist;
    return [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny]];
  });
  return pts.map((_, i) => {
    const e0 = edges[(i - 1 + N) % N], e1 = edges[i];
    return intersect(e0[0], e0[1], e1[0], e1[1]) ?? e1[0];
  });
}

/** Rivet heads every `gap` px along a polyline — one path, many tiny circles. */
function rivets(pts: P[], gap: number, r = 2.1, cls = "s1") {
  let d = "";
  let acc = gap / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (acc <= L) {
      const [x, y] = lerp(a, b, acc / L);
      d += `M${f1(x - r)} ${f1(y)}a${r} ${r} 0 1 0 ${f1(2 * r)} 0a${r} ${r} 0 1 0 ${f1(-2 * r)} 0`;
      acc += gap;
    }
    acc -= L;
  }
  return d ? path(d, cls) : "";
}

/**
 * Explicit dashes along a polyline. Real segments rather than stroke-dasharray, because the
 * engine sets pathLength="1" on every shape (which would turn a dasharray into a solid line).
 */
function dashD(pts: P[], on: number, off: number): string {
  let d = "", phase = 0;
  const period = on + off;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let s = 0;
    while (s < L - 1e-6) {
      const inOn = phase < on;
      const e = Math.min(L, s + (inOn ? on : period) - phase);
      if (inOn) d += `M${pt(lerp(a, b, s / L))}L${pt(lerp(a, b, e / L))}`;
      phase = (phase + e - s) % period;
      s = e;
    }
  }
  return d;
}

/** Bilinear map over a quad given as far-left, far-right, near-right, near-left. */
const qmap = (q: Quad): Map2 => (u, v) => lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v);
const subq = (m: Map2, u0: number, v0: number, u1: number, v1: number): Quad => [m(u0, v0), m(u1, v0), m(u1, v1), m(u0, v1)];
const qrect = (m: Map2, u0: number, v0: number, u1: number, v1: number, cls = "s1", a: Attrs = {}) =>
  path(polyD(subq(m, u0, v0, u1, v1), true), cls, a);

/** Screw head: ring + slot. */
const screw = (x: number, y: number, r = 3.2, deg = 35) => {
  const [x0, y0] = polar(x, y, r * 0.8, deg), [x1, y1] = polar(x, y, r * 0.8, deg + 180);
  return path(`M${f1(x - r)} ${f1(y)}a${r} ${r} 0 1 0 ${f1(2 * r)} 0a${r} ${r} 0 1 0 ${f1(-2 * r)} 0M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}`, "s1");
};

/** Knurled ring: n short radial ticks between r0 and r1, one path. */
function knurl(cx: number, cy: number, r0: number, r1: number, n: number, cls = "s1") {
  let d = "";
  for (let i = 0; i < n; i++) {
    const [a, b] = polar(cx, cy, r0, (360 / n) * i), [c, e] = polar(cx, cy, r1, (360 / n) * i);
    d += `M${f1(a)} ${f1(b)}L${f1(c)} ${f1(e)}`;
  }
  return path(d, cls);
}

/** Dual concentric knob with knurling, pointer and an optional caption. */
function dknob(cx: number, cy: number, r: number, label?: string, ly?: number, deg = -20) {
  const [px, py] = polar(cx, cy, r * 0.55, deg);
  return g(
    {},
    circle(cx, cy, r, "f s"),
    knurl(cx, cy, r * 0.78, r * 0.96, Math.round(r * 1.6)),
    circle(cx, cy, r * 0.58, "f s1"),
    line(cx, cy, px, py, "s"),
    ...(label ? [text(cx, ly ?? cy - r - 8, label, { size: 8, cls: "tm dim" })] : []),
  );
}

/** Square push-button with an annunciator bar over the legend (FGP / DCP style). */
function btn(x: number, y: number, w: number, h: number, label: string, lit = false) {
  return g(
    {},
    rect(x, y, w, h, "f s1", 2.5),
    line(x + w * 0.28, y + 3.6, x + w * 0.72, y + 3.6, lit ? "s" : "s1"),
    text(x + w / 2, y + h / 2 + 2.2, label, { size: Math.min(8.6, h * 0.55), cls: "tm" }),
  );
}

// ── Windscreen ───────────────────────────────────────────────────────────────────────────
// Four-piece screen: captain + FO front panes split by a raked centre post (leans left as it
// rises, because we sit right of it), the right A-pillar (leans right), the FO's side pane and
// a sliver of the sliding window behind the aft post. Bottoms tuck under the glareshield.
interface Pane { pts: P[]; r: number[] }
const FO_TOP = qcurve([598, 110], [1080, 62], [1560, 48]);
const CAP: Pane = { pts: [[0, 80], [540, 113], [752, 562], [50, 562], [0, 388]], r: [0, 30, 0, 0, 0] };
const FO: Pane = {
  pts: [...FO_TOP, [1424, 562], [810, 562]],
  r: [30, ...FO_TOP.slice(1, -1).map(() => 0), 36, 0, 0],
};
const SIDE: Pane = { pts: [[1664, 42], [1866, 22], [1874, 644], [1514, 566]], r: [30, 22, 22, 14] };
const SLIDE: Pane = { pts: [[1904, 22], [1920, 22], [1920, 658], [1906, 654]], r: [6, 0, 0, 6] };
const PANES = [CAP, FO, SIDE, SLIDE];

const scaleR = (p: Pane, d: number) => p.r.map((r) => (r > 0 ? r + d : 0));

function windscreen() {
  const holes = PANES.map((p) => roundPath(p.pts, p.r)).join("");
  const out: string[] = [path(`M0 0H1920V1080H0Z${holes}`, "f", { "fill-rule": "evenodd" })];

  // molded frame edges: two bevel lines around every opening
  for (const p of PANES) {
    const narrow = p === SLIDE;
    out.push(path(roundPath(offsetPoly(p.pts, 7), scaleR(p, 7)), "s1"));
    if (!narrow) out.push(path(roundPath(offsetPoly(p.pts, 15), scaleR(p, 15)), "s1 dim"));
  }

  // the glass edge itself (only where it can be seen — not along the canvas border)
  const capEdge = [CAP.pts[0], CAP.pts[1], CAP.pts[2]];
  out.push(path(roundPath(capEdge, [0, 30, 0], false), "s"));
  out.push(line(0, 388, 50, 562, "s"));
  const foEdge: P[] = [[810, 562], ...FO_TOP, [1424, 562]];
  out.push(path(roundPath(foEdge, [0, 30, ...FO_TOP.slice(1, -1).map(() => 0), 36, 0], false), "s"));
  out.push(path(roundPath(SIDE.pts, SIDE.r), "s"));
  out.push(path(roundPath([[1920, 22], [1904, 22], [1906, 654], [1920, 654]], [0, 6, 6, 0], false), "s"));

  // rivet rows: top frame, centre post, A-pillar, aft post
  const foOff = offsetPoly(FO.pts, 25);
  out.push(rivets(foOff.slice(0, FO_TOP.length), 30));
  out.push(rivets(offsetPoly(CAP.pts, 25).slice(0, 2), 30));
  const sideOff = offsetPoly(SIDE.pts, 24);
  out.push(rivets([sideOff[0], sideOff[1]], 30));
  out.push(rivets([lerp(CAP.pts[1], FO.pts[0], 0.5), lerp(CAP.pts[2], FO.pts[FO.pts.length - 1], 0.5)], 30, 1.8));
  out.push(rivets([lerp(FO_TOP[FO_TOP.length - 1], SIDE.pts[0], 0.5), lerp([1424, 562], SIDE.pts[3], 0.5)], 30, 1.8));
  out.push(rivets([[1890, 40], [1890, 640]], 30, 1.6));

  // headliner edge: defines the header band above the screen
  out.push(path(polyD(offsetPoly(FO.pts, 44).slice(0, FO_TOP.length)), "s1 dim"), path(polyD(offsetPoly(CAP.pts, 44).slice(0, 2)), "s1 dim"));

  // side-window latch on the aft post
  out.push(rect(1879, 300, 20, 66, "f s", 5), circle(1889, 314, 4, "s1"), line(1889, 324, 1889, 356, "s1"));

  // standby (wet) compass hanging from the top of the centre post
  const cx = 569;
  out.push(
    line(cx, 52, cx, 70, "s"),
    rect(cx - 16, 48, 32, 8, "f s", 2),
    rect(cx - 31, 68, 62, 40, "f s", 9),
    rect(cx - 22, 77, 44, 22, "scr s1", 3),
    text(cx - 12, 88, "33", { size: 8, cls: "tm dim" }),
    text(cx, 88, "N", { size: 10, cls: "tm" }),
    text(cx + 12, 88, "3", { size: 8, cls: "tm dim" }),
    line(cx, 77, cx, 83, "s"),
    screw(cx - 25, 103, 2.2),
    screw(cx + 25, 103, 2.2),
  );
  return out.join("");
}

// ── Glareshield ──────────────────────────────────────────────────────────────────────────
// Far edge meets the windscreen base, then runs out along the side-window sill (the hood tucks
// the glass under, like the front panes) to the sidewall at x 1652; the lip is the near edge;
// the face below carries the flight-guidance panel, the master lights and each pilot's display
// control panel, and hoods the full panel width including the standby column.
const GS_END = 1652;
/** Bottom edge of the FO's side window. */
const sillY = (x: number) => SIDE.pts[3][1] + ((x - SIDE.pts[3][0]) * (SIDE.pts[2][1] - SIDE.pts[3][1])) / (SIDE.pts[2][0] - SIDE.pts[3][0]);
const GS_FAR: P[] = [[0, 559], [380, 551], [760, 547], [1140, 549], [1440, 556], [1516, 562], [1574, sillY(1574) - 4], [GS_END - 8, sillY(GS_END - 8) - 4]];
const LIP: P[] = [[GS_END, 598], [1012, 598], [1004, 592], [516, 592], [508, 598], [0, 600]];
const GS_BOT = 654;
function farY(x: number) {
  for (let i = 0; i < GS_FAR.length - 1; i++) {
    const [x0, y0] = GS_FAR[i], [x1, y1] = GS_FAR[i + 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return GS_FAR[GS_FAR.length - 1][1];
}
const lipY = (x: number) => (x < 512 ? 599 : x < 1008 ? 592 : 598);
/** From a lip point back to the far edge, along the receding direction. */
function recede(x: number): [P, P] {
  const a: P = [x, lipY(x)];
  let e = toward(a, farY(x));
  e = toward(a, farY(e[0]));
  return [a, e];
}

/**
 * Windscreen defog outlet on the hood top: a slim slot in true perspective (8 px deep, so it
 * shears no more than the hood seams do) with a louvre row running spanwise along its middle.
 */
function defogVent(xc: number, half: number) {
  const a0: P = [xc - half, farY(xc - half) + 4], a1: P = [xc + half, farY(xc + half) + 4];
  const b0 = toward(a0, a0[1] + 8), b1 = toward(a1, a1[1] + 8);
  return path(roundPath([a0, a1, b1, b0], 2.5), "s1") + path(dashD([lerp(a0, b0, 0.5), lerp(a1, b1, 0.5)], 5, 3), "s1");
}

/** One MASTER WARNING / MASTER CAUTION push-light (same structure as annunciator(), larger legend). */
function masterLamp(x: number, y: number, w: number, h: number, light: "caution" | "warning") {
  return g(
    { "data-light": light },
    rect(x, y, w, h, "f s lamp", 4),
    text(x + w / 2, y + h / 2 - 8, "MASTER", { size: 12.5, cls: "tm lamp-t" }),
    text(x + w / 2, y + h / 2 + 8, light === "warning" ? "WARNING" : "CAUTION", { size: 12.5, cls: "tm lamp-t" }),
  );
}

/** A pair of master lights sharing one housing. */
function masterPair(x: number, y: number, a: "caution" | "warning", b: "caution" | "warning") {
  const w = 92, h = 40, gap = 8;
  return g({}, rect(x - 5, y - 4, 2 * w + gap + 10, h + 8, "f s1", 7), masterLamp(x, y, w, h, a), masterLamp(x + w + gap, y, w, h, b));
}

/** Display control panel (one per pilot): BARO / MINS knobs, format keys, range rocker, dimmer. */
function dcp(x0: number) {
  const out: string[] = [rect(x0, 601, 272, 50, "f s", 5)];
  out.push(dknob(x0 + 26, 633, 12, "BARO", 611), dknob(x0 + 62, 633, 10, "MINS", 611));
  const labels = [["NAV", "BRG1", "BRG2"], ["FRMT", "REF", "TFC"]];
  labels.forEach((row, j) => row.forEach((l, i) => out.push(btn(x0 + 84 + i * 36, 607 + j * 20, 32, 15, l))));
  out.push(
    rect(x0 + 198, 607, 22, 35, "f s1", 4),
    line(x0 + 198, 624.5, x0 + 220, 624.5, "s1"),
    path(`M${x0 + 209} ${611}l-5 7h10z`, "s1"),
    path(`M${x0 + 209} ${638}l-5 -7h10z`, "s1"),
    dknob(x0 + 246, 634, 10, "DIM", 612, 40),
    screw(x0 + 7, 607, 2.2),
    screw(x0 + 265, 645, 2.2),
  );
  return out.join("");
}

/** Pro Line 4 flight guidance panel, centred on the aircraft centreline. */
function fgp() {
  const out: string[] = [rect(512, 600, 496, 51, "f s", 5)];
  const r1 = 607, r2 = 627, bh = 15;
  out.push(btn(520, r1, 24, bh, "FD", true), btn(520, r2, 24, bh, "SBY"));
  out.push(dknob(567, 633, 12, "CRS 1", 611), dknob(604, 633, 12, "HDG", 611, 60));
  [["HDG", "NAV", "APR"], ["BC", "VNAV", "BANK"]].forEach((row, j) => row.forEach((l, i) => out.push(btn(627 + i * 35, j ? r2 : r1, 31, bh, l, !j && i === 1))));
  out.push(btn(737, r1, 46, bh, "AP", true), btn(737, r2, 46, bh, "YD", true));
  out.push(path("M735 611l-5 3.5 5 3.5z", "s1"), path("M785 611l5 3.5-5 3.5z", "s"));
  [["VS", "FLC", "ALT"], ["STBY", "SPD", "ALTS"]].forEach((row, j) => row.forEach((l, i) => out.push(btn(792 + i * 35, j ? r2 : r1, 31, bh, l, !j && i === 2))));
  // pitch wheel
  let ribs = "";
  for (let y = 610; y <= 642; y += 4) ribs += `M904 ${y}H914`;
  out.push(rect(901, 605, 16, 42, "f s1", 5), path(ribs, "s1"), line(901, 626, 917, 626, "s"));
  out.push(dknob(944, 633, 12, "ALT", 611, 30), dknob(981, 633, 12, "CRS 2", 611));
  out.push(screw(518, 606, 2), screw(1002, 606, 2), screw(518, 645, 2), screw(1002, 645, 2));
  return out.join("");
}

/** Outboard end of the FO's glareshield face: annunciator test / dim switches over the standby column. */
function gsEnd() {
  const x0 = 1512, w = 126;
  return [
    rect(x0, 601, w, 50, "f s", 5),
    screw(x0 + 7, 607, 2.2),
    screw(x0 + w - 7, 645, 2.2),
    btn(x0 + 14, 607, 44, 15, "TEST"),
    btn(x0 + 14, 627, 44, 15, "DIM"),
    dknob(x0 + 92, 634, 11, "CKPT", 612, 25),
  ].join("");
}

function glareshield() {
  const out: string[] = [];
  // top surface band (far edge → outboard end at the sidewall → lip)
  const band = smoothPath(GS_FAR) + `Q${GS_END} ${f1(sillY(GS_END) - 3)} ${GS_END} 597` + LIP.map((p) => "L" + pt(p)).join("") + "Z";
  out.push(path(band, "f s"));
  // receding seams on the top surface: hood breaks either side of the FGP, outboard on the
  // captain's side, and over the gap between the FO's DCP and the end panel
  for (const x of [150, 512, 1008, 1506]) {
    const [a, e] = recede(x);
    out.push(line(a[0], a[1], e[0], e[1], "s1 dim"));
  }
  // windscreen defog outlets along the far edge, two per front pane (mirrored about the
  // centreline x 760), each well clear of the seams
  for (const xc of [232, 440, 1080, 1288]) out.push(defogVent(xc, 42));
  // face
  out.push(path(`M${GS_END} 598L1012 598L1004 592L516 592L508 598L0 600V${GS_BOT}H${GS_END}Z`, "f s"));
  out.push(path(polyD(LIP.map(([x, y]): P => [x, y + 5])), "s1"));
  out.push(fgp());
  out.push(masterPair(308, 606, "caution", "warning"), masterPair(1020, 606, "warning", "caution"));
  out.push(dcp(20), dcp(1228), gsEnd());
  return out.join("");
}

// ── Main panel: Pro Line 4 displays ──────────────────────────────────────────────────────
const DY = 672, DH = 250;

/** PFD with an FMA strip, bank scale, pointer readout boxes and labelled tapes. */
function pfdPlus(x: number, y: number, w: number, h: number) {
  const fma = 24, yy = y + fma, hh = h - fma;
  const cx = x + w / 2, cy = yy + hh * 0.46, r = Math.min(w, hh) * 0.32, tapeW = w * 0.16;
  const sx = x + 4, ax = x + w - tapeW - 4; // left edges of the kit's speed and altitude tapes
  // The kit's flat readout boxes are swapped for Pro Line-style pointer boxes below; the altitude
  // box reaches inboard into the ADI so five digits fit (only if the kit markup is as expected).
  const readout = /<rect [^>]*\/><text [^>]*data-readout="(?:ias|alt)"[^>]*>[^<]*<\/text>/g;
  const kit = pfd(x, yy, w, hh);
  const swap = (kit.match(readout) ?? []).length === 2;
  const out: string[] = [swap ? kit.replace(readout, "") : kit];
  out.push(line(x, yy, x + w, yy, "s1"));
  const cells: [number, number, string, string][] = [[0, 0.3, "HDG", "tm"], [0.3, 0.5, "AP", "tm"], [0.5, 0.78, "ALT", "tm"], [0.78, 1, "YD", "tm dim"]];
  for (const [a, b, l, c] of cells) {
    if (a > 0) out.push(line(x + w * a, y + 4, x + w * a, yy - 4, "s1 dim"));
    out.push(text(x + (w * (a + b)) / 2, y + fma / 2 + 1, l, { size: 11, cls: c }));
  }
  // bank scale (fixed) with zero pointer
  const rb = r + 10;
  let d = "";
  for (const deg of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
    const [x0, y0] = polar(cx, cy, rb, deg), [x1, y1] = polar(cx, cy, rb + (Math.abs(deg) % 30 === 0 ? 9 : 5), deg);
    d += `M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}`;
  }
  out.push(path(d, "s1"), path(`M${f1(cx)} ${f1(cy - rb)}l-5 -8h10z`, "s1"));
  // tape numerals (10 kt / 100 ft per tick, every other tick); altitude in hundreds, like the real tape
  const step = (hh * 0.66) / 8, ic = (hh * 0.46 - 24) / step;
  for (let i = 0; i <= 6; i += 2) {
    const ty = yy + 24 + i * step;
    if (Math.abs(ty - cy) < 22) continue;
    out.push(text(sx + (tapeW - 10) / 2, ty, String(280 + Math.round(ic - i) * 10), { size: 9.5, cls: "tm dim" }));
    out.push(text(ax + 10 + (tapeW - 10) / 2, ty, String(410 + Math.round(ic - i)), { size: 9, cls: "tm dim" }));
  }
  out.push(text(x + 24, yy + hh * 0.7 + 25, "M.74", { size: 9, cls: "tm dim" }));
  out.push(text(x + w - 24, yy + hh * 0.7 + 25, "STD", { size: 9, cls: "tm dim" }));
  out.push(text(x + 28, y + h - 12, "FMS1", { size: 9, cls: "tm dim" }), text(x + w - 26, y + h - 12, "RA", { size: 9, cls: "tm dim" }));
  if (swap) {
    const sR = sx + tapeW + 2, aR = ax + tapeW + 2, aL = aR - 56, t = cy - 15, b = cy + 15;
    out.push(
      path(`M${f1(sx - 2)} ${f1(t)}H${f1(sR)}V${f1(cy - 6)}L${f1(sR + 6)} ${f1(cy)}L${f1(sR)} ${f1(cy + 6)}V${f1(b)}H${f1(sx - 2)}Z`, "f s"),
      text(sx + tapeW / 2, cy, "280", { size: 15, cls: "tm", a: { "data-readout": "ias" } }),
      path(`M${f1(aR)} ${f1(t)}H${f1(aL)}V${f1(cy - 6)}L${f1(aL - 6)} ${f1(cy)}L${f1(aL)} ${f1(cy + 6)}V${f1(b)}H${f1(aR)}Z`, "f s"),
      text((aL + aR) / 2, cy, "41000", { size: 15, cls: "tm", a: { "data-readout": "alt" } }),
    );
  }
  return out.join("");
}

/** Navigation display with heading numerals, route labels, traffic and weather. */
function ndPlus(x: number, y: number, w: number, h: number) {
  const cx = x + w / 2, cy = y + h * 0.78, r = Math.min(w, h) * 0.62;
  const out: string[] = [nd(x, y, w, h)];
  for (const [deg, l] of [[-60, "02"], [-30, "05"], [0, "08"], [30, "11"], [60, "14"]] as [number, string][]) {
    const [tx, ty] = polar(cx, cy, r - 24, deg);
    out.push(text(tx, ty, l, { size: 11, cls: deg ? "tm dim" : "tm" }));
  }
  out.push(rect(cx - 22, y + 8, 44, 18, "f s1", 2), text(cx, y + 17, "080", { size: 11, cls: "tm" }));
  out.push(path(`M${f1(cx)} ${f1(cy - r - 2)}l-5 -9h10z`, "s"));
  const [rx, ry] = polar(cx, cy, r * 0.5, 54);
  out.push(text(rx + 9, ry, "20", { size: 9, cls: "tm dim" }));
  out.push(text(cx + r * 0.25 + 10, cy - r * 0.55, "CRG", { size: 10, anchor: "start", cls: "tm" }));
  out.push(text(cx + r * 0.1 + 12, cy - r * 0.86, "OMN", { size: 10, anchor: "start", cls: "tm dim" }));
  // traffic: two TCAS diamonds with relative altitude tags
  for (const [dx, dy, tag] of [[-0.14, 0.42, "+12"], [0.6, 0.56, "-08"]] as [number, number, string][]) {
    const px = cx + r * dx, py = cy - r * dy;
    out.push(path(`M${f1(px)} ${f1(py - 6)}l6 6-6 6-6-6z`, "s1"), text(px, py - 13, tag, { size: 8.5, cls: "tm dim" }));
  }
  // weather returns: short dashed arcs low on the left
  for (const [rr, a0, a1] of [[0.56, -60, -44], [0.62, -62, -42], [0.68, -58, -46]] as [number, number, number][]) {
    const pts: P[] = [];
    for (let i = 0; i <= 10; i++) pts.push(polar(cx, cy, r * rr, a0 + ((a1 - a0) * i) / 10));
    out.push(path(dashD(pts, 2.5, 4), "s1 dim"));
  }
  // corner legends sit well inboard: the yoke horns rise past both lower corners
  out.push(text(x + 50, y + h - 12, "FMS1", { size: 9, cls: "tm dim" }), text(x + w - 48, y + h - 12, "TFC", { size: 9, cls: "tm dim" }));
  return out.join("");
}

/** Engine indication + crew alerting: kit EICAS plus digital readouts, redlines and a table. */
function eicasPlus(x: number, y: number, w: number, h: number) {
  const out: string[] = [eicas(x, y, w, h, 2)];
  const cxs = [x + w * 0.25, x + w * 0.75], r = Math.min(w / 2, h) * 0.17;
  const vals = [["92.4", "92.6"], ["702", "698"]];
  let ticks = "";
  [0, 1].forEach((k) => {
    const cy = y + h * (0.2 + k * 0.28);
    cxs.forEach((cx, e) => {
      out.push(rect(cx - 20, cy + 18, 40, 15, "s1", 2), text(cx, cy + 25.5, vals[k][e], { size: 10.5, cls: "tm" }));
      for (const [deg, l] of [[-120, 4], [90, 7]] as [number, number][]) {
        const [x0, y0] = polar(cx, cy, r - 3, deg), [x1, y1] = polar(cx, cy, r + l, deg);
        ticks += `M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}`;
      }
    });
  });
  out.push(path(ticks, "s1"));
  const rows: [string, string, string][] = [["N2", "96.1", "96.3"], ["FF", "1020", "1010"]];
  rows.forEach(([l, a, b], i) => {
    const ty = y + h * 0.66 + i * 13;
    out.push(text(x + w / 2, ty, l, { size: 9, cls: "tm dim" }), text(cxs[0], ty, a, { size: 9.5, cls: "tm" }), text(cxs[1], ty, b, { size: 9.5, cls: "tm" }));
  });
  out.push(line(x + 8, y + h * 0.66 + 21, x + w - 8, y + h * 0.66 + 21, "s1 dim"));
  return out.join("");
}

const bezelScrews = (x: number, y: number, w: number, h: number) =>
  [screw(x - 5, y - 5, 2), screw(x + w + 5, y - 5, 2), screw(x - 5, y + h + 5, 2), screw(x + w + 5, y + h + 5, 2)].join("");

/**
 * Small round standby gauge. Numerals are hand-placed (gauge() labels sit too deep at this size)
 * and kept few, at angles the Wheels Up needles (static and in flight) never park on.
 */
function stbyGauge(cx: number, cy: number, r: number, needle: string, from: number, to: number, ticks: number, labels: [number, string][], value: number) {
  const out: string[] = [gauge({ cx, cy, r, from, to, ticks, major: 5, needle, value })];
  for (const [deg, l] of labels) {
    const [tx, ty] = polar(cx, cy, r - 18, deg);
    out.push(text(tx, ty, l, { size: 6.5, cls: "tm" }));
  }
  return out.join("");
}

function standby() {
  const cx = 1559;
  return [
    rect(1508, 664, 102, 290, "s1", 8),
    screw(1515, 671, 2), screw(1603, 671, 2), screw(1515, 947, 2), screw(1603, 947, 2),
    // airspeed: engine maps 0–400 kt over −150…150°; 0/200/400 labels, 280 kt parks at 60°
    stbyGauge(cx, 712, 36, "asi", -150, 150, 20, [[-150, "0"], [0, "200"], [150, "400"]], 60),
    attitude(cx, 808, 40),
    // altimeter (100 ft hand): ticks only, so the FL410 needle at 0° never covers a numeral
    stbyGauge(cx, 904, 36, "alt", 0, 360, 50, [], 0),
    // lighting dimmers between the standby column and the sidewall
    ...[700, 760, 820].flatMap((y, i) => [dknob(1630, y, 9, ["PNL", "FLD", "DSP"][i], y - 17, -40 + i * 35)]),
  ].join("");
}

/** Course/heading knobs. */
const chp = (x0: number) =>
  [rect(x0, 942, 100, 46, "f s", 4), dknob(x0 + 28, 972, 11, "CRS", 951), dknob(x0 + 72, 972, 11, "HDG", 951, 50), screw(x0 + 6, 947, 1.8), screw(x0 + 94, 983, 1.8)].join("");

/** Radio tuning unit: small screen + line-select keys. */
function rtu(x0: number, lines: string[]) {
  const out: string[] = [rect(x0, 940, 156, 50, "f s", 4), rect(x0 + 22, 945, 112, 40, "scr s1", 3)];
  lines.forEach((l, i) => out.push(text(x0 + 30, 953 + i * 12, l, { size: 9, anchor: "start", cls: i ? "tm dim" : "tm" })));
  for (let i = 0; i < 3; i++) out.push(rect(x0 + 6, 947 + i * 12, 10, 7, "s1", 1.5), rect(x0 + 140, 947 + i * 12, 10, 7, "s1", 1.5));
  return out.join("");
}

/** Audio control panel: a centred row of volume pots with legends (clear of the yoke horns). */
function audio(x0: number) {
  const out: string[] = [rect(x0, 942, 294, 46, "f s", 4)];
  const legends = ["C1", "C2", "N1", "N2", "ADF", "DME", "MKR", "SPKR", "HDPH", "INT"];
  legends.forEach((l, i) => {
    const x = x0 + 147 + (i - 4.5) * 24;
    out.push(circle(x, 957, 6.5, "f s1"), line(x, 957, x, 951, "s1"), text(x, 975, l, { size: 6.5, cls: "tm dim" }));
  });
  return out.join("");
}

function panel() {
  const out: string[] = [];
  // section seams, knee-panel edges, outboard corner
  out.push(line(632, GS_BOT + 8, 632, 944, "s1"), line(888, GS_BOT + 8, 888, 944, "s1"));
  out.push(path("M882 944V986Q882 998 894 998H1652", "s"), line(894, 1006, 1652, 1006, "s1"));
  out.push(path("M638 944V986Q638 998 626 998H0", "s"), line(626, 1006, 0, 1006, "s1"));
  out.push(line(1652, GS_BOT, 1652, 1080, "s"), line(1644, GS_BOT + 2, 1644, 998, "s1 dim"));
  // displays (captain PFD, captain MFD, EICAS, FO MFD, FO PFD) — mirror-symmetric about x 760
  const D: [number, number, string][] = [[72, 250, "pfd"], [356, 250, "nd"], [650, 220, "eicas"], [914, 250, "nd"], [1198, 250, "pfd"]];
  for (const [x, w, kind] of D) {
    const content = kind === "pfd" ? pfdPlus(x, DY, w, DH) : kind === "nd" ? ndPlus(x, DY, w, DH) : eicasPlus(x, DY, w, DH);
    out.push(display(x, DY, w, DH, content), bezelScrews(x, DY, w, DH));
  }
  out.push(standby());
  // knee strips
  out.push(chp(900), rtu(1010, ["C1 118.300", "N1 113.80", "XPDR 4521"]), audio(1176));
  out.push(chp(520), rtu(354, ["C1 121.900", "N1 114.50", "ADF  350"]), audio(50));
  // chronometer on the FO outboard panel
  out.push(circle(1598, 976, 20, "f s"), rect(1585, 969, 26, 12, "scr s1", 2), text(1598, 975.5, "14:32", { size: 7, cls: "tm" }), circle(1584, 990, 2.5, "s1"), circle(1612, 990, 2.5, "s1"));
  return out.join("");
}

// ── Pedestal ─────────────────────────────────────────────────────────────────────────────
// Top surface recedes toward VP, so from the right of the centreline it shears left as it comes
// aft. Its far edge sits 24 px under the EICAS bezel so every lever handle stays clear of it.
const PED_Y = 956, PED_L = 646, PED_R = 874, PED_NEAR = 1092;

/** One FMS CDU drawn on a perspective quad: screen with text rows, LSKs, function row, keypads. */
function cdu(q: Quad, seed: number) {
  const m = qmap(q);
  const out: string[] = [path(polyD(q, true), "f s"), qrect(m, 0.15, 0.05, 0.85, 0.34, "scr s1")];
  let txt = "";
  for (let i = 0; i < 5; i++) {
    const v = 0.1 + i * 0.053, a = 0.2 + ((seed * 7 + i * 3) % 5) * 0.035, b = 0.8 - ((seed * 3 + i * 5) % 4) * 0.05;
    txt += polyD([m(0.19, v), m(a + 0.12, v)]) + polyD([m(b - 0.1, v), m(0.81, v)]);
  }
  out.push(path(txt, "s1"));
  let lsk = "";
  for (let i = 0; i < 4; i++) {
    const v0 = 0.075 + i * 0.065;
    lsk += polyD(subq(m, 0.035, v0, 0.11, v0 + 0.04), true) + polyD(subq(m, 0.89, v0, 0.965, v0 + 0.04), true);
  }
  out.push(path(lsk, "s1"));
  const row = (u0: number, u1: number, cols: number, v0: number, v1: number) => {
    const w = (u1 - u0) / cols;
    let d = "";
    for (let c = 0; c < cols; c++) d += polyD(subq(m, u0 + c * w + w * 0.1, v0, u0 + (c + 1) * w - w * 0.1, v1), true);
    return path(d, "s1");
  };
  out.push(row(0.05, 0.95, 6, 0.39, 0.45));
  for (let r = 0; r < 4; r++) {
    const v0 = 0.505 + r * 0.115;
    out.push(row(0.05, 0.37, 3, v0, v0 + 0.08), row(0.42, 0.95, 5, v0, v0 + 0.08));
  }
  return out.join("");
}

/** Thrust-lever handle: shaft from the slot plus a grip block with a top face and legend. */
function thrustLever(b: P, rise: number, label: string) {
  const [x, y] = b, hy = y - rise;
  return g(
    {},
    rect(x - 3, hy + 6, 6, rise - 6, "f s1"),
    path(`M${f1(x - 15)} ${f1(hy - 6)}L${f1(x - 12)} ${f1(hy - 12)}H${f1(x + 17)}L${f1(x + 15)} ${f1(hy - 6)}`, "f s1"),
    rect(x - 15, hy - 6, 30, 17, "f s", 5),
    text(x - 3, hy + 2.5, label, { size: 9.5, cls: "tm" }),
    circle(x + 9, hy + 2.5, 2.4, "s1"),
  );
}

function pedestal() {
  const fl: P = [PED_L, PED_Y], fr: P = [PED_R, PED_Y];
  const nl = toward(fl, PED_NEAR), nr = toward(fr, PED_NEAR);
  const M = qmap([fl, fr, nr, nl]);
  const out: string[] = [];
  // right side face (seen from right of the centreline) and the top surface
  out.push(path(polyD([fr, [PED_R, PED_NEAR], nr], true), "f s"));
  out.push(path(polyD([fl, fr, nr, nl], true), "f s"));
  out.push(path(polyD([M(0.025, 0), M(0.025, 1)]) + polyD([M(0.975, 0), M(0.975, 1)]), "s1 dim"));
  // throttle quadrant plate and slots: speed brake, L / R thrust, flaps
  out.push(qrect(M, 0.06, 0.03, 0.94, 0.41, "s1"));
  let slots = "";
  for (const u of [0.17, 0.36, 0.64, 0.84]) slots += polyD(subq(M, u - 0.011, 0.07, u + 0.011, 0.37), true);
  out.push(path(slots, "s1"));
  // detents: ticks cross each slot only; legends sit in the clear gap between the thrust slots
  let det = "";
  const tl: [number, string][] = [[0.09, "TO"], [0.16, "CLB"], [0.23, "CRZ"], [0.31, "IDLE"]];
  for (const [v, l] of tl) {
    det += polyD([M(0.31, v), M(0.41, v)]) + polyD([M(0.59, v), M(0.69, v)]);
    const [x, y] = M(0.5, v);
    out.push(text(x, y, l, { size: 6.5, cls: "tm dim" }));
  }
  const fl2: [number, string][] = [[0.09, "UP"], [0.17, "10"], [0.25, "20"], [0.33, "30"]];
  for (const [v, l] of fl2) {
    det += polyD([M(0.8, v), M(0.88, v)]);
    const [x, y] = M(0.92, v);
    out.push(text(x, y, l, { size: 6.5, cls: "tm dim" }));
  }
  for (const [v, l] of [[0.1, "RET"], [0.33, "EXT"]] as [number, string][]) {
    det += polyD([M(0.14, v), M(0.2, v)]);
    const [x, y] = M(0.09, v);
    out.push(text(x, y, l, { size: 6, cls: "tm dim" }));
  }
  out.push(path(det, "s1 dim"));
  // levers: thrust at the CRZ detent, speed brake retracted, flaps up
  out.push(thrustLever(M(0.36, 0.23), 28, "L"), thrustLever(M(0.64, 0.23), 28, "R"));
  const [sx, sy] = M(0.17, 0.12);
  out.push(
    rect(sx - 2.5, sy - 22, 5, 22, "f s1"),
    path(`M${f1(sx - 15)} ${f1(sy - 27)}L${f1(sx - 12)} ${f1(sy - 32)}H${f1(sx + 16)}L${f1(sx + 14)} ${f1(sy - 27)}`, "f s1"),
    rect(sx - 15, sy - 27, 29, 11, "f s", 4),
    path([-8, -3, 2, 7].map((dx) => `M${f1(sx + dx)} ${f1(sy - 24)}V${f1(sy - 19)}`).join(""), "s1"),
  );
  const [fx, fy] = M(0.84, 0.1);
  const hx = fx, hy = fy - 20;
  out.push(rect(fx - 2.5, hy, 5, 20, "f s1"), path(`M${f1(hx - 15)} ${f1(hy)}Q${f1(hx - 10)} ${f1(hy - 9)} ${f1(hx + 4)} ${f1(hy - 7)}L${f1(hx + 15)} ${f1(hy - 1)}Q${f1(hx + 6)} ${f1(hy + 5)} ${f1(hx - 15)} ${f1(hy)}Z`, "f s"));
  // twin FMS CDUs further aft
  out.push(cdu(subq(M, 0.035, 0.46, 0.485, 1), 1), cdu(subq(M, 0.515, 0.46, 0.94, 1), 2));
  // pitch-trim wheel on the right side face, its rim proud of the pedestal edge
  const tcy = 1038, ex = PED_R + ((nr[0] - PED_R) * (tcy - PED_Y)) / (PED_NEAR - PED_Y);
  const tcx = ex + 7, trx = 10, try_ = 30;
  let kn = "";
  for (let k = -7; k <= 7; k++) {
    const dy = k * 3.8, hw = trx * Math.sqrt(Math.max(0, 1 - (dy / try_) ** 2));
    kn += `M${f1(tcx - hw)} ${f1(tcy + dy)}H${f1(tcx + hw * 0.2)}`;
  }
  out.push(el("ellipse", { cx: tcx, cy: tcy, rx: trx, ry: try_, class: "f s" }), el("ellipse", { cx: tcx + 2, cy: tcy, rx: 3, ry: try_ * 0.8, class: "s1" }), path(kn, "s1"));
  return out.join("");
}

// ── Yokes ────────────────────────────────────────────────────────────────────────────────
/** Ram's-horn jet yoke. The column is static; the wheel group carries data-part="yoke". */
function jetYoke(cx: number, cy: number, s = 1) {
  const X = (dx: number) => cx + dx * s, Y = (dy: number) => cy + dy * s;
  const column = [rect(X(-13), Y(30), 26 * s, 1100 - Y(30), "f s"), rect(X(-19), Y(26), 38 * s, 12 * s, "f s", 3)];
  const wheel: string[] = [];
  for (const sg of [-1, 1]) {
    const x = (dx: number) => cx + sg * dx * s;
    wheel.push(
      path(
        `M${f1(x(44))} ${f1(Y(-12))}L${f1(x(98))} ${f1(Y(-8))}C${f1(x(120))} ${f1(Y(-10))} ${f1(x(138))} ${f1(Y(-50))} ${f1(x(146))} ${f1(Y(-104))}` +
          `Q${f1(x(150))} ${f1(Y(-126))} ${f1(x(166))} ${f1(Y(-124))}Q${f1(x(182))} ${f1(Y(-121))} ${f1(x(178))} ${f1(Y(-100))}` +
          `C${f1(x(172))} ${f1(Y(-40))} ${f1(x(150))} ${f1(Y(26))} ${f1(x(108))} ${f1(Y(26))}L${f1(x(44))} ${f1(Y(18))}Z`,
        "f s",
      ),
    );
    let gr = "";
    for (const [dy, a, b] of [[-64, 141, 168], [-76, 144, 170], [-88, 146, 172]]) gr += `M${f1(x(a))} ${f1(Y(dy))}L${f1(x(b))} ${f1(Y(dy))}`;
    wheel.push(
      path(gr, "s1"),
      rect(x(163) - 4.5 * s, Y(-121), 9 * s, 6 * s, "f s1", 2),
      circle(x(160), Y(-101), 4 * s, "s1"),
      rect(x(127) - 3 * s, Y(-48), 6 * s, 14 * s, "f s1", 2),
      path(`M${f1(x(60))} ${f1(Y(4))}L${f1(x(98))} ${f1(Y(8))}`, "s1 dim"),
    );
  }
  wheel.push(
    rect(X(-48), Y(-26), 96 * s, 52 * s, "f s", 12 * s),
    rect(X(-33), Y(-15), 66 * s, 24 * s, "s1", 4),
    text(cx, Y(-3), "BEECHJET", { size: 7.5 * s, cls: "tm dim" }),
    ...[[-41, -18], [41, -18], [-41, 18], [41, 18]].map(([dx, dy]) => circle(X(dx), Y(dy), 1.8 * s, "s1")),
  );
  return column.join("") + g({ "data-part": "yoke", "data-cx": cx, "data-cy": cy }, ...wheel);
}

// ── Right sidewall ───────────────────────────────────────────────────────────────────────
function sidewall() {
  const out: string[] = [];
  const sill = (x: number, off: number): P => [x, sillY(x) + off];
  out.push(path(polyD([sill(1540, 12), sill(1920, 12)]), "s1"), path(polyD([sill(1540, 26), sill(1920, 26)]), "s1 dim"));
  // receding wall lines (all run to VP): padded side panel over an armrest ledge
  const seam = (y: number): [P, P] => [[1652, y], [1920, y + ((1920 - 1652) * (y - VP[1])) / (1652 - VP[0])]];
  const A = seam(724), B = seam(904), B2 = seam(918);
  out.push(line(...A[0], ...A[1], "s1"), line(...B[0], ...B[1], "s"), line(...B2[0], ...B2[1], "s1"));
  const wall = qmap([A[0], A[1], B[1], B[0]]);
  out.push(path(dashD([wall(1.05, 0.1), wall(0.05, 0.1), wall(0.05, 0.88), wall(1.05, 0.88)], 3, 5), "s1 dim"));
  out.push(path(dashD([wall(0.4, 0.1), wall(0.4, 0.88)], 3, 5) + dashD([wall(0.75, 0.1), wall(0.75, 0.88)], 3, 5), "s1 dim"));
  // console plate on the upper sidewall, under the side-window sill: two eyeball vents and a map
  // light, foreshortened into ovals because the wall is seen obliquely
  const x0 = 1684, x1 = 1876;
  const top = (x: number) => 642 + (x - x0) * ((642 - VP[1]) / (x0 - VP[0]));
  const bot = (x: number) => 704 + (x - x0) * ((704 - VP[1]) / (x0 - VP[0]));
  out.push(path(roundPath([[x0, top(x0)], [x1, top(x1)], [x1, bot(x1)], [x0, bot(x0)]], 6), "f s1"));
  const mid = (x: number) => (top(x) + bot(x)) / 2;
  out.push(gasper(1726, mid(1726), 8, 13), gasper(1792, mid(1792), 9, 14.5));
  out.push(el("ellipse", { cx: 1848, cy: mid(1848), rx: 9.5, ry: 15.5, class: "f s" }), el("ellipse", { cx: 1849, cy: mid(1848), rx: 4.5, ry: 8, class: "s1" }));
  return out.join("");
}

/** Eyeball (gasper) vent on the receding sidewall: oval bezel, knurled ring, the ball. */
function gasper(cx: number, cy: number, rx: number, ry: number) {
  let kn = "";
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    kn += `M${f1(cx + c * rx * 0.7)} ${f1(cy + s * ry * 0.7)}L${f1(cx + c * rx * 0.94)} ${f1(cy + s * ry * 0.94)}`;
  }
  return el("ellipse", { cx, cy, rx, ry, class: "f s" }) + path(kn, "s1") + el("ellipse", { cx: cx + rx * 0.08, cy, rx: rx * 0.46, ry: ry * 0.46, class: "f s1" });
}

// ── Assembly ─────────────────────────────────────────────────────────────────────────────
export function be40(): CockpitArt {
  const front = svg(windscreen(), sidewall(), panel(), glareshield(), pedestal(), jetYoke(197, 1014), jetYoke(1323, 1014))
    // namespace clip-path ids: two cockpits share the DOM during a transformation
    .replace(/id="([^"]+)"/g, 'id="be40-$1"')
    .replace(/url\(#([^)]+)\)/g, "url(#be40-$1)");
  return { id: "be40", front };
}
