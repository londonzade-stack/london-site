/**
 * Cessna 182 Skylane, Skydive Amelia jump-plane configuration. Left-seat POV.
 *
 * FRONT: big O-470 cowling over the glareshield with a spinning 3-blade prop, a steam six-pack
 * (ASI / AI / ALT / TC / DG / VSI), manifold-pressure + tach for the constant-speed prop, a modern
 * centre stack (audio panel, big GPS/NAV/COM with a north-up jump-run map, NAV/COM, transponder on
 * 1200), throttle / prop / mixture, cowl-flap lever, a glareshield jump-light box and an ALT 13,500
 * placard. The whole 182 segment is flown heading 360 (north up Amelia Island), so the whiskey
 * compass, the GPS desired track and the jump-run placard all say north.
 *
 * SIDE (dir "right"): looking across the empty right-seat bay at the roll-up jump door. The opening
 * (x 470…1480, y 160…700) is a hole in the cabin frame. The outside (wing underside, lift strut, step)
 * and the door (data-part="door") share one STATIC group clipped to the opening (clipPath c182-door),
 * drawn under the frame: when the engine slides the door up (translateY → −560) it disappears into the
 * headliner, and nothing can paint above the SVG box (phones show .ck with overflow visible).
 *
 * Needles (engine: deg = data-from + (data-to − data-from) · norm), tuned to the 182 segment
 * (85 KIAS, 13,500 ft level, heading 360, power 0.55…0.9, 22° right bank on jump run):
 *   asi −45…330 (Cessna layout: 40 kt at 1 o'clock, 1.875°/kt → 85 kt at 114°) · alt 0…360 (100-ft hand)
 *   alt2 0…360 (1,000-ft hand, 126° at 13,500) · vsi −260…80 (0 fpm at 9 o'clock) · hdg card 0…−360
 *   turn −30…30 (turn-coordinator airplane, about its hub) · rpm 14…55.5 (≈2,250–2,400 RPM, governed)
 *   man −132.6…−44.4 (≈15–17 inHg: full throttle at 13,500 ft is ≈17 in a normally aspirated O-470)
 * Parts: attitude · yoke · prop (front) · door (side). The jumpers' altimeter in the side view is static.
 */
import type { CockpitArt } from "../types";
import { rng } from "../geo";
import { annunciator, arc, attitude, circle, el, g, gauge, knob, line, path, polar, rect, smoothPath, svg, switches, text } from "../art/svg";

type Pt = [number, number];
type RPt = [number, number, number?];
type Sweep = [number, number];

const r2 = (v: number) => Math.round(v * 100) / 100;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Polyline / polygon path through points. */
const P = (pts: Pt[], closed = false) => pts.map(([x, y], i) => `${i ? "L" : "M"}${r2(x)} ${r2(y)}`).join("") + (closed ? "Z" : "");

/** Closed polygon with rounded corners (quadratic fillets). A third value per point overrides `r`. */
function rounded(pts: RPt[], r: number) {
  const N = pts.length;
  let d = "";
  for (let i = 0; i < N; i++) {
    const p0 = pts[(i - 1 + N) % N], p1 = pts[i], p2 = pts[(i + 1) % N];
    const rr = p1[2] ?? r;
    const l0 = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) || 1, l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1;
    const k0 = Math.min(rr, l0 / 2) / l0, k2 = Math.min(rr, l2 / 2) / l2;
    const ax = p1[0] + (p0[0] - p1[0]) * k0, ay = p1[1] + (p0[1] - p1[1]) * k0;
    const bx = p1[0] + (p2[0] - p1[0]) * k2, by = p1[1] + (p2[1] - p1[1]) * k2;
    d += `${i ? "L" : "M"}${r2(ax)} ${r2(ay)}Q${r2(p1[0])} ${r2(p1[1])} ${r2(bx)} ${r2(by)}`;
  }
  return d + "Z";
}

/** Points along y = f(x) from x0 to x1 (n segments). */
const curve = (x0: number, x1: number, n: number, f: (x: number) => number): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const x = lerp(x0, x1, i / n);
    return [x, f(x)];
  });

/** Catmull–Rom samples through `pts` (k samples per span) — used for tube outlines. */
function sampleCR(pts: Pt[], k = 10): Pt[] {
  const Q = [pts[0], ...pts, pts[pts.length - 1]];
  const out: Pt[] = [];
  for (let i = 1; i < Q.length - 2; i++) {
    const [p0, p1, p2, p3] = [Q[i - 1], Q[i], Q[i + 1], Q[i + 2]];
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const c = (a: number, b: number, cc: number, d: number) =>
        0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Closed outline of a tube of varying width along a smooth centre line, round-capped at the start. */
function tube(center: Pt[], w0: number, w1: number) {
  const S = sampleCR(center, 10);
  const L: Pt[] = [], R: Pt[] = [];
  S.forEach((p, i) => {
    const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    const w = lerp(w0, w1, i / (S.length - 1)) / 2;
    L.push([p[0] + nx * w, p[1] + ny * w]);
    R.push([p[0] - nx * w, p[1] - ny * w]);
  });
  // round cap at the start: half circle from R[0] round the back to L[0]
  const [s0, s1] = [S[0], S[1]];
  const base = Math.atan2(s1[1] - s0[1], s1[0] - s0[0]);
  const cap: Pt[] = [];
  for (let j = 1; j < 10; j++) {
    const a = base - Math.PI / 2 - (Math.PI * j) / 10;
    cap.push([s0[0] + Math.cos(a) * (w0 / 2), s0[1] + Math.sin(a) * (w0 / 2)]);
  }
  return P([R[0], ...cap, ...L, ...R.slice(1).reverse()], true);
}

/** One path of radial ticks (gauge degrees: 0 = up, clockwise). */
function ticks(cx: number, cy: number, r0: number, r1: number, from: number, to: number, count: number) {
  let d = "";
  for (let i = 0; i <= count; i++) {
    const deg = from + ((to - from) * i) / count;
    const [x0, y0] = polar(cx, cy, r0, deg), [x1, y1] = polar(cx, cy, r1, deg);
    d += `M${r2(x0)} ${r2(y0)}L${r2(x1)} ${r2(y1)}`;
  }
  return d;
}

/** Dashed straight line as one path (no stroke-dasharray: the engine sets pathLength=1 on shapes). */
function dashes(x1: number, y1: number, x2: number, y2: number, on: number, off: number) {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  let d = "";
  for (let t = 0; t < len; t += on + off) {
    const e = Math.min(len, t + on);
    d += `M${r2(x1 + ux * t)} ${r2(y1 + uy * t)}L${r2(x1 + ux * e)} ${r2(y1 + uy * e)}`;
  }
  return d;
}

const T = (x: number, y: number, s: string, size = 9, anchor: "start" | "middle" | "end" = "middle", cls = "tm dim") =>
  text(x, y, s, { size, anchor, cls });

/** Slotted screw head. */
function screw(x: number, y: number, r: number, rnd: () => number) {
  const a = rnd() * Math.PI;
  const dx = Math.cos(a) * r * 0.7, dy = Math.sin(a) * r * 0.7;
  return circle(x, y, r, "f s1") + line(x - dx, y - dy, x + dx, y + dy, "s1");
}

/** Plain rivet/screw dots evenly along a segment. */
function rivets(x1: number, y1: number, x2: number, y2: number, count: number, r = 2.4) {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    out.push(circle(lerp(x1, x2, t), lerp(y1, y2, t), r, "s1"));
  }
  return out.join("");
}

/**
 * Square mounting flange with corner screws behind a round instrument
 * (corners: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left; skipped corners carry a knob).
 */
function mount(cx: number, cy: number, r: number, skip: number[] = []) {
  const R = r + 14;
  const corners: Pt[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  return rect(cx - R, cy - R, 2 * R, 2 * R, "s1", 12) + corners.filter((_, i) => !skip.includes(i)).map(([sx, sy]) => circle(cx + sx * (R - 8.5), cy + sy * (R - 8.5), 3, "s1")).join("");
}

/** Knob offset into an instrument's lower case corners: just clear of the bezel ring (r + 7). */
const knobK = (r: number) => (r + 20) * Math.SQRT1_2;

/** Knurled adjustment knob (DG heading set / bug, altimeter baro set). */
function knurl(cx: number, cy: number, r: number) {
  return g({}, circle(cx, cy, r, "f s"), path(ticks(cx, cy, r - 2.6, r, 0, 330, 11), "s1"), circle(cx, cy, r * 0.42, "s1"));
}

/** Small round gauge with a fixed needle (suction, ammeter). */
function mini(cx: number, cy: number, r: number, label: string, marks: [number, string][], v: number) {
  return g(
    {},
    circle(cx, cy, r + 5, "f s"),
    circle(cx, cy, r, "face s1"),
    path(ticks(cx, cy, r - 6, r - 1, -60, 60, 6), "s1"),
    path(arc(cx, cy, r - 1, -60, 60), "s1"),
    ...marks.map(([deg, s]) => {
      const [x, y] = polar(cx, cy, r - 13, deg);
      return T(x, y, s, 8, "middle", "tm");
    }),
    T(cx, cy + r * 0.42, label, 7),
    line(cx, cy, ...polar(cx, cy, r - 6, v), "s"),
    circle(cx, cy, 3, "f s"),
  );
}

/** Rectangular dual-needle engine gauge (two half-scales side by side). */
function dual(x: number, y: number, w: number, h: number, title: string, a: [string, number], b: [string, number]) {
  const parts = [rect(x, y, w, h, "f s", 5), T(x + w / 2, y + 9, title, 6.5)];
  ([a, b] as [string, number][]).forEach(([lab, v], i) => {
    const cx = x + w * (0.27 + i * 0.46), cy = y + h - 6, r = h * 0.5;
    parts.push(path(arc(cx, cy, r, -55, 55) + ticks(cx, cy, r - 5, r, -55, 55, 4), "s1"));
    parts.push(T(i ? x + w - 5 : x + 5, y + h - 7, lab, 6, i ? "end" : "start"));
    parts.push(line(cx, cy, ...polar(cx, cy, r - 3, v), "s"));
  });
  return g({}, ...parts);
}

/* ───────────────────────────── instruments ───────────────────────────── */

/** Engine-driven pointer: tagged with its sweep so the engine maps norm 0…1 onto data-from…data-to. */
function hook(name: string, cx: number, cy: number, sweep: Sweep, value: number, ...children: string[]) {
  return g({ "data-needle": name, "data-cx": cx, "data-cy": cy, "data-from": sweep[0], "data-to": sweep[1], transform: `rotate(${r2(value)} ${r2(cx)} ${r2(cy)})` }, ...children);
}

/** Needle in the kit's style, drawn pointing up (rotated by the engine about cx/cy). */
function needle(name: string, cx: number, cy: number, len: number, value: number, sweep: Sweep, w = 3) {
  return hook(name, cx, cy, sweep, value, path(`M${r2(cx - w)} ${r2(cy + 12)}L${r2(cx)} ${r2(cy - len)}L${r2(cx + w)} ${r2(cy + 12)}Z`, "f s"));
}

/** Kit gauge without its needle, then dial extras, then the live needle and hub on top. */
function dial(o: Parameters<typeof gauge>[0], extras: string[], name: string, value: number, sweep: Sweep, skip: number[] = []) {
  return g({}, mount(o.cx, o.cy, o.r, skip), gauge({ ...o, needle: undefined }), ...extras, needle(name, o.cx, o.cy, o.r - 16, value, sweep), circle(o.cx, o.cy, Math.max(4, o.r * 0.07), "f s"));
}

/** Airspeed: Cessna layout, 0 kt rests at 12 o'clock, 40 kt at 1 o'clock, 200 kt at 11 o'clock (linear above 40). */
const asiDeg = (kt: number) => 30 + (kt - 40) * 1.875;
const ASI: Sweep = [asiDeg(0), asiDeg(200)]; // −45…330: engine norm is ias / 200

function asi(cx: number, cy: number, r: number) {
  const a = asiDeg;
  return dial(
    { cx, cy, r, from: a(40), to: a(200), ticks: 32, major: 4, labels: [40, 60, 80, 100, 120, 140, 160, 180, 200].map((k) => [a(k), String(k)] as [number, string]), arcs: [[a(56), a(140)]] },
    [
      path(arc(cx, cy, r - 13, a(50), a(95)), "s"), // flap range (white arc)
      path(arc(cx, cy, r - 3.5, a(140), a(175)), "s1"), // caution range
      path(arc(cx, cy, r - 8.5, a(140), a(175)), "s1"),
      line(...polar(cx, cy, r - 17, a(175)), ...polar(cx, cy, r - 1, a(175)), "s3"), // Vne
      circle(...polar(cx, cy, r - 9, 0), 2.2, "s1"), // needle stop
      T(cx, cy - r * 0.3, "AIRSPEED", 6),
      T(cx, cy + r * 0.27, "KNOTS", 7),
    ],
    "asi",
    a(85),
    ASI,
  );
}

function altimeter(cx: number, cy: number, r: number) {
  const labels = Array.from({ length: 10 }, (_, i) => [i * 36, String(i)] as [number, string]);
  // 1,000-ft hand: short and broad, drawn pointing up; the engine's alt2 norm puts it at 126° at 13,500
  const L2 = r * 0.44;
  const hand2 = path(`M${r2(cx - 4.6)} ${r2(cy + 8)}L${r2(cx - 3.4)} ${r2(cy - L2 * 0.7)}L${r2(cx)} ${r2(cy - L2)}L${r2(cx + 3.4)} ${r2(cy - L2 * 0.7)}L${r2(cx + 4.6)} ${r2(cy + 8)}Z`, "f s");
  // 10,000-ft pointer: just its rim triangle (static: 13,500 for as long as the 182 is on screen)
  const t10 = P([polar(cx, cy, r - 13, 48.6), polar(cx, cy, r - 2, 43.4), polar(cx, cy, r - 2, 53.8)], true);
  const k = knobK(r);
  return dial(
    { cx, cy, r, from: 0, to: 352.8, ticks: 49, major: 5, labels },
    [
      rect(cx + 22, cy - 5.5, 28, 11, "scr s1", 2),
      T(cx + 36, cy + 0.3, "29.92", 6, "middle", "tm"),
      T(cx, cy - r * 0.37, "ALT", 8),
      T(cx, cy - r * 0.2, "100 FT", 5.5),
      path(t10, "f s"),
      hook("alt2", cx, cy, [0, 360], 126, hand2),
      knurl(cx - k, cy + k, 8.5),
      T(cx - k + 13, cy + k + 5, "BARO", 5, "start"),
    ],
    "alt",
    180,
    [0, 360],
    [3],
  );
}

function vsi(cx: number, cy: number, r: number) {
  const a = (h: number) => -90 + h * 8.5;
  const labels: [number, string][] = [[a(0), "0"], [a(5), "5"], [a(10), "10"], [a(15), "15"], [a(20), "20"], [a(-5), "5"], [a(-10), "10"], [a(-15), "15"]];
  return dial(
    { cx, cy, r, from: a(-20), to: a(20), ticks: 40, major: 5, labels },
    [T(cx - r * 0.22, cy - r * 0.3, "UP", 7), T(cx - r * 0.22, cy + r * 0.3, "DN", 7), T(cx + r * 0.3, cy + r * 0.2, "FPM", 6.5), T(cx + r * 0.3, cy + r * 0.34, "×100", 5.5)],
    "vsi",
    -90,
    [a(-20), a(20)], // −260…80: 0 fpm at 9 o'clock, ±2,000 fpm full scale
  );
}

/** Manifold pressure: ≈15 inHg on the reduced-power jump run, ≈17 at full throttle (13,500 ft, normally aspirated). */
const manDeg = (inHg: number) => -135 + ((inHg - 10) / 25) * 270;
const MAN: Sweep = (() => {
  // engine norm = 0.2 + 0.7 · power; power 0.55 → 15.0 inHg, power 0.9 → 17.0 inHg
  const n0 = 0.2 + 0.7 * 0.55, n1 = 0.2 + 0.7 * 0.9;
  const k = (manDeg(17) - manDeg(15)) / (n1 - n0);
  return [r2(manDeg(15) - n0 * k), r2(manDeg(15) + (1 - n0) * k)];
})();

function manifold(cx: number, cy: number, r: number) {
  return dial(
    { cx, cy, r, from: -135, to: 135, ticks: 25, major: 5, labels: ["10", "15", "20", "25", "30", "35"], arcs: [[manDeg(15), manDeg(23)]] },
    [T(cx, cy + r * 0.56, "MAN PRESS", 6.5), T(cx, cy + r * 0.74, "IN HG", 6)],
    "man",
    manDeg(15.6),
    MAN,
  );
}

/** Tach: the constant-speed prop holds ≈2,250 (jump run) to 2,400 RPM (climb power). */
const rpmDeg = (rpm: number) => -135 + (rpm / 3500) * 270;
const RPM: Sweep = (() => {
  // engine norm = 0.15 + 0.8 · power; power 0.55 → 2,250 RPM, power 0.9 → 2,400 RPM
  const n0 = 0.15 + 0.8 * 0.55, n1 = 0.15 + 0.8 * 0.9;
  const k = (rpmDeg(2400) - rpmDeg(2250)) / (n1 - n0);
  return [r2(rpmDeg(2250) - n0 * k), r2(rpmDeg(2250) + (1 - n0) * k)];
})();

function tach(cx: number, cy: number, r: number) {
  return dial(
    { cx, cy, r, from: -135, to: 135, ticks: 35, major: 5, labels: ["0", "5", "10", "15", "20", "25", "30", "35"], arcs: [[rpmDeg(2100), rpmDeg(2400)]] },
    [
      line(...polar(cx, cy, r - 17, rpmDeg(2400)), ...polar(cx, cy, r - 1, rpmDeg(2400)), "s3"),
      rect(cx - 17, cy + r * 0.27, 34, 11, "scr s1", 2),
      T(cx, cy + r * 0.27 + 5.5, "4218.6", 6.5, "middle", "tm"),
      T(cx, cy + r * 0.62, "RPM x100", 6.5),
    ],
    "rpm",
    rpmDeg(2300),
    RPM,
  );
}

function ai(cx: number, cy: number, r: number) {
  return g(
    {},
    mount(cx, cy, r),
    attitude(cx, cy, r),
    path(`M${cx} ${cy - r + 1}l-6 -9h12z`, "f s"),
    circle(cx, cy + r + 4, 8, "f s"),
    line(cx - 5, cy + r + 4, cx + 5, cy + r + 4, "s1"),
    T(cx, cy + r * 0.62, "PULL TO CAGE", 6),
  );
}

/** Turn coordinator: rate marks, inclinometer ball and the miniature airplane, which banks with the engine. */
function turnCoord(cx: number, cy: number, r: number) {
  const bc: Pt = [cx, cy - r * 0.25], R1 = r * 0.66, R2 = R1 + 12;
  const [o0x, o0y] = polar(bc[0], bc[1], R2, 156), [o1x, o1y] = polar(bc[0], bc[1], R2, 204);
  const [i0x, i0y] = polar(bc[0], bc[1], R1, 156), [i1x, i1y] = polar(bc[0], bc[1], R1, 204);
  const tubeD = `M${r2(o0x)} ${r2(o0y)}A${r2(R2)} ${r2(R2)} 0 0 1 ${r2(o1x)} ${r2(o1y)}L${r2(i1x)} ${r2(i1y)}A${r2(R1)} ${r2(R1)} 0 0 0 ${r2(i0x)} ${r2(i0y)}Z`;
  const wire = (deg: number) => {
    const [x0, y0] = polar(bc[0], bc[1], R1, deg), [x1, y1] = polar(bc[0], bc[1], R2, deg);
    return `M${r2(x0)} ${r2(y0)}L${r2(x1)} ${r2(y1)}`;
  };
  const [bx, by] = polar(bc[0], bc[1], R1 + 6, 180);
  const hy = cy - 2;
  return g(
    {},
    mount(cx, cy, r),
    circle(cx, cy, r + 7, "f s"),
    circle(cx, cy, r, "face s1"),
    path(ticks(cx, cy, r - 13, r - 2, -110, -90, 1) + ticks(cx, cy, r - 13, r - 2, 90, 110, 1), "s"),
    T(...polar(cx, cy, r - 24, -100), "L", 10, "middle", "tm"),
    T(...polar(cx, cy, r - 24, 100), "R", 10, "middle", "tm"),
    T(cx, cy - r * 0.48, "TURN COORDINATOR", 6),
    T(cx, cy + r * 0.2, "2 MIN", 7),
    path(tubeD, "s1"),
    path(wire(173) + wire(187), "s1"),
    circle(bx, by, 5.5, "f s"),
    hook(
      "turn",
      cx,
      hy,
      [-30, 30],
      0,
      path(`M${r2(cx - r * 0.66)} ${hy}H${cx - 10}M${cx + 10} ${hy}H${r2(cx + r * 0.66)}M${cx} ${hy - 7}V${hy - 18}`, "s3"),
      circle(cx, hy, 8, "f s"),
    ),
  );
}

/** Directional gyro: the whole compass card is the "hdg" needle, so the engine turns the card. */
function dg(cx: number, cy: number, r: number) {
  const card: string[] = [];
  let minor = "";
  for (let a = 0; a < 360; a += 5) {
    if (a % 30 === 0) continue;
    const [x0, y0] = polar(cx, cy, r - (a % 10 === 0 ? 10 : 6), a), [x1, y1] = polar(cx, cy, r - 2, a);
    minor += `M${r2(x0)} ${r2(y0)}L${r2(x1)} ${r2(y1)}`;
  }
  card.push(path(minor, "s1"));
  for (let a = 0; a < 360; a += 30) {
    card.push(line(...polar(cx, cy, r - 14, a), ...polar(cx, cy, r - 2, a), "s"));
    const lab = a === 0 ? "N" : a === 90 ? "E" : a === 180 ? "S" : a === 270 ? "W" : String(a / 10);
    const [tx, ty] = polar(cx, cy, r - 25, a);
    card.push(text(tx, ty, lab, { size: a % 90 === 0 ? 12 : 10, cls: "tm", a: { transform: `rotate(${a} ${r2(tx)} ${r2(ty)})` } }));
  }
  const k = knobK(r);
  return g(
    {},
    mount(cx, cy, r, [2, 3]),
    circle(cx, cy, r + 7, "f s"),
    circle(cx, cy, r, "face s1"),
    hook("hdg", cx, cy, [0, -360], 0, ...card),
    path(ticks(cx, cy, r + 1, r + 6, 45, 315, 6), "s1"),
    path(`M${cx - 6} ${cy - r - 1}h12l-6 12z`, "f s"),
    path(`M${cx} ${cy - 24}V${cy + 22}M${cx - 24} ${cy - 3}H${cx + 24}M${cx - 9} ${cy + 17}H${cx + 9}`, "s3"),
    knurl(cx - k, cy + k, 8.5),
    knurl(cx + k, cy + k, 8.5),
    T(cx - k + 13, cy + k + 5, "PUSH", 5, "start"),
    T(cx + k - 13, cy + k + 5, "HDG", 5, "end"),
  );
}

/** Cessna control wheel seen from the left seat: two grips, arms, logo hub. Rotates about its hub. */
function yoke182(cx: number, cy: number) {
  const half: Pt[] = [[-238, -150], [-244, -108], [-240, -60], [-226, -16], [-198, 16], [-156, 32], [-110, 30], [-70, 22]];
  const L = half.map(([x, y]) => [cx + x, cy + y] as Pt);
  const R = half.map(([x, y]) => [cx - x, cy + y] as Pt);
  const ridge = (s: number) => [-122, -104, -86].map((y) => line(cx + s * 230, cy + y, cx + s * 258, cy + y, "s1")).join("");
  return g(
    { "data-part": "yoke", "data-cx": cx, "data-cy": cy },
    path(tube(L, 34, 26), "f s"),
    path(tube(R, 34, 26), "f s"),
    ridge(-1),
    ridge(1),
    rect(cx - 263, cy - 142, 10, 22, "f s", 4),
    rect(cx - 248, cy - 179, 20, 12, "f s", 4),
    line(cx - 238, cy - 177, cx - 238, cy - 169, "s1"),
    rect(cx - 82, cy - 18, 164, 54, "f s", 16),
    rect(cx - 74, cy - 11, 148, 40, "s1", 11),
    rect(cx - 48, cy - 4, 96, 22, "s1", 5),
    text(cx, cy + 7, "SKYLANE", { size: 11, cls: "t" }),
  );
}

/* ───────────────────────────── avionics stack ───────────────────────────── */

function audioPanel(x: number, y: number, w: number, h: number) {
  const parts = [rect(x, y, w, h, "f s", 4)];
  ["O", "M", "I"].forEach((m, i) => parts.push(circle(x + 18 + i * 17, y + h / 2, 6.5, "s1"), T(x + 18 + i * 17, y + h / 2, m, 6.5, "middle", "tm")));
  ["COM1", "COM2", "NAV1", "NAV2", "ADF", "MKR"].forEach((s, i) => {
    const bx = x + 74 + i * 36, on = i === 0 || i === 2;
    parts.push(rect(bx, y + 13, 30, 18, "f s1", 3), T(bx + 15, y + 22, s, 6.5, "middle", on ? "tm" : "tm dim"));
    if (on) parts.push(line(bx + 9, y + 7, bx + 21, y + 7, "s"));
  });
  parts.push(knob(x + w - 20, y + h / 2, 11, 40));
  return g({}, ...parts);
}

/** GNS-430-style GPS/NAV/COM: frequency column plus a north-up map of the jump run up Amelia Island. */
function gps(x: number, y: number, w: number, h: number) {
  const sx = x + 52, sy = y + 10, sw = 206, sh = 108, mx = sx + 66;
  const jx = sx + 136, oy = sy + 88; // jump-run line, ownship
  const map = [
    T(sx + 32, sy + 13, "122.900", 9.5, "middle", "tm"),
    T(sx + 32, sy + 27, "123.450", 9.5),
    line(sx + 5, sy + 37, sx + 60, sy + 37, "s1"),
    T(sx + 32, sy + 49, "113.80", 9.5, "middle", "tm"),
    T(sx + 32, sy + 63, "116.20", 9.5),
    line(sx + 5, sy + 73, sx + 60, sy + 73, "s1"),
    T(sx + 32, sy + 88, "ENR", 8),
    line(mx, sy, mx, sy + sh, "s1"),
    T(mx + 5, sy + 9, "GS 82KT", 7.5, "start", "tm"),
    T(sx + sw - 5, sy + 9, "DTK 360°", 7.5, "end", "tm"),
    line(mx, sy + 17, sx + sw, sy + 17, "s1"),
    // Amelia Island: Atlantic beach to the east, the Amelia River behind it
    path(smoothPath([[sx + sw - 16, sy + 17], [sx + sw - 22, sy + 36], [sx + sw - 12, sy + 55], [sx + sw - 21, sy + 78], [sx + sw - 14, sy + sh]]), "s1"),
    path(smoothPath([[sx + 114, sy + 17], [sx + 108, sy + 38], [sx + 116, sy + 60], [sx + 110, sy + 84], [sx + 115, sy + sh]]), "s1 dim"),
    // jump run: due north through the DZ, green light short of the target
    path(dashes(jx, oy - 14, jx, sy + 20, 5, 4), "s1"),
    path(arc(jx, oy, 20, -62, 62), "s1"),
    circle(jx, sy + 34, 4, "s1"),
    circle(jx, sy + 34, 9, "s1"),
    T(jx + 13, sy + 34, "DZ", 7, "start", "tm"),
    line(jx - 6, sy + 58, jx + 6, sy + 58, "s"),
    T(jx + 10, sy + 58, "GRN", 6.5, "start"),
    // a VOR to the west
    circle(mx + 22, sy + 32, 3.5, "s1"),
    path(`M${mx + 22} ${sy + 25}v3M${mx + 22} ${sy + 36}v3M${mx + 15} ${sy + 32}h3M${mx + 26} ${sy + 32}h3`, "s1"),
    // ownship, nose up
    path(`M${jx} ${oy - 9}V${oy + 9}M${jx - 9} ${oy - 3}H${jx + 9}M${jx - 4} ${oy + 7}H${jx + 4}`, "s"),
    T(mx + 5, sy + sh - 8, "JUMP RUN", 6.5, "start"),
  ];
  const parts = [
    rect(x, y, w, h, "f s", 6),
    el("clipPath", { id: "c182-gps" }, rect(sx, sy, sw, sh, "", 3)),
    rect(sx, sy, sw, sh, "scr s1", 3),
    g({ "clip-path": "url(#c182-gps)" }, ...map),
    knob(x + 26, y + 24, 12, -40),
    rect(x + 14, y + 52, 24, 14, "f s1", 3),
    T(x + 26, y + 59, "C", 7, "middle", "tm"),
    rect(x + 14, y + 72, 24, 14, "f s1", 3),
    T(x + 26, y + 79, "V", 7, "middle", "tm"),
    circle(x + 26, y + 130, 15, "f s"),
    knob(x + 26, y + 130, 9, 20),
  ];
  ["CDI", "OBS", "MSG", "FPL", "PROC"].forEach((s, i) => parts.push(rect(sx + 4 + i * 41, sy + sh + 8, 34, 15, "f s1", 3), T(sx + 21 + i * 41, sy + sh + 15.5, s, 6.5, "middle", "tm")));
  const cx2 = (sx + sw + x + w) / 2;
  parts.push(rect(cx2 - 20, y + 10, 40, 20, "f s1", 7), line(cx2, y + 13, cx2, y + 27, "s1"), T(cx2, y + 37, "RNG", 6));
  ["D→", "MENU", "CLR", "ENT"].forEach((s, i) => parts.push(rect(cx2 - 22, y + 44 + i * 19, 44, 15, "f s1", 3), T(cx2, y + 51.5 + i * 19, s, 6.5, "middle", "tm")));
  parts.push(circle(cx2, y + 136, 16, "f s"), knob(cx2, y + 136, 9.5, -60));
  parts.push(T(sx + sw / 2, y + h - 8, "GPS · NAV · COMM", 6));
  return g({}, ...parts);
}

function navcom(x: number, y: number, w: number, h: number) {
  return g(
    {},
    rect(x, y, w, h, "f s", 4),
    knob(x + 18, y + h / 2, 11, -30),
    rect(x + 36, y + 9, 128, 26, "scr s1", 2),
    T(x + 70, y + 22, "122.80", 11, "middle", "tm"),
    T(x + 132, y + 22, "123.45", 11),
    T(x + 100, y + 46, "COMM", 6.5),
    rect(x + 172, y + 9, 120, 26, "scr s1", 2),
    T(x + 203, y + 22, "110.50", 11, "middle", "tm"),
    T(x + 262, y + 22, "113.90", 11),
    T(x + 232, y + 46, "NAV", 6.5),
    knob(x + w - 18, y + h / 2, 11, 50),
  );
}

function xpdr(x: number, y: number, w: number, h: number) {
  const parts = [
    rect(x, y, w, h, "f s", 4),
    rect(x + 14, y + 8, 120, h - 16, "scr s1", 2),
    T(x + 20, y + 16, "ALT", 6.5, "start", "tm"),
    T(x + 20, y + h - 16, "FL135", 6.5, "start"),
    T(x + 96, y + h / 2, "1200", 18, "middle", "tm"),
  ];
  for (let i = 0; i < 8; i++) parts.push(rect(x + 146 + i * 21, y + 8, 17, 15, "f s1", 3), T(x + 154.5 + i * 21, y + 15.5, String(i), 7, "middle", "tm"));
  let bx = x + 146;
  for (const [s, bw] of [["IDENT", 40], ["VFR", 28], ["ON", 24], ["ALT", 26], ["STBY", 32]] as [string, number][]) {
    parts.push(rect(bx, y + 27, bw, 15, "f s1", 3), T(bx + bw / 2, y + 34.5, s, 6, "middle", s === "ALT" ? "tm" : "tm dim"));
    bx += bw + 4;
  }
  return g({}, ...parts);
}

/* ───────────────────────────── panel sections ───────────────────────────── */

/** Panel clock (left of the phone crop, so it never shows sliced). */
function clock(cx: number, cy: number, r: number) {
  return g(
    {},
    circle(cx, cy, r + 5, "f s"),
    circle(cx, cy, r, "face s1"),
    path(ticks(cx, cy, r - 6, r - 1, 0, 330, 11), "s1"),
    path(ticks(cx, cy, r - 9, r - 1, 0, 270, 3), "s"),
    T(cx, cy + r * 0.45, "CLOCK", 5),
    line(cx, cy, ...polar(cx, cy, r * 0.55, 305), "s"),
    line(cx, cy, ...polar(cx, cy, r * 0.8, 60), "s"),
    line(cx, cy, ...polar(cx, cy, r * 0.82, 150), "s1"),
    circle(cx, cy, 2.6, "f s"),
  );
}

/**
 * Left column. Phones only see x ≥ 360, so every text-bearing item here sits wholly right of that
 * (OAT window, annunciators, gauges, knob labels) or wholly left of it (clock, test button, ignition).
 */
function leftColumn(rnd: () => number) {
  const p: string[] = [];
  // OAT / volts unit: buttons on the left, the readout on the right
  p.push(rect(306, 666, 178, 42, "f s", 5));
  for (let i = 0; i < 3; i++) p.push(rect(314 + i * 15, 680, 11, 14, "f s1", 3));
  p.push(rect(366, 673, 110, 28, "scr s1", 3), T(421, 687, "OAT +04°C", 10, "middle", "tm"));
  // annunciators (2 × 2) with their test button
  p.push(annunciator(368, 718, 64, 32, "LOW\nVAC"), annunciator(436, 718, 64, 32, "LOW\nVOLTS"), annunciator(368, 754, 64, 32, "OIL\nPRESS"), annunciator(436, 754, 64, 32, "LOW\nFUEL"));
  p.push(circle(327, 742, 11, "f s"), circle(327, 742, 6, "s1"), T(327, 762, "TEST", 5.5));
  // clock, suction, ammeter
  p.push(clock(327, 836, 24), mini(399, 836, 27, "SUCTION", [[-60, "3"], [60, "7"]], 4), mini(467, 836, 27, "AMPS", [[-60, "−"], [60, "+"]], 14));
  ([["PANEL", 327, -40], ["RADIO", 384, 10], ["POST", 428, -20]] as [string, number, number][]).forEach(([s, x, d]) => p.push(knob(x, 908, 11, d), T(x, 929, s, 6)));
  p.push(circle(472, 908, 9, "f s"), circle(472, 908, 4, "s1"), T(472, 929, "ALT AIR", 6));
  // ignition / master / switch row
  const ix = 318, iy = 1020;
  const [k0x, k0y] = polar(ix, iy, 12, 215), [k1x, k1y] = polar(ix, iy, 12, 35);
  p.push(circle(ix, iy, 22, "f s"), circle(ix, iy, 14, "s1"), path(`M${r2(k0x)} ${r2(k0y)}L${r2(k1x)} ${r2(k1y)}`, "s3"));
  [[-72, "OFF"], [-36, "R"], [0, "L"], [36, "BOTH"], [74, "START"]].forEach(([d, s]) => p.push(T(...polar(ix, iy, 30, d as number), s as string, 5.5)));
  p.push(rect(392, 996, 22, 42, "f s", 4), rect(416, 996, 22, 42, "f s", 4), line(396, 1009, 410, 1009, "s1"), line(420, 1009, 434, 1009, "s1"));
  p.push(T(403, 1050, "BAT", 6), T(427, 1050, "ALT", 6), T(415, 986, "MASTER", 6));
  p.push(switches(470, 998, 7, 34, 26));
  ["AVN", "BCN", "LAND", "TAXI", "NAV", "STROBE", "PITOT"].forEach((s, i) => p.push(T(470 + i * 34, 1038, s, 6)));
  // circuit breakers, far left
  p.push(T(208, 990, "CIRCUIT BREAKERS", 6));
  for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) p.push(circle(156 + i * 26, 1010 + r * 28, 6, "f s1"));
  p.push(screw(296, 660, 3.2, rnd), screw(296, 952, 3.2, rnd));
  return p.join("");
}

function rightPanel() {
  const p: string[] = [];
  p.push(dual(1566, 636, 86, 50, "FUEL QTY", ["L", -22], ["R", -14]), dual(1658, 636, 86, 50, "OIL", ["T", 8], ["P", 2]));
  p.push(dual(1566, 692, 86, 50, "CYL HEAD", ["CHT", 14], ["EGT", 22]), dual(1658, 692, 86, 50, "FUEL FLOW", ["FF", 26], ["PSI", 4]));
  p.push(rect(1566, 754, 86, 26, "f s", 4), rect(1572, 759, 74, 16, "scr s1", 2), T(1609, 767, "04218.6", 9.5, "middle", "tm"), T(1609, 790, "HOURS", 6));
  p.push(rect(1566, 806, 86, 30, "f s", 4), rect(1574, 812, 14, 18, "s1", 3), line(1581, 821, 1585, 814, "s"), T(1618, 816, "ELT", 7.5, "middle", "tm"), T(1618, 828, "ARM · ON", 6));
  p.push(T(1702, 752, "WING FLAPS", 6.5), rect(1693, 762, 16, 110, "s1", 8), path("M1711 772h8M1711 800h8M1711 830h8M1711 860h8", "s1"));
  [["UP", 772], ["10°", 800], ["20°", 830], ["FULL", 860]].forEach(([s, y]) => p.push(T(1724, y as number, s as string, 6.5, "start")));
  p.push(path(smoothPath([[1684, 772], [1694, 765], [1712, 766], [1722, 772], [1712, 778], [1694, 779]], true), "f s"));
  p.push(rect(1572, 890, 172, 66, "s1", 10), rect(1640, 898, 36, 10, "f s", 4));
  p.push(el("ellipse", { cx: 1700, cy: 992, rx: 30, ry: 11, class: "f s" }), el("ellipse", { cx: 1700, cy: 992, rx: 17, ry: 6, class: "s1" }), T(1700, 1014, "R YOKE REMOVED", 6));
  for (const [x, s] of [[1586, "CABIN HT"], [1634, "CABIN AIR"]] as [number, string][]) p.push(circle(x, 1046, 15, "s1"), circle(x, 1046, 10, "f s"), line(x - 6, 1046, x + 6, 1046, "s1"), T(x, 1070, s, 5.5));
  return p.join("");
}

function engineControls() {
  const p: string[] = [rect(1198, 998, 344, 100, "s1", 8)];
  const y = 1030;
  p.push(circle(1236, y, 20, "s1"), circle(1236, y, 14, "f s"), circle(1236, y, 7, "s1"));
  p.push(circle(1294, y, 26, "s1"), circle(1294, y, 20, "f s"), circle(1294, y, 12, "s1"));
  const lobes: RPt[] = Array.from({ length: 24 }, (_, i) => {
    const [x, yy] = polar(1352, y, i % 2 ? 15.5 : 19.5, i * 15);
    return [x, yy, 2.5];
  });
  p.push(circle(1352, y, 25, "s1"), path(rounded(lobes, 2.5), "f s"), circle(1352, y, 8, "s1"));
  let ridges = "";
  for (let i = 0; i < 16; i++) {
    const [a0, b0] = polar(1410, y, 11.5, i * 22.5), [a1, b1] = polar(1410, y, 17, i * 22.5);
    ridges += `M${r2(a0)} ${r2(b0)}L${r2(a1)} ${r2(b1)}`;
  }
  p.push(circle(1410, y, 24, "s1"), circle(1410, y, 18, "f s"), path(ridges, "s1"), circle(1410, y, 6, "s"));
  [["CARB HT", 1236], ["THROTTLE", 1294], ["PROP", 1352], ["MIXTURE", 1410]].forEach(([s, x]) => p.push(T(x as number, 1066, s as string, 6.5)));
  p.push(T(1492, 1006, "COWL FLAPS", 6), rect(1462, 1014, 14, 56, "s1", 7), path("M1480 1022h8M1480 1062h8", "s1"));
  p.push(T(1494, 1022, "OPEN", 6, "start"), T(1494, 1062, "CLOSED", 6, "start"), rect(1450, 1015, 38, 14, "f s", 6));
  return p.join("");
}

/** Jump-light lamp: bezel, lens and Fresnel rings (no slot or cross, so it can't read as a screw). */
function lamp(x: number, y: number, r: number) {
  return circle(x, y, r, "f s") + circle(x, y, r * 0.66, "s1") + circle(x, y, r * 0.36, "s1") + path(arc(x, y, r * 0.51, 292, 338), "s1");
}

/** Jump-light box sitting on the glareshield above the stack. */
function jumpBox(rnd: () => number) {
  const p: string[] = [path(P([[1386, 504], [1368, 501], [1368, 576], [1386, 582]], true), "f s"), rect(1386, 504, 156, 78, "f s", 6)];
  p.push(rect(1392, 510, 144, 66, "s1", 4));
  p.push(T(1401, 521, "JUMP LIGHT", 9, "start", "tm"));
  for (const [x, s] of [[1421, "DOOR"], [1471, "GRN/RED"]] as [number, string][]) p.push(lamp(x, 545, 12.5), T(x, 567, s, 8, "middle", "tm"));
  p.push(path("M1505 557V529H1529V557", "s1"), rect(1511, 532, 12, 22, "s1", 3), line(1517, 543, 1522, 533, "s"), T(1517, 567, "ARM", 8, "middle", "tm"));
  p.push(screw(1529, 517, 2.2, rnd));
  return p.join("");
}

/* ───────────────────────────── front view ───────────────────────────── */

/**
 * Three-blade constant-speed prop, same hooks/classes as the kit's prop(): a faint disc plus a
 * data-part="prop" group the engine spins. Blades are tapered outlines, phased so two show in a V.
 */
function prop182(cx: number, cy: number, rx: number, ry: number) {
  const prof: [number, number][] = [[0.14, 8], [0.3, 15], [0.5, 16], [0.7, 14], [0.86, 10], [0.96, 5]];
  const blades = [60, 180, 300].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const at = (t: number, w: number): Pt => {
      const x = cx + Math.sin(a) * rx * t, y = cy - Math.cos(a) * ry * t;
      return [x + Math.cos(a) * w, y + Math.sin(a) * w];
    };
    const outline: Pt[] = [...prof.map(([t, w]) => at(t, -w * 0.8)), at(1, 0), ...prof.slice().reverse().map(([t, w]) => at(t, w))];
    return path(smoothPath(outline, true), "s1") + path(P([at(0.2, 2), at(0.92, 1)]), "s1 dim");
  });
  return g({}, el("ellipse", { cx, cy, rx, ry, class: "s1 dim prop-disc" }), g({ "data-part": "prop", "data-cx": cx, "data-cy": cy }, ...blades));
}

/** Windshield bottom / glareshield top (an arch: the centre of the windshield is farthest away). */
const GS = (x: number) => 552 + 46 * ((x - 1150) / 850) ** 2;
/** Windshield top edge (sags toward the middle: the corners are closer to the eye). */
const TE = (x: number) => 62 + 24 * (1 - ((x - 1000) / 830) ** 2);
const LIP = (x: number) => GS(x) + 34 - (6 * (x - 300)) / 1400;

/** Whiskey compass hanging from the windshield bow: heading 360, so N under the lubber line. */
function compass() {
  const o: string[] = [path(P([[1288, 72], [1312, 72], [1308, 96], [1292, 96]], true), "f s"), rect(1254, 94, 92, 46, "f s", 10), rect(1266, 104, 68, 24, "scr s1", 4)];
  let ct = "";
  for (let d = -40; d <= 40; d += 5) {
    const x = 1300 + d * 0.8;
    ct += `M${r2(x)} ${d % 30 === 0 ? 120 : d % 10 === 0 ? 123 : 125}V128`;
  }
  // the lubber line stays below the numerals so the N under it reads cleanly
  o.push(path(ct, "s1"), T(1276, 112, "33", 8.5, "middle", "tm"), T(1300, 112, "N", 9.5, "middle", "tm"), T(1324, 112, "3", 8.5, "middle", "tm"), line(1300, 118, 1300, 131, "s"), path("M1296 104h8l-4 5z", "f s1"));
  o.push(rect(1352, 98, 36, 38, "f s1", 3), path("M1357 108h26M1357 116h26M1357 124h20", "s1"));
  return o.join("");
}

function front() {
  const rnd = rng(182);
  const o: string[] = [];

  // propeller (behind everything: cowling and frame hide the hub and lower disc)
  o.push(prop182(1100, 594, 452, 432));

  // cowling hump over the glareshield
  const cowl: Pt[] = [[560, 650], [650, 590], [770, 538], [900, 501], [1020, 484], [1100, 479], [1180, 481], [1300, 492], [1440, 518], [1560, 560], [1660, 630]];
  o.push(path(smoothPath(cowl) + "L1660 720L560 720Z", "f s"));
  o.push(path(smoothPath([[700, 592], [850, 532], [1000, 503], [1100, 497], [1250, 506], [1420, 538], [1560, 590]]), "s1"));
  o.push(path(smoothPath([[820, 604], [960, 550], [1100, 529], [1260, 539], [1420, 584]]), "s1 dim"));
  o.push(line(1100, 479, 1146, 600, "s1"), path(rounded([[990, 514], [1052, 511], [1058, 535], [994, 539]], 5), "s1"));
  for (const [x, y] of [[850, 532], [1000, 503], [1250, 506], [1420, 538]] as Pt[]) o.push(circle(x, y, 2.4, "s1"));
  o.push(path(smoothPath(curve(830, 1480, 6, (x) => GS(x) - 13)), "s1"));

  // cabin frame: one opaque sheet with the windshield and both door windows cut out
  const ws = rounded(
    [
      [176, TE(176), 34],
      ...curve(330, 1650, 10, TE).map(([x, y]) => [x, y, 70] as RPt),
      [1806, TE(1806), 34],
      [1704, GS(1704), 24],
      ...curve(1580, 420, 8, GS).map(([x, y]) => [x, y, 80] as RPt),
      [304, GS(304), 24],
    ],
    30,
  );
  const lw = rounded([[0, 26, 0], [94, 80, 20], [222, 606, 18], [0, 700, 0]], 18);
  const rw = rounded([[1858, 64, 18], [1920, 36, 0], [1920, 618, 0], [1756, 578, 18]], 18);
  o.push(path(`M0 0H1920V1080H0Z${ws}${lw}${rw}`, "f s", { "fill-rule": "evenodd" }));

  // windshield seal, posts, headliner
  o.push(path(ws, "s1", { transform: "translate(990 330) scale(1.012 1.035) translate(-990 -330)" }));
  o.push(line(135, 71, 263, 602, "s1"), rivets(141, 110, 257, 580, 9), line(1832, 64, 1730, 576, "s1"), rivets(1826, 100, 1736, 548, 8, 2));
  o.push(path(smoothPath(curve(200, 1780, 8, (x) => TE(x) - 26)), "s1"));
  for (const [x, y, r] of [[150, 30, 20], [1882, 22, 16]]) o.push(circle(x, y, r, "f s"), circle(x, y, r * 0.55, "s1"), line(x - r * 0.55, y, x + r * 0.55, y, "s1"));
  o.push(line(184, 58, 210, 58, "s"), circle(184, 58, 5, "f s"), rect(206, 46, 400, 52, "f s", 12), rect(218, 56, 376, 32, "s1", 8), circle(590, 72, 4, "s1"));
  o.push(line(1700, 60, 1730, 60, "s"), circle(1730, 60, 5, "f s"), rect(1404, 50, 300, 48, "f s", 12), rect(1416, 59, 276, 30, "s1", 8), circle(1420, 74, 4, "s1"));
  o.push(circle(388, 124, 19, "f s"), path(ticks(388, 124, 12, 17, -120, 120, 8), "s1"), line(388, 124, ...polar(388, 124, 14, 40), "s"), T(388, 132, "°C", 5.5));
  o.push(compass());

  // door trim either side
  o.push(line(222, 622, 0, 718, "s1"), path(rounded([[0, 846], [150, 790], [164, 808], [0, 878]], 10), "f s"));
  o.push(path(rounded([[40, 930], [118, 905], [122, 919], [44, 944]], 6), "f s"), circle(50, 936, 5, "s1"), path(smoothPath([[0, 984], [70, 962], [128, 948]]), "s1"));
  o.push(line(1756, 594, 1920, 634, "s1"), path(rounded([[1872, 760], [1920, 772], [1920, 800], [1866, 786]], 8), "f s"));

  // instrument panel face + glareshield with its padded lip
  o.push(path(P([[252, LIP(252) + 4], ...curve(252, 1746, 12, (x) => LIP(x) + 4), [1852, 1080], [118, 1080]], true), "f s"));
  const shield: RPt[] = [...curve(226, 1764, 16, GS), ...curve(1764, 226, 16, (x) => LIP(x) + 14)].map(([x, y], i) => [x, y, i % 17 === 0 || i % 17 === 16 ? 12 : 0]);
  o.push(path(rounded(shield, 0), "f s"));
  o.push(path(P(curve(232, 1760, 16, LIP)), "s"), path(P(curve(240, 1756, 16, (x) => LIP(x) + 7)), "s1"));
  for (const [x0, x1] of [[470, 590], [610, 730], [1570, 1690]]) o.push(path(rounded([[x0, GS(x0) + 9], [x1, GS(x1) + 9], [x1, GS(x1) + 14], [x0, GS(x0) + 14]], 2.5), "s1"));
  let stitch = "";
  for (let x = 250; x < 1736; x += 13) stitch += `M${r2(x)} ${r2(LIP(x) - 7)}L${r2(x + 6.5)} ${r2(LIP(x + 6.5) - 7)}`;
  o.push(path(stitch, "s1"));

  // sub-panels
  o.push(rect(508, 628, 680, 340, "s1", 18), rect(292, 654, 210, 306, "s1", 12), rect(278, 976, 426, 88, "s1", 10));
  o.push(rect(1198, 616, 344, 376, "s1", 8), rect(1556, 624, 196, 344, "s1", 12));
  for (const [x, y] of [[520, 640], [1176, 640], [1210, 628], [1530, 628], [1568, 636], [1740, 636]] as Pt[]) o.push(screw(x, y, 3.2, rnd));

  // flight instruments
  o.push(leftColumn(rnd), manifold(596, 711, 62), tach(596, 879, 62));
  o.push(asi(764, 711, 66), ai(932, 711, 66), altimeter(1100, 711, 66));
  o.push(turnCoord(764, 879, 66), dg(932, 879, 66), vsi(1100, 879, 66));

  // stack
  o.push(rect(1208, 622, 324, 24, "s1", 4), T(1222, 634, "ALT 13,500", 12, "start", "tm"), T(1520, 634, "JUMP RUN 360°", 7.5, "end"));
  o.push(audioPanel(1205, 652, 330, 42), gps(1205, 702, 330, 160), navcom(1205, 870, 330, 58), xpdr(1205, 936, 330, 50));
  o.push(rightPanel(), engineControls());

  // yoke: static shaft + collar, then the rotating wheel
  o.push(el("ellipse", { cx: 932, cy: 974, rx: 36, ry: 13, class: "f s" }), el("ellipse", { cx: 932, cy: 974, rx: 22, ry: 7, class: "s1" }));
  o.push(path("M916 974V1042H948V974", "f s"), yoke182(932, 1042));

  o.push(jumpBox(rnd));
  return svg(...o);
}

/* ───────────────────────────── side view: the jump door ───────────────────────────── */

/** Skydiver's altimeter on the rear sidewall: 0–15 ×1,000 ft (24° per 1,000), hatched 0–3 pull zone, reads 13,500. */
function jumpAltimeter(cx: number, cy: number, r: number) {
  const A = (kft: number) => kft * 24;
  const p: string[] = [mount(cx, cy, r), circle(cx, cy, r + 7, "f s"), circle(cx, cy, r, "face s1")];
  // pull zone: hatched band 0–3,000 ft, the hard deck (0–2,000) hatched twice as dense
  let hatch = "";
  for (let d = 1.5; d < A(3); d += d < A(2) ? 3 : 6) {
    const [x0, y0] = polar(cx, cy, r - 13, d), [x1, y1] = polar(cx, cy, r - 2, d + 4.5);
    hatch += `M${r2(x0)} ${r2(y0)}L${r2(x1)} ${r2(y1)}`;
  }
  p.push(path(arc(cx, cy, r - 13, 0, A(3)), "s1"), line(...polar(cx, cy, r - 13, A(3)), ...polar(cx, cy, r - 2, A(3)), "s1"), path(hatch, "s1"));
  p.push(path(ticks(cx, cy, r - 5, r - 2, A(0.5), A(14.5), 14), "s1"), path(ticks(cx, cy, r - 9, r - 2, A(1), A(14), 13), "s"), line(...polar(cx, cy, r - 14, 0), ...polar(cx, cy, r - 2, 0), "s3"));
  for (let k = 0; k <= 14; k++) {
    const [x, y] = polar(cx, cy, r - 22, A(k));
    p.push(T(x, y, String(k), k > 9 ? 8.5 : 9.5, "middle", "tm"));
  }
  p.push(T(cx, cy + r * 0.4, "×1000 FT", 6));
  // big skydiving pointer, fixed at 13,500 (24° × 13.5 = 324°)
  const L = r - 9;
  p.push(g({ transform: `rotate(${A(13.5)} ${cx} ${cy})` }, path(`M${cx - 4} ${cy + 9}L${cx - 2.6} ${cy - L * 0.72}L${cx} ${cy - L}L${cx + 2.6} ${cy - L * 0.72}L${cx + 4} ${cy + 9}Z`, "f s")));
  p.push(circle(cx, cy, 5.5, "f s"), circle(cx, cy, 2, "s1"));
  return g({}, ...p);
}

function side() {
  const rnd = rng(1820);
  const o: string[] = [];

  // OUTSIDE, seen through the opening: wing underside, lift strut and step (solid, so the world hides
  // behind them), then the roll-up door over it all. One static group clipped to the opening.
  const out: string[] = [];
  const LE = (y: number) => 500 + (360 * (y + 20)) / 320, TEw = (y: number) => 1900 - (720 * (y + 20)) / 320, HG = (y: number) => 1592 - (482 * (y + 20)) / 320;
  out.push(path(P([[LE(0), 0], [TEw(0), 0], [1180, 300]]) + "Q1020 316 860 300Z", "f s"));
  out.push(line(HG(0), 0, 1110, 300, "s1"), line(HG(150), 150, TEw(150), 150, "s1"));
  out.push(path("M860 300Q1020 332 1180 300Q1020 316 860 300Z", "f s1"), line(LE(40) + 10, 40, LE(296) + 6, 296, "s1 dim")); // tip cap: solid too
  out.push(line(922.25, 0, 956, 300, "s1 dim"), line(1322, 0, 1052, 300, "s1 dim"));
  for (const y of [70, 130, 210]) out.push(line(LE(y), y, HG(y), y, "s1 dim"));
  const W: Pt = [1050, 270], N: Pt = [1560, 600];
  const len = Math.hypot(N[0] - W[0], N[1] - W[1]), nx = -(N[1] - W[1]) / len, ny = (N[0] - W[0]) / len;
  out.push(path(P([[W[0] + nx * 7, W[1] + ny * 7], [N[0] + nx * 22, N[1] + ny * 22], [N[0] - nx * 22, N[1] - ny * 22], [W[0] - nx * 7, W[1] - ny * 7]], true), "f s"));
  out.push(line(W[0], W[1], N[0], N[1], "s1 dim"), rect(1034, 258, 32, 16, "f s", 4));
  out.push(path(P([[1110, 676], [1250, 676], [1236, 654], [1124, 654]], true), "f s"), rect(1110, 676, 140, 7, "f s", 2));
  out.push(path("M1126 660H1234M1120 666H1240M1115 671H1245", "s1"), path("M1172 683L1166 700M1188 683L1194 700", "s"));

  // the roll-up door: Plexiglas slats in side tracks
  const door: string[] = [rect(446, 150, 1058, 562, "f s", 6, { "fill-opacity": 0.9 })];
  for (let k = 1; k <= 11; k++) {
    const y = 150 + k * 43.17;
    door.push(line(466, y, 1484, y, "s1"), rect(448, y - 4, 16, 8, "f s1", 2), rect(1486, y - 4, 16, 8, "f s1", 2));
  }
  door.push(line(560, 400, 690, 250, "s1 dim"), line(586, 410, 716, 260, "s1 dim"), line(1296, 604, 1396, 488, "s1 dim"), line(1318, 610, 1418, 494, "s1 dim"));
  door.push(T(960, 646, "OPEN ON GREEN · CLOSED BELOW 1,000 FT", 9));
  door.push(rect(446, 668, 1058, 44, "f s", 6), path("M900 682V697H1020V682", "s3"), circle(476, 690, 5, "f s"), circle(1474, 690, 5, "f s"));

  o.push(el("clipPath", { id: "c182-door" }, rect(446, 150, 1058, 562, "")));
  o.push(g({ "clip-path": "url(#c182-door)" }, ...out, g({ "data-part": "door" }, ...door)));

  // cabin frame with the door opening, the rear side window and a sliver of windshield cut out
  const opening = rounded([[470, 160, 44], [1480, 160, 44], [1480, 700, 16], [470, 700, 16]], 30);
  const rear = rounded([[1612, 222, 30], [1846, 250, 36], [1862, 520, 30], [1622, 548, 26]], 30);
  const wsl = rounded([[0, 40, 0], [262, 70, 26], [206, 452, 20], [0, 488, 0]], 20);
  o.push(path(`M0 0H1920V1080H0Z${opening}${rear}${wsl}`, "f s", { "fill-rule": "evenodd" }));
  o.push(path(rounded([[460, 150, 54], [1490, 150, 54], [1490, 710, 24], [460, 710, 24]], 30), "s1"));
  o.push(path(rounded([[1602, 212, 38], [1856, 240, 44], [1872, 528, 38], [1612, 560, 34]], 30), "s1"));
  o.push(path(rounded([[0, 30, 0], [272, 60, 34], [214, 462, 26], [0, 498, 0]], 20), "s1"));

  // door tracks running up into the headliner
  const ft = "M444 700V196Q444 150 404 128L184 6", rt = "M1506 700V196Q1506 150 1546 128L1766 6";
  o.push(path(ft, "s1"), path(ft, "s1", { transform: "translate(-12 0)" }), path(rt, "s1"), path(rt, "s1", { transform: "translate(12 0)" }));

  // headliner: seams converging on the door, spar carry-through, dome light, grab bar
  o.push(line(760, 140, 663, 0, "s1 dim"), line(960, 140, 960, 0, "s1 dim"), line(1160, 140, 1257, 0, "s1 dim"));
  o.push(line(330, 56, 1610, 56, "s1"), line(318, 70, 1622, 70, "s1"));
  o.push(el("ellipse", { cx: 960, cy: 30, rx: 46, ry: 13, class: "f s" }), el("ellipse", { cx: 960, cy: 30, rx: 30, ry: 7, class: "s1" }));
  o.push(path("M772 116V146H790V116", "f s"), path("M1250 116V146H1268V116", "f s"), rect(740, 103, 560, 15, "f s", 7.5));
  o.push(line(752, 107, 1288, 107, "s1 dim"), path("M1005 104v13M1035 104v13", "s1"), circle(781, 140, 2.5, "s1"), circle(1259, 140, 2.5, "s1"));

  // jumpers' light above the forward corner of the door, where everyone on the floor can see it
  o.push(rect(468, 76, 236, 64, "f s", 7), rect(475, 83, 222, 50, "s1", 4));
  for (const [x, s] of [[512, "RED"], [578, "GREEN"]] as [number, string][]) o.push(lamp(x, 102, 16), T(x, 126, s, 8, "middle", "tm"));
  o.push(T(650, 101, "JUMP", 9, "middle", "tm"), T(650, 114, "LIGHT", 9, "middle", "tm"));
  o.push(screw(482, 90, 2.2, rnd), screw(690, 90, 2.2, rnd), screw(482, 126, 2.2, rnd), screw(690, 126, 2.2, rnd));

  // forward door post: placard (wholly left of the phone crop), rivets; panel end and glareshield beyond
  o.push(rect(262, 286, 92, 44, "s1", 4), T(308, 300, "DOOR CLOSED", 7.5, "middle", "tm"), T(308, 316, "BELOW 1,000 FT", 7.5));
  o.push(rivets(414, 370, 414, 670, 7, 2.4));
  o.push(path(P([[0, 488], [206, 452], [238, 486], [0, 530]], true), "f s"), path(P([[0, 530], [238, 486], [240, 500], [0, 546]], true), "f s"));
  o.push(path(P([[0, 546], [240, 500], [240, 742], [0, 860]], true), "f s"), path(P([[56, 604], [204, 578], [204, 652], [56, 702]], true), "s1"));
  o.push(path(P([[166, 594], [192, 589], [192, 598], [166, 603]], true), "f s"), el("ellipse", { cx: 130, cy: 556, rx: 9, ry: 15, class: "f s" }), el("ellipse", { cx: 130, cy: 556, rx: 4.5, ry: 8, class: "s1" }));
  o.push(path("M60 884l150 -56M60 898l150 -56M60 912l150 -56M60 926l150 -56", "s1"));

  // aft door post: grab handle; placard and the jumpers' altimeter on the rear sidewall (right of the phone crop)
  o.push(rect(1532, 292, 32, 14, "f s", 4), rect(1532, 530, 32, 14, "f s", 4), rect(1540, 300, 16, 236, "f s", 8));
  o.push(screw(1548, 299, 2.6, rnd), screw(1548, 537, 2.6, rnd));
  o.push(rect(1574, 584, 86, 40, "s1", 4), T(1617, 597, "SEAT BELTS ON", 6.5, "middle", "tm"), T(1617, 611, "BELOW 1,000 FT", 6.5));
  o.push(jumpAltimeter(1754, 628, 54));

  // floor: sill, seams, empty right-seat rails, jumpers' floor belts
  o.push(line(0, 706, 452, 706, "s1"), line(1498, 706, 1920, 706, "s1"), rect(452, 700, 1046, 18, "f s", 3), rivets(482, 709, 1468, 709, 15, 2.2));
  for (const x of [560, 760, 1160, 1360]) o.push(line(x, 718, x + (x - 960) * 1.257, 1080, "s1"));
  let h1 = "", h2 = "";
  for (let x = 470; x <= 1446; x += 34) h1 += `M${x} 788h8v4h-8z`;
  for (let x = 276; x <= 1640; x += 46) h2 += `M${x} 927h11v6h-11z`;
  o.push(rect(450, 785, 1020, 10, "f s", 5), path(h1, "s1"), rect(252, 923, 1416, 14, "f s", 7), path(h2, "s1"));
  const belt = (ax: number, bx: number, y: number, bucX: number, by: number, w: number, s: number) => [
    el("ellipse", { cx: ax, cy: y, rx: 16 * s, ry: 6 * s, class: "f s" }),
    el("ellipse", { cx: bx, cy: y, rx: 16 * s, ry: 6 * s, class: "f s" }),
    path(smoothPath([[ax + 6, y - w / 2], [lerp(ax, bucX, 0.5), lerp(y, by, 0.45) - w / 2], [bucX - 2, by - w / 2]]), "s"),
    path(smoothPath([[ax + 2, y + w / 2], [lerp(ax, bucX, 0.5), lerp(y, by, 0.45) + w / 2], [bucX - 2, by + w / 2]]), "s"),
    path(smoothPath([[bx - 6, y - w / 2], [lerp(bx, bucX + 36 * s, 0.5), lerp(y, by, 0.45) - w / 2], [bucX + 36 * s, by - w / 2]]), "s"),
    path(smoothPath([[bx - 2, y + w / 2], [lerp(bx, bucX + 36 * s, 0.5), lerp(y, by, 0.45) + w / 2], [bucX + 36 * s, by + w / 2]]), "s"),
    rect(bucX - 2, by - w / 2 - 5 * s, 40 * s, w + 10 * s, "f s", 4),
    rect(bucX + 6 * s, by - w / 2, 24 * s, w, "s1", 2),
  ];
  o.push(...belt(640, 1280, 856, 896, 878, 12, 1), ...belt(520, 1400, 1012, 924, 1044, 16, 1.3));
  return svg(...o);
}

export function c182(): CockpitArt {
  return { id: "c182", front: front(), side: { dir: "right", svg: side() } };
}
