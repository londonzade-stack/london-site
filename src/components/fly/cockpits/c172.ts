/**
 * Cessna 172 Skyhawk — left seat, taxiing at KJAX.
 *
 * FRONT: steam-gauge panel — six pack with the VOR / tach column, engine strip, clock and suction,
 * centre radio stack (audio, two NAV/COMs, GPS moving map, transponder), switch row with the key,
 * push-pull carb heat / throttle / mixture, flap lever, trim wheel and fuel selector, both yokes,
 * whiskey compass, OAT gauge, sun visors and fresh-air vents, the cowling hump and the two-blade prop.
 * The headliner band (visors, overhead console, vents) is drawn dim on purpose: the site HUD sits on
 * art y 0–70, so the windshield frame is the first bright line.
 * SIDE (left): the pilot's door window — the wing underside in true perspective (ribs, flap, aileron,
 * tip, fuel vent), the lift strut crossing the glass, door trim with armrest, handle and the window latch.
 * Everything outside the glass is clipped to the window, so nothing paints above the cabin on phones.
 *
 * Needles (engine: deg = data-from + (data-to − data-from) · norm):
 *   asi 0…360 (1.8°/kt, 0 kt straight up) · alt / alt2 0…360 · vsi −270…90 (0 fpm at 9 o'clock)
 *   rpm −107.8…70.6 on a 0–3500 dial (idle ≈ 700, full ≈ 2550) · hdg = card 0…−360 · turn −30…30
 * Attitude: data-ppd 0.17 (the engine shifts pitch · ppd · 10 px → 1.7 px per degree).
 */
import { arc, circle, el, g, line, path, polar, rect, svg, text } from "../art/svg";
import type { Attrs } from "../art/svg";
import type { CockpitArt } from "../types";

type Pt = [number, number];
type V3 = [number, number, number];

const RAD = Math.PI / 180;
const n = (v: number) => +v.toFixed(2);
const P = (x: number, y: number) => `${n(x)} ${n(y)}`;
const uid = (s: string) => `c172-${s}`;

/** Polyline / polygon path through points. */
const pl = (pts: Pt[], close = false) => pts.map(([x, y], i) => `${i ? "L" : "M"}${P(x, y)}`).join("") + (close ? "Z" : "");

function steps(from: number, to: number, step: number) {
  const out: number[] = [];
  for (let v = from; v <= to + 1e-6; v += step) out.push(+v.toFixed(4));
  return out;
}

/** Radial ticks merged into one path (one shape that draws as a sweep around the dial). */
const ticks = (cx: number, cy: number, r0: number, r1: number, degs: number[]) =>
  degs.map((d) => `M${P(...polar(cx, cy, r0, d))}L${P(...polar(cx, cy, r1, d))}`).join("");

/* ================================================================== small parts */

function screw(x: number, y: number, r = 4.2, deg = 35) {
  return g({}, circle(x, y, r, "f s1"), line(...polar(x, y, r * 0.72, deg), ...polar(x, y, r * 0.72, deg + 180), "s1"));
}

/** Knurled knob (baro set, OBS, heading bug, crowns). */
function knurl(cx: number, cy: number, r: number) {
  return g({}, circle(cx, cy, r, "f s"), path(ticks(cx, cy, r - 3, r, steps(0, 345, 15)), "s1"), circle(cx, cy, r * 0.42, "s1"));
}

/** Diagonal offset of an instrument's corner screws / adjustment knobs from its centre. */
const screwK = (r: number) => (r + 14.7) * Math.SQRT1_2;
const knobK = (r: number) => (r + 20) * Math.SQRT1_2;

/** Panel cut-out for a round instrument: bezel, glass lip, face and the four corner screws
 * (corners: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left; skipped corners carry a knob). */
function mount(cx: number, cy: number, r: number, skip: number[] = []) {
  const k = screwK(r);
  const out = [circle(cx, cy, r + 9, "f s"), circle(cx, cy, r + 3.5, "s1"), circle(cx, cy, r, "face s1")];
  ([[-k, -k], [k, -k], [k, k], [-k, k]] as Pt[]).forEach(([dx, dy], i) => {
    if (!skip.includes(i)) out.push(screw(cx + dx, cy + dy, 4.2, 25 + i * 50));
  });
  return out.join("");
}

interface NeedleOpts {
  name?: string;
  from?: number;
  to?: number;
  len: number;
  deg: number;
  w?: number;
  tail?: number;
}

/** Sword needle, drawn pointing up and rotated to `deg` (gauge degrees). */
function needle(cx: number, cy: number, o: NeedleOpts) {
  const w = o.w ?? 3, tail = o.tail ?? o.len * 0.22;
  const d = `M${P(cx - w, cy + tail)}L${P(cx - w * 0.7, cy - o.len * 0.8)}L${P(cx, cy - o.len)}L${P(cx + w * 0.7, cy - o.len * 0.8)}L${P(cx + w, cy + tail)}Z`;
  const a: Attrs = { transform: `rotate(${n(o.deg)} ${n(cx)} ${n(cy)})` };
  if (o.name) Object.assign(a, { "data-needle": o.name, "data-cx": cx, "data-cy": cy, "data-from": o.from ?? -135, "data-to": o.to ?? 135 });
  return g(a, path(d, "f s"));
}

const hub = (cx: number, cy: number) => circle(cx, cy, 6.5, "f s") + circle(cx, cy, 2.2, "s1");

/** Top-view aircraft silhouette pointing up (heading indicator lubber). */
function planform(cx: number, cy: number, s: number) {
  const half: Pt[] = [[0, -1], [0.09, -0.86], [0.1, -0.3], [1, -0.17], [1, -0.04], [0.1, 0.02], [0.06, 0.62], [0.36, 0.72], [0.36, 0.84], [0, 0.82]];
  const right = half.map(([u, v]) => [cx + u * s, cy + v * s] as Pt);
  const left = half.slice(1, -1).reverse().map(([u, v]) => [cx - u * s, cy + v * s] as Pt);
  return pl([...right, ...left], true);
}

/* ================================================================== flight instruments */

function airspeed(cx: number, cy: number, r: number) {
  const A = (kt: number) => kt * 1.8;
  const out = [mount(cx, cy, r)];
  out.push(path(arc(cx, cy, r - 16, A(33), A(85)), "s")); // flap range (white arc)
  out.push(path(arc(cx, cy, r - 6, A(44), A(129)), "s3")); // normal range (green arc)
  out.push(path(arc(cx, cy, r - 3.5, A(129), A(163)), "s1"), path(arc(cx, cy, r - 8.5, A(129), A(163)), "s1")); // caution range
  out.push(line(...polar(cx, cy, r - 18, A(163)), ...polar(cx, cy, r - 1, A(163)), "s3")); // Vne
  out.push(path(ticks(cx, cy, r - 7, r - 1, steps(45, 175, 10)), "s1"));
  out.push(path(ticks(cx, cy, r - 12, r - 1, steps(40, 180, 10)), "s"));
  for (const v of steps(40, 160, 20)) out.push(text(...polar(cx, cy, r - 25, A(v)), String(v), { size: 12, cls: "t" }));
  out.push(text(cx, cy + r * 0.32, "AIRSPEED", { size: 5.4, cls: "tm dim" }), text(cx, cy + r * 0.42, "KNOTS", { size: 5.4, cls: "tm dim" }));
  out.push(needle(cx, cy, { name: "asi", from: 0, to: 360, len: r - 8, deg: 0 }), hub(cx, cy));
  return g({}, ...out);
}

function attitude(cx: number, cy: number, r: number) {
  const id = uid("ai");
  const rc = r - 12, k = 1.7, W = r * 3;
  const card: string[] = [rect(cx - W, cy - W, W * 2, W, "face"), rect(cx - W, cy, W * 2, W, "f")];
  for (const a of [-60, -36, -14, 14, 36, 60]) card.push(line(cx + Math.tan(a * RAD) * 4, cy + 1.5, cx + Math.tan(a * RAD) * r, cy + r, "s1"));
  card.push(line(cx - W, cy, cx + W, cy, "s"));
  for (const p of [5, 10, 15, 20]) {
    const y = cy - p * k, hw = p % 10 ? 7 : 15;
    card.push(line(cx - hw, y, cx + hw, y, "s1"));
    if (!(p % 10)) card.push(text(cx - hw - 7, y, String(p), { size: 5.5, cls: "tm dim" }), text(cx + hw + 7, y, String(p), { size: 5.5, cls: "tm dim" }));
  }
  card.push(path(`M${P(cx, cy - rc + 1)}l-5.5 10h11z`, "f s")); // sky pointer
  const out = [
    mount(cx, cy, r),
    el("clipPath", { id }, circle(cx, cy, rc, "")),
    g({ "clip-path": `url(#${id})` }, g({ "data-part": "attitude", "data-cx": cx, "data-cy": cy, "data-ppd": 0.17 }, ...card)),
    circle(cx, cy, rc, "s1"),
  ];
  // fixed bank scale on the case ring
  out.push(path(ticks(cx, cy, rc + 1, r - 1, [-60, -30, 30, 60]), "s"), path(ticks(cx, cy, rc + 1, r - 1, [-90, 90]), "s1"));
  out.push(path(ticks(cx, cy, r - 6, r - 1, [-20, -10, 10, 20]), "s1"));
  for (const d of [-45, 45]) out.push(path(pl([polar(cx, cy, rc + 1.5, d), polar(cx, cy, r - 1.5, d - 4), polar(cx, cy, r - 1.5, d + 4)], true), "s1"));
  out.push(path(`M${P(cx, cy - rc - 1)}L${P(cx - 5, cy - r + 1.5)}H${n(cx + 5)}Z`, "f s")); // zero index
  // miniature airplane on its stand: wing bars with dropped inner ends and a centre dot, over a dark
  // halo that cuts the horizon line, so at rest the symbol still reads as an object sitting on it
  out.push(path(`M${P(cx - 5, cy + rc)}L${P(cx - 1.6, cy + 6)}H${n(cx + 1.6)}L${P(cx + 5, cy + rc)}`, "f s1"));
  const wings = [-1, 1].map((sg) => `M${P(cx + sg * r * 0.6, cy)}H${n(cx + sg * r * 0.25)}L${P(cx + sg * r * 0.15, cy + r * 0.085)}`).join("");
  out.push(path(wings, "", { fill: "none", stroke: "#050506", "stroke-width": 9, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  out.push(circle(cx, cy, 7.5, "f"), path(wings, "s3"), circle(cx, cy, 3.6, "f s"));
  out.push(knurl(cx, cy + r + 14, 7));
  return g({}, ...out);
}

function altimeter(cx: number, cy: number, r: number) {
  const out = [mount(cx, cy, r, [3])];
  out.push(path(ticks(cx, cy, r - 7, r - 1, steps(0, 352.8, 7.2).filter((_, i) => i % 5)), "s1"));
  out.push(path(ticks(cx, cy, r - 13, r - 1, steps(0, 324, 36)), "s"));
  for (let i = 0; i < 10; i++) out.push(text(...polar(cx, cy, r - 24, i * 36), String(i), { size: 13, cls: "t" }));
  out.push(rect(cx + r * 0.24, cy - 7, r * 0.38, 14, "scr s1", 2), text(cx + r * 0.43, cy, "29.92", { size: 6.6, cls: "tm" }));
  out.push(text(cx, cy - r * 0.34, "ALT", { size: 6.5, cls: "tm dim" }), text(cx - r * 0.02, cy + r * 0.32, "100 FT", { size: 5.8, cls: "tm dim" }));
  out.push(needle(cx, cy, { name: "alt2", from: 0, to: 360, len: r * 0.5, w: 5, tail: 9, deg: 1 }));
  out.push(needle(cx, cy, { name: "alt", from: 0, to: 360, len: r - 9, w: 2.6, deg: 11 }), hub(cx, cy));
  const k = knobK(r);
  out.push(knurl(cx - k, cy + k, 11));
  return g({}, ...out);
}

function cdi(cx: number, cy: number, r: number) {
  const out = [mount(cx, cy, r, [3])];
  const rc = r - 3;
  out.push(path(ticks(cx, cy, rc - 5, rc, steps(10, 350, 10).filter((v) => v % 30)), "s1"), path(ticks(cx, cy, rc - 9, rc, steps(0, 330, 30)), "s"));
  ["N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33"].forEach((l, i) => {
    const d = i * 30, [x, y] = polar(cx, cy, rc - 17, d);
    out.push(text(x, y, l, { size: l.length > 1 ? 7.5 : 8.5, cls: "t dim", a: { transform: `rotate(${d} ${n(x)} ${n(y)})` } }));
  });
  for (let i = -4; i <= 4; i++) if (i) out.push(circle(cx + i * r * 0.105, cy, 1.9, "s1"));
  out.push(circle(cx, cy, r * 0.09, "s1"));
  out.push(line(cx + 4, cy - r * 0.6, cx + 4, cy + r * 0.56, "s3"));
  out.push(path(`M${P(cx + r * 0.3, cy - r * 0.18)}l7 -10l7 10z`, "s1"), text(cx + r * 0.3 + 7, cy - r * 0.08, "TO", { size: 5, cls: "tm dim" }));
  out.push(rect(cx - r * 0.52, cy - r * 0.36, r * 0.32, r * 0.15, "s1", 1.5), text(cx - r * 0.36, cy - r * 0.285, "NAV", { size: 5, cls: "tm dim" }));
  out.push(text(cx - r * 0.3, cy + r * 0.3, "VOR 1", { size: 5.4, cls: "tm dim" }));
  out.push(path(`M${P(cx, cy - r + 1)}l-5 9h10z`, "f s"), path(`M${P(cx, cy + r - 1)}l-4 -7h8z`, "s1"));
  const k = knobK(r);
  out.push(knurl(cx - k, cy + k, 11), text(cx - k, cy + k + 20, "OBS", { size: 6.5, cls: "tm dim" }));
  return g({}, ...out);
}

function turnCoordinator(cx: number, cy: number, r: number) {
  const out = [mount(cx, cy, r)];
  out.push(path(ticks(cx, cy, r - 13, r - 1, [-90, 90, -110, 110]), "s"));
  out.push(text(...polar(cx, cy, r - 22, -113), "L", { size: 9, cls: "t" }), text(...polar(cx, cy, r - 22, 113), "R", { size: 9, cls: "t" }));
  out.push(text(cx, cy - r * 0.52, "TURN COORDINATOR", { size: 5, cls: "tm dim" }), text(cx, cy + r * 0.2, "2 MIN", { size: 5.8, cls: "tm dim" }));
  // inclinometer
  const ic = cy - r * 0.15, ir = r * 0.72, ball = polar(cx, ic, ir, 180);
  out.push(path(arc(cx, ic, ir + 5, 157, 203), "s1"), path(arc(cx, ic, ir - 5, 157, 203), "s1"));
  out.push(line(...polar(cx, ic, ir - 5, 157), ...polar(cx, ic, ir + 5, 157), "s1"), line(...polar(cx, ic, ir - 5, 203), ...polar(cx, ic, ir + 5, 203), "s1"));
  out.push(line(cx - 6, ball[1] - 7, cx - 6, ball[1] + 7, "s1"), line(cx + 6, ball[1] - 7, cx + 6, ball[1] + 7, "s1"), circle(ball[0], ball[1], 4.2, "f s"));
  out.push(text(cx, cy + r * 0.82, "NO PITCH INFORMATION", { size: 4.2, cls: "tm dim" }));
  // the little aeroplane (seen from behind) banks with the engine
  const s = r * 0.64;
  const wing = (sg: number) => pl([[cx + sg * 7, cy - 2.4], [cx + sg * s, cy - 1.1], [cx + sg * s, cy + 1.5], [cx + sg * 7, cy + 2.8]], true);
  out.push(
    g(
      { "data-needle": "turn", "data-cx": cx, "data-cy": cy, "data-from": -30, "data-to": 30, transform: `rotate(0 ${n(cx)} ${n(cy)})` },
      path(wing(-1), "f s"),
      path(wing(1), "f s"),
      path(`M${P(cx - 2.6, cy - 7)}L${P(cx - 1.4, cy - 19)}H${n(cx + 1.4)}L${P(cx + 2.6, cy - 7)}Z`, "f s"),
      path(`M${P(cx - 13, cy - 9.5)}H${n(cx + 13)}`, "s"),
      circle(cx, cy, 7.5, "f s"),
    ),
  );
  return g({}, ...out);
}

function headingIndicator(cx: number, cy: number, r: number) {
  const rc = r - 10;
  const card = [circle(cx, cy, rc, "s1"), path(ticks(cx, cy, rc - 5, rc, steps(5, 355, 10)), "s1"), path(ticks(cx, cy, rc - 10, rc, steps(0, 350, 10)), "s")];
  ["N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33"].forEach((l, i) => {
    const d = i * 30, [x, y] = polar(cx, cy, rc - 19, d);
    card.push(text(x, y, l, { size: l.length > 1 ? 10 : 12, cls: "t", a: { transform: `rotate(${d} ${n(x)} ${n(y)})` } }));
  });
  const out = [mount(cx, cy, r, [2, 3])];
  out.push(g({ "data-needle": "hdg", "data-cx": cx, "data-cy": cy, "data-from": 0, "data-to": -360, transform: `rotate(0 ${n(cx)} ${n(cy)})` }, ...card));
  out.push(path(ticks(cx, cy, rc + 2, r - 1, [90, 180, 270]), "s"), path(ticks(cx, cy, rc + 2, r - 1, [45, 135, 225, 315]), "s1"));
  out.push(path(`M${P(cx, cy - rc - 1)}L${P(cx - 5, cy - r + 1)}H${n(cx + 5)}Z`, "f s"));
  out.push(path(planform(cx, cy + 2, r * 0.36), "f s"));
  const k = knobK(r);
  out.push(knurl(cx - k, cy + k, 11), knurl(cx + k, cy + k, 11));
  out.push(text(cx - k, cy + k + 20, "PUSH", { size: 6.5, cls: "tm dim" }), text(cx + k, cy + k + 20, "HDG", { size: 6.5, cls: "tm dim" }));
  return g({}, ...out);
}

/** Vertical speed: 0 at 9 o'clock, ±2000 fpm meeting at 3 o'clock (0.09°/fpm). */
function vsi(cx: number, cy: number, r: number) {
  const A = (fpm: number) => -90 + fpm * 0.09;
  const out = [mount(cx, cy, r)];
  out.push(path(ticks(cx, cy, r - 7, r - 1, steps(-1900, 1900, 100).filter((v) => v % 500).map(A)), "s1"));
  out.push(path(ticks(cx, cy, r - 13, r - 1, steps(-1500, 2000, 500).map(A)), "s"));
  for (const v of [5, 10, 15]) for (const sg of [1, -1]) out.push(text(...polar(cx, cy, r - 24, A(sg * v * 100)), String(v), { size: 11.5, cls: "t" }));
  out.push(text(...polar(cx, cy, r - 24, A(0)), "0", { size: 12.5, cls: "t" }), text(...polar(cx, cy, r - 24, A(2000)), "20", { size: 11.5, cls: "t" }));
  out.push(text(...polar(cx, cy, r * 0.5, A(420)), "UP", { size: 5.6, cls: "tm dim" }), text(...polar(cx, cy, r * 0.5, A(-420)), "DN", { size: 5.6, cls: "tm dim" }));
  out.push(text(cx + 3, cy + r * 0.27, "VERTICAL SPEED", { size: 4.6, cls: "tm dim" }), text(cx + 3, cy + r * 0.37, "100 FT / MIN", { size: 4.6, cls: "tm dim" }));
  out.push(needle(cx, cy, { name: "vsi", from: -270, to: 90, len: r - 9, deg: -90 }), hub(cx, cy));
  return g({}, ...out);
}

function tachometer(cx: number, cy: number, r: number) {
  const A = (rpm: number) => -135 + (rpm / 3500) * 270;
  const out = [mount(cx, cy, r)];
  out.push(path(arc(cx, cy, r - 6, A(2100), A(2700)), "s3"), line(...polar(cx, cy, r - 18, A(2700)), ...polar(cx, cy, r - 1, A(2700)), "s3"));
  out.push(path(ticks(cx, cy, r - 7, r - 1, steps(100, 3400, 100).filter((v) => v % 500).map(A)), "s1"));
  out.push(path(ticks(cx, cy, r - 13, r - 1, steps(0, 3500, 500).map(A)), "s"));
  for (const v of steps(0, 35, 5)) out.push(text(...polar(cx, cy, r - 24, A(v * 100)), String(v), { size: 12, cls: "t" }));
  out.push(text(cx, cy - r * 0.36, "RPM", { size: 7, cls: "tm dim" }), text(cx, cy - r * 0.24, "× 100", { size: 5.2, cls: "tm dim" }));
  out.push(rect(cx - 17, cy + r * 0.3, 34, 12, "scr s1", 2), text(cx, cy + r * 0.3 + 6, "1847.3", { size: 6.4, cls: "tm" }), text(cx, cy + r * 0.3 + 19, "HOURS", { size: 4.6, cls: "tm dim" }));
  out.push(needle(cx, cy, { name: "rpm", from: -107.8, to: 70.6, len: r - 9, deg: -45.4 }), hub(cx, cy));
  return g({}, ...out);
}

/** Small engine gauge for the strip (static needle). */
function miniDial(cx: number, cy: number, r: number, cap: string, lo: string, hi: string, val: number, green: [number, number]) {
  return g(
    {},
    circle(cx, cy, r + 5, "f s"),
    circle(cx, cy, r, "face s1"),
    path(arc(cx, cy, r - 4, green[0], green[1]), "s3"),
    path(ticks(cx, cy, r - 6, r - 1, steps(-110, 110, 27.5)), "s1"),
    text(...polar(cx, cy, r - 9, -128), lo, { size: 5.5, cls: "tm dim" }),
    text(...polar(cx, cy, r - 9, 128), hi, { size: 5.5, cls: "tm dim" }),
    line(cx, cy, ...polar(cx, cy, r - 4, val), "s"),
    circle(cx, cy, 2.6, "f s"),
    text(cx, cy - r - 13, cap, { size: 5.6, cls: "tm dim" }),
  );
}

function clock(cx: number, cy: number, r: number) {
  const out = [circle(cx, cy, r + 8, "f s"), circle(cx, cy, r + 3, "s1"), circle(cx, cy, r, "face s1")];
  out.push(path(ticks(cx, cy, r - 4, r - 1, steps(0, 354, 6).filter((v) => v % 30)), "s1"), path(ticks(cx, cy, r - 9, r - 1, steps(0, 330, 30)), "s"));
  for (const [d, l] of [[0, "12"], [90, "3"], [180, "6"], [270, "9"]] as [number, string][]) out.push(text(...polar(cx, cy, r - 17, d), l, { size: 9, cls: "t" }));
  out.push(line(cx, cy, ...polar(cx, cy, r * 0.5, 304), "s3"), line(cx, cy, ...polar(cx, cy, r * 0.8, 48), "s"), line(...polar(cx, cy, r * 0.2, 205), ...polar(cx, cy, r * 0.86, 25), "s1"));
  out.push(circle(cx, cy, 3, "f s"), knurl(cx + r * 0.96, cy + r * 0.96, 6.5));
  const k = (r + 12) * 0.9;
  out.push(screw(cx - k, cy - k), screw(cx + k, cy - k));
  return g({}, ...out);
}

function suction(cx: number, cy: number, r: number) {
  const A = (v: number) => -120 + (v - 3) * 60;
  const out = [circle(cx, cy, r + 8, "f s"), circle(cx, cy, r, "face s1")];
  out.push(path(arc(cx, cy, r - 5, A(4.5), A(5.5)), "s3"), path(ticks(cx, cy, r - 6, r - 1, steps(3, 7, 0.5).map(A)), "s1"));
  for (const v of [3, 4, 6, 7]) out.push(text(...polar(cx, cy, r - 13, A(v)), String(v), { size: 7, cls: "t" }));
  out.push(text(cx, cy + r * 0.3, "SUCTION", { size: 4.8, cls: "tm dim" }), text(cx, cy + r * 0.5, "IN HG", { size: 4.6, cls: "tm dim" }));
  out.push(line(cx, cy, ...polar(cx, cy, r - 6, A(5.1)), "s"), circle(cx, cy, 2.6, "f s"));
  const k = (r + 12) * 0.9;
  out.push(screw(cx - k, cy + k), screw(cx + k, cy + k));
  return g({}, ...out);
}

/** Outside-air-temperature dial on the inside of the windshield: its probe passes straight through
 * the glass (pointing away from the pilot), so all you see is the dial on its hex mounting nut. */
function oat(cx: number, cy: number) {
  const hex = steps(0, 300, 60).map((d) => polar(cx, cy, 20.5, d + 30));
  return g(
    {},
    path(pl(hex, true), "f s1"),
    circle(cx, cy, 16, "f s"),
    path(ticks(cx, cy, 11, 14, steps(-120, 120, 30)), "s1"),
    line(cx, cy, ...polar(cx, cy, 11, -30), "s"),
    circle(cx, cy, 1.8, "f s1"),
    text(cx, cy + 7.5, "°F", { size: 4.5, cls: "tm dim" }),
  );
}

/* ================================================================== switches, knobs, controls */

function rocker(x: number, y: number, w: number, h: number) {
  return g({}, rect(x, y, w, h, "f s", 3), line(x + 2.5, y + h / 2, x + w - 2.5, y + h / 2, "s1"), line(x + 3.5, y + 4, x + w - 3.5, y + 4, "s1"));
}

function switchRow(x: number, y: number) {
  const names = ["ALT", "BAT", "BUS 1", "BUS 2", "BCN", "LAND", "TAXI", "NAV", "STRB", "PITOT"];
  const gap = 24, w = 15, h = 27;
  const out: string[] = [];
  names.forEach((nm, i) => {
    const cx = x + i * gap + (i >= 2 ? 6 : 0) + (i >= 4 ? 6 : 0) + (i >= 9 ? 6 : 0);
    out.push(rocker(cx - w / 2, y, w, h), text(cx, y + h + 10, nm, { size: 6.5, cls: "tm dim" }));
  });
  const head = (x0: number, x1: number, label: string) => [path(`M${P(x0, y - 4)}V${n(y - 8)}H${n(x1)}V${n(y - 4)}`, "s1"), text((x0 + x1) / 2, y - 15.5, label, { size: 6.5, cls: "tm dim" })];
  out.push(...head(x - 8, x + gap + 8, "MASTER"), ...head(x + 2 * gap - 2, x + 3 * gap + 14, "AVIONICS"), ...head(x + 4 * gap + 4, x + 8 * gap + 20, "LIGHTS"), ...head(x + 9 * gap + 10, x + 9 * gap + 26, "HEAT"));
  return g({}, ...out);
}

function ignition(cx: number, cy: number, r: number) {
  const marks: [number, string][] = [[-78, "OFF"], [-44, "R"], [-10, "L"], [24, "BOTH"], [60, "START"]];
  const out = [circle(cx, cy, r + 6, "f s"), circle(cx, cy, r, "s1"), path(ticks(cx, cy, r + 1, r + 5, marks.map(([d]) => d)), "s1")];
  for (const [d, l] of marks) out.push(text(...polar(cx, cy, r + 15, d), l, { size: 5.6, cls: "tm dim" }));
  out.push(g({ transform: `rotate(24 ${n(cx)} ${n(cy)})` }, rect(cx - 6.5, cy - r - 7, 13, r * 2 + 4, "f s", 6), circle(cx, cy - r - 1, 2.4, "s1"), line(cx, cy - 4, cx, cy + r - 6, "s1")));
  return g({}, ...out);
}

function breaker(cx: number, cy: number, label: string) {
  return g({}, circle(cx, cy, 6, "f s1"), circle(cx, cy, 2.6, "s1"), text(cx, cy - 12, label, { size: 4.8, cls: "tm dim" }));
}

/** Push-pull engine control seen from the seat: knob face plus a sliver of its barrel. */
function pushPull(cx: number, cy: number, r: number, kind: "throttle" | "mixture" | "carb", label: string, ly = cy - r - 15) {
  const out = [circle(cx, cy, r + 7, "s1"), circle(cx, cy + 5, r, "f s"), circle(cx, cy, r, "f s")];
  if (kind === "throttle") out.push(circle(cx, cy, r * 0.7, "s1"), circle(cx, cy, r * 0.28, "s1"));
  if (kind === "mixture") out.push(path(ticks(cx, cy, r - 4, r - 0.5, steps(0, 345, 15)), "s1"), circle(cx, cy, r * 0.42, "f s"));
  if (kind === "carb") out.push(circle(cx, cy, r * 0.6, "s1"), line(cx - r * 0.38, cy, cx + r * 0.38, cy, "s1"));
  out.push(text(cx, ly, label, { size: 6.5, cls: "tm dim" }));
  return g({}, ...out);
}

function flapLever(x: number, y0: number, y1: number) {
  const out = [text(x, y0 - 16, "FLAPS", { size: 6.5, cls: "tm dim" }), rect(x - 4.5, y0, 9, y1 - y0, "f s1", 4.5)];
  ([[0, "0°"], [1 / 3, "10°"], [2 / 3, "20°"], [1, "FULL"]] as [number, string][]).forEach(([t, l]) => {
    const y = y0 + 6 + t * (y1 - y0 - 12);
    out.push(line(x + 9, y, x + 18, y, "s1"), text(x + 24, y, l, { size: 6, cls: "tm dim", anchor: "start" }));
  });
  const hy = y0 + 6;
  out.push(path(`M${P(x - 17, hy - 5)}H${n(x + 15)}Q${P(x + 21, hy)} ${P(x + 15, hy + 6)}H${n(x - 17)}Q${P(x - 20, hy)} ${P(x - 17, hy - 5)}Z`, "f s"), line(x - 13, hy + 0.5, x + 12, hy + 0.5, "s1"));
  return g({}, ...out);
}

/* ================================================================== radio stack */

function knob2(cx: number, cy: number, r: number) {
  return g({}, circle(cx, cy, r, "f s"), circle(cx, cy, r * 0.58, "f s1"), line(cx, cy, ...polar(cx, cy, r * 0.5, -25), "s1"));
}

function unit(x: number, y: number, w: number, h: number, label: string) {
  return rect(x, y, w, h, "f s", 4) + text(x + 8, y + 6.5, label, { size: 4.6, cls: "tm dim", anchor: "start" });
}

function audioPanel(x: number, y: number, w: number, h: number) {
  const out = [unit(x, y, w, h, "AUDIO")];
  ["O", "M", "I"].forEach((l, i) => out.push(circle(x + 18 + i * 14, y + h / 2 + 3, 5.2, "s1"), text(x + 18 + i * 14, y + h / 2 + 3, l, { size: 4.8, cls: "tm dim" })));
  for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) out.push(rect(x + 70 + i * 25, y + 8 + row * 13, 18, 8.5, "s1", 2));
  out.push(knob2(x + w - 22, y + h / 2, 10));
  return g({}, ...out);
}

function navcom(x: number, y: number, w: number, h: number, label: string, com: [string, string], nav: [string, string]) {
  const out = [unit(x, y, w, h, label), knob2(x + 17, y + h * 0.56, 8.5), knob2(x + w - 16, y + h * 0.56, 11)];
  const win = (wx: number, pair: [string, string], tag: string) => [
    rect(wx, y + 13, 98, 24, "scr s1", 2),
    text(wx + 25, y + 25.5, pair[0], { size: 11, cls: "tm" }),
    text(wx + 73, y + 25.5, pair[1], { size: 11, cls: "tm dim" }),
    text(wx + 25, y + 44, "USE", { size: 4.6, cls: "tm dim" }),
    text(wx + 73, y + 44, "STBY", { size: 4.6, cls: "tm dim" }),
    rect(wx + 41, y + 40, 16, 8, "s1", 2),
    path(`M${P(wx + 44, y + 43)}h10l-2.5 -1.6M${P(wx + 54, y + 45.2)}h-10l2.5 1.6`, "s1"),
    text(wx + 49, y + h - 8, tag, { size: 4.8, cls: "tm dim" }),
  ];
  out.push(...win(x + 34, com, "COM"), ...win(x + 140, nav, "NAV"));
  return g({}, ...out);
}

function gps(x: number, y: number, w: number, h: number) {
  const id = uid("gps");
  const sx = x + 34, sy = y + 9, sw = w - 68, sh = h - 28;
  const mw = sw - 56;
  const map: string[] = [];
  const rwy = (a: Pt, b: Pt, wd: number) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / L) * wd * 0.5, ny = ((b[0] - a[0]) / L) * wd * 0.5;
    return path(pl([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]], true), "s1");
  };
  const r08: [Pt, Pt] = [[sx + 22, sy + 28], [sx + 128, sy + 10]];
  map.push(rwy(r08[0], r08[1], 6), rwy([sx + 70, sy + 2], [sx + 112, sy + 52], 5));
  map.push(path(`M${P(sx + 30, sy + sh + 4)}V${n(sy + 34)}L${P(sx + 24, sy + 29)}`, "s1"), path(`M${P(sx + 30, sy + 46)}H${n(sx + 64)}L${P(sx + 92, sy + 33)}`, "s1 dim"));
  map.push(path(`M${P(sx + 30, sy + 52)}l-4.5 10h9z`, "f s"));
  map.push(text(sx + 15, sy + 33, "08", { size: 5, cls: "tm dim" }), text(sx + 136, sy + 18, "26", { size: 5, cls: "tm dim" }), text(sx + 6, sy + 7, "KJAX", { size: 5.6, cls: "tm", anchor: "start" }));
  const dx = sx + mw;
  const out = [unit(x, y, w, h, "GPS")];
  out.push(rect(sx, sy, sw, sh, "scr s1", 3), el("clipPath", { id }, rect(sx, sy, mw, sh, "")), g({ "clip-path": `url(#${id})` }, ...map));
  out.push(line(dx, sy + 3, dx, sy + sh - 3, "s1"));
  out.push(text(dx + 6, sy + 10, "GS  KT", { size: 4.8, cls: "tm dim", anchor: "start" }), text(dx + 50, sy + 23, "0", { size: 10.5, cls: "tm", anchor: "end", a: { "data-readout": "ias" } }));
  out.push(text(dx + 6, sy + 41, "TRK  °", { size: 4.8, cls: "tm dim", anchor: "start" }), text(dx + 50, sy + 54, "360", { size: 10.5, cls: "tm", anchor: "end", a: { "data-readout": "hdg" } }));
  for (let i = 0; i < 6; i++) out.push(rect(sx + 8 + i * ((sw - 16) / 6) + 4, y + h - 13, (sw - 16) / 6 - 8, 6.5, "s1", 2));
  out.push(knob2(x + 17, y + 26, 8), knob2(x + 17, y + h - 26, 8), knob2(x + w - 17, y + h - 26, 11));
  for (let i = 0; i < 3; i++) out.push(rect(x + w - 27, y + 12 + i * 13, 20, 8, "s1", 2));
  return g({}, ...out);
}

function transponder(x: number, y: number, w: number, h: number) {
  const out = [unit(x, y, w, h, "XPDR")];
  out.push(rect(x + 12, y + h / 2 - 6, 28, 13, "s1", 3), text(x + 26, y + h / 2 + 0.5, "IDT", { size: 5.4, cls: "tm dim" }), circle(x + 51, y + h / 2, 3.5, "s1"));
  out.push(rect(x + 62, y + 7, 106, h - 14, "scr s1", 2), text(x + 106, y + h / 2 + 0.5, "1200", { size: 15, cls: "tm" }), text(x + 152, y + h / 2 - 5, "ALT", { size: 5, cls: "tm dim" }));
  out.push(rect(x + 178, y + h / 2 - 6, 26, 12, "s1", 3), text(x + 191, y + h / 2 + 0.5, "VFR", { size: 5.2, cls: "tm dim" }));
  const kx = x + w - 30, ky = y + h / 2;
  out.push(path(ticks(kx, ky, 13, 16, [-80, -40, 0, 40, 80]), "s1"), knob2(kx, ky, 11));
  return g({}, ...out);
}

/* ================================================================== yoke, prop, cowling, compass */

/** Cessna control wheel: column (static) + wheel group the engine rotates with bank. */
function controlWheel(cx: number, cy: number, w: number, colTop: number, pilot: boolean) {
  const u = (a: number) => cx + a * w, v = (b: number) => cy + b * w;
  const column = [
    el("ellipse", { cx, cy: colTop + 3, rx: w * 0.072, ry: w * 0.02, class: "f s" }),
    rect(cx - w * 0.032, colTop + 3, w * 0.064, cy - colTop - 3 - w * 0.05, "f s"),
    line(cx - w * 0.012, colTop + 9, cx - w * 0.012, cy - w * 0.065, "s1"),
  ];
  const arm = pl(
    [[u(-0.43), v(-0.004)], [u(-0.2), v(-0.022)], [u(0.2), v(-0.022)], [u(0.43), v(-0.004)], [u(0.44), v(0.046)], [u(0.2), v(0.03)], [u(-0.2), v(0.03)], [u(-0.44), v(0.046)]],
    true,
  );
  const grip = (sg: number) => {
    const gx = u(sg * 0.445), gy = v(-0.085), gw = w * 0.086, gh = w * 0.27;
    const parts = [rect(gx - gw / 2, gy - gh / 2, gw, gh, "f s", gw / 2)];
    for (const t of [-0.12, 0.02, 0.16, 0.3]) {
      const yy = gy + t * gh, xi = gx - sg * gw * 0.5;
      parts.push(path(`M${P(xi, yy - 6)}Q${P(xi + sg * 4.5, yy)} ${P(xi, yy + 6)}`, "s1"));
    }
    parts.push(line(gx + sg * gw * 0.12, gy - gh * 0.3, gx + sg * gw * 0.12, gy + gh * 0.4, "s1"));
    if (pilot && sg < 0) parts.push(rect(gx - 5, gy - gh / 2 + 7, 10, 13, "f s1", 2.5), line(gx - 5, gy - gh / 2 + 13.5, gx + 5, gy - gh / 2 + 13.5, "s1"), circle(gx - gw * 0.5, gy - gh * 0.22, 3.6, "f s1"));
    if (sg > 0) parts.push(circle(gx + gw * 0.5, gy - gh * 0.24, 3, "f s1"));
    return g({ transform: `rotate(${sg * 7} ${n(gx)} ${n(gy)})` }, ...parts);
  };
  const wheel = g(
    { "data-part": "yoke", "data-cx": cx, "data-cy": cy },
    path(arm, "f s"),
    line(u(-0.38), v(0.006), u(-0.12), v(-0.004), "s1"),
    line(u(0.12), v(-0.004), u(0.38), v(0.006), "s1"),
    grip(-1),
    grip(1),
    rect(u(-0.105), v(-0.074), w * 0.21, w * 0.148, "f s", w * 0.03),
    rect(u(-0.082), v(-0.054), w * 0.164, w * 0.108, "s1", w * 0.02),
    circle(cx, cy, w * 0.034, "f s1"),
    circle(cx, cy, w * 0.016, "s1"),
    screw(u(-0.088), v(0.054), 2.4),
    screw(u(0.088), v(0.054), 2.4),
  );
  return g({}, ...column, wheel);
}

/**
 * Two-blade prop seen from the seat: faint paddle-shaped blades (narrow shank, broad straight-edged
 * blade, squared rounded tip) with a short tip-blur arc trailing each one, inside the dashed disc.
 * The engine spins the whole blade group about the hub (clockwise, like a Lycoming seen from behind),
 * 45–70° a frame at taxi power, so each blade carries two fading ghosts 7° and 14° behind it: every
 * frame then reads as a motion-blurred paddle instead of a stick strobing at random angles.
 */
function propeller(cx: number, cy: number, R: number, deg: number) {
  const X = (x: number) => n(cx + x), Y = (t: number) => n(cy - R * t);
  const outline =
    `M${X(-6)} ${n(cy - 30)}C${X(-7)} ${Y(0.16)} ${X(-25)} ${Y(0.24)} ${X(-27)} ${Y(0.38)}` +
    `L${X(-22)} ${Y(0.9)}Q${X(-20)} ${Y(0.99)} ${X(-9)} ${Y(1)}L${X(10)} ${Y(0.995)}Q${X(19)} ${Y(0.985)} ${X(19)} ${Y(0.92)}` +
    `L${X(20)} ${Y(0.4)}C${X(20)} ${Y(0.27)} ${X(8)} ${Y(0.17)} ${X(6)} ${n(cy - 30)}`;
  const blade = (a: number) =>
    g(
      { transform: `rotate(${a} ${n(cx)} ${n(cy)})` },
      path(outline, "s1"),
      path(`M${X(-23)} ${Y(0.88)}L${X(19.5)} ${Y(0.88)}`, "s1 dim"),
      path(arc(cx, cy, R * 0.965, -15, -3.5), "s1 dim"),
      path(arc(cx, cy, R * 0.84, -11, -4), "s1 dim"),
    );
  // Disc rim as explicit dashes over the visible upper arc: the engine sets pathLength="1" on every
  // shape, which would turn a CSS dasharray (the kit's .prop-disc) into a solid ring.
  const rim = steps(-112, 112, 2.1).map((d) => `M${P(...polar(cx, cy, R, d))}L${P(...polar(cx, cy, R, d + 0.75))}`).join("");
  const ghost = (a: number, op: number) => g({ transform: `rotate(${a} ${n(cx)} ${n(cy)})`, opacity: op }, path(outline, "s1"));
  const blur = (a: number) => [ghost(a - 14, 0.16), ghost(a - 7, 0.36), blade(a)];
  return g({}, path(rim, "s1 dim"), g({ "data-part": "prop", "data-cx": cx, "data-cy": cy }, ...blur(deg), ...blur(deg + 180)));
}

/** Engine cowling hump ahead of the windshield (opaque: it hides the ground right ahead). */
function cowling(cx: number, crest: number) {
  const W = 500;
  const half = (sg: number) => `M${P(cx + sg * W, 660)}C${P(cx + sg * (W - 52), 566)} ${P(cx + sg * 300, crest + 3)} ${P(cx, crest)}`;
  const body = `${half(-1)}C${P(cx + 300, crest + 3)} ${P(cx + W - 52, 566)} ${P(cx + W, 660)}Z`;
  const out = [path(body, "scr"), path(half(-1), "s"), path(half(1), "s")];
  // surface contours: a second crown line and the fore-aft lines of the top cowl running toward the nose
  out.push(path(`M${P(cx - 380, 600)}C${P(cx - 330, 540)} ${P(cx - 220, crest + 15)} ${P(cx, crest + 13)}C${P(cx + 220, crest + 15)} ${P(cx + 330, 540)} ${P(cx + 380, 600)}`, "s1 dim"));
  // oil-filler door, offset right like the real one
  out.push(path(pl([[cx + 30, crest + 24], [cx + 98, crest + 24], [cx + 92, crest + 11], [cx + 36, crest + 11]], true), "s1"), line(cx + 40, crest + 11, cx + 38, crest + 24, "s1"), line(cx + 86, crest + 15, cx + 87, crest + 20, "s1"));
  // aft cowl seam with its row of fasteners
  const seam: Pt[] = [];
  for (let x = cx - 320; x <= cx + 320; x += 40) seam.push([x, 531 - 9 * Math.cos(((x - cx) / 320) * 1.25)]);
  out.push(path(pl(seam), "s1 dim"));
  for (const [x, y] of seam) out.push(circle(x, y, 2, "s1"));
  return g({}, ...out);
}

function compass(cx: number, top: number) {
  const id = uid("mc");
  const px = 1.2;
  const card = [path(steps(-60, 60, 5).map((d) => `M${P(cx + d * px, top + (d % 10 ? 17 : 14))}V${n(top + 23)}`).join(""), "s1")];
  for (const [d, l] of [[-60, "30"], [-30, "33"], [0, "N"], [30, "3"], [60, "6"]] as [number, string][]) card.push(text(cx + d * px, top + 34, l, { size: l === "N" ? 11 : 9, cls: "t" }));
  return g(
    {},
    rect(cx - 9, 58, 18, top - 56, "f s1", 2),
    rect(cx - 60, top, 120, 70, "f s", 12),
    rect(cx - 46, top + 9, 92, 40, "scr s1", 7),
    el("clipPath", { id }, rect(cx - 46, top + 9, 92, 40, "", 7)),
    g({ "clip-path": `url(#${id})` }, ...card),
    line(cx, top + 6, cx, top + 52, "s"),
    screw(cx - 24, top + 59, 3.2, 0),
    screw(cx + 24, top + 59, 3.2, 90),
    text(cx - 36, top + 59, "N-S", { size: 4.2, cls: "tm dim" }),
    text(cx + 36, top + 59, "E-W", { size: 4.2, cls: "tm dim" }),
    rect(cx - 46, top + 76, 92, 28, "f s1", 3),
    path(`M${P(cx - 46, top + 90)}H${n(cx + 46)}` + steps(1, 5, 1).map((i) => `M${P(cx - 46 + i * 15.33, top + 76)}V${n(top + 104)}`).join(""), "s1"),
    text(cx - 38.5, top + 83, "FOR", { size: 3.6, cls: "tm dim" }),
    text(cx - 38.5, top + 97, "STR", { size: 3.6, cls: "tm dim" }),
  );
}

/** Sun visor folded up against the headliner. Dim hairlines only: the site HUD sits on top of it. */
function visor(x0: number, x1: number, y0: number, y1: number, skew: number) {
  return g(
    {},
    path(`M${P(x0 + 12, y0)}H${n(x1 - 12)}Q${P(x1, y0)} ${P(x1 - 1, y0 + 12)}L${P(x1 - 4 + skew, y1 - 12)}Q${P(x1 - 5 + skew, y1)} ${P(x1 - 18 + skew, y1)}H${n(x0 + 18 + skew)}Q${P(x0 + 5 + skew, y1)} ${P(x0 + 4 + skew, y1 - 12)}L${P(x0 + 1, y0 + 12)}Q${P(x0, y0)} ${P(x0 + 12, y0)}Z`, "f s1"),
    line(x0 + 18, y0 + 8, x1 - 18, y0 + 8, "s1 dim"),
    path(`M${P(x0 + 22 + skew * 0.5, y0 + 16)}H${n(x1 - 22 + skew * 0.5)}V${n(y1 - 10)}H${n(x0 + 22 + skew * 0.5)}Z`, "s1 dim"),
  );
}

/** Eyeball fresh-air vent in a headliner corner (dim, like the visors). */
function vent(cx: number, cy: number, r: number) {
  return g({}, circle(cx, cy, r + 5, "f s1"), circle(cx, cy, r, "s1 dim"), path(ticks(cx, cy, r * 0.44, r - 2, steps(0, 300, 60)), "s1 dim"), circle(cx, cy, r * 0.38, "f s1"));
}

/* ================================================================== front view */

const NOSE = 1000; // cowling / prop centreline (far away, so it sits just right of the vanishing point)
const MID = 1058; // windshield centre strip (compass, overhead console)
const R6 = 68;
const COL = [548, 706, 864, 1022];
const ROW = [658, 816];
const ST = { x: 1132, w: 266 };

const WS_HOLE = "M392 98C700 80 1300 78 1716 96Q1786 100 1800 150L1858 534Q1864 566 1832 570L1566 572C1500 572 1482 540 1426 538L250 538Q170 538 158 520L330 140Q346 102 392 98Z";
const LW_HOLE = "M0 58L190 84Q238 90 230 122L64 552Q58 566 40 570L0 576Z";
const RW_HOLE = "M1838 118L1920 108V556L1890 552L1826 152Q1822 124 1838 118Z";

function front() {
  const o: string[] = [];

  // --- outside the glass: prop disc, then the cowling hump (R 390 keeps the rim apex clear of the
  // compass deviation card hanging at the top of the glass)
  o.push(propeller(NOSE, 596, 390, 32));
  o.push(cowling(NOSE, 474));

  // --- cabin shell (opaque) with the windshield and both side windows cut out
  o.push(path(`M0 0H1920V1080H0Z${WS_HOLE}${LW_HOLE}${RW_HOLE}`, "f", { "fill-rule": "evenodd" }));
  // window edges as separate strokes (scan-build friendly, drawn left → right)
  o.push(path("M0 58L190 84Q238 90 230 122", "s"), path("M64 552L230 122", "s"), path("M0 576L40 570Q58 566 64 552", "s"));
  o.push(path("M158 520L330 140Q346 102 392 98", "s"), path("M392 98C700 80 1300 78 1716 96Q1786 100 1800 150", "s"), path("M1800 150L1858 534Q1864 566 1832 570", "s"));
  o.push(path("M1826 152Q1822 124 1838 118L1920 108", "s"), path("M1826 152L1890 552L1920 556", "s"));
  // frame seals just outside the glass
  o.push(path("M140 512L314 130Q330 90 388 86", "s1"), path("M388 86C700 68 1300 66 1720 84Q1798 90 1812 146", "s1"), path("M1812 146L1872 540", "s1"));
  // windshield glints
  o.push(line(1548, 126, 1612, 228, "s1 dim"), line(1574, 124, 1622, 200, "s1 dim"));

  // --- headliner: overhead console, visors, fresh-air vents. All dim hairlines: the site HUD (brand,
  // chapter rail, Autopilot / Exit) sits on art y 0–70, so the windshield frame must be the first bright line.
  o.push(path(`M${MID - 158} 0L${MID - 128} 50Q${MID - 121} 60 ${MID - 106} 60H${MID + 106}Q${MID + 121} 60 ${MID + 128} 50L${MID + 158} 0`, "f s1"));
  o.push(path(steps(0, 3, 1).map((i) => `M${P(MID - 46, 13 + i * 8)}H${n(MID + 46)}`).join(""), "s1 dim"));
  for (const sg of [-1, 1]) o.push(rect(MID + sg * 86 - 20, 18, 40, 24, "s1 dim", 6), line(MID + sg * 86 - 12, 30, MID + sg * 86 + 12, 30, "s1 dim"));
  o.push(visor(420, 800, 8, 64, -6), visor(1320, 1690, 10, 66, 6));
  // the eyeball vent sits above the windshield's top-left corner, clear of the HUD brand at every
  // laptop width (the right-hand one would only ever hide behind the Exit button, so it is left out)
  o.push(vent(330, 40, 20));
  o.push(line(0, 20, 120, 34, "s1 dim"), line(1700, 18, 1920, 30, "s1 dim"));
  // hung from the windshield top: portrait screens fade that frame away, so they hide these too (fly.css)
  o.push(g({ "data-part": "hung" }, compass(MID, 92), oat(566, 150)));

  // --- glareshield
  o.push(path("M158 520Q170 538 250 538L1426 538", "s"), path("M1426 538C1482 540 1500 572 1566 572L1832 570", "s"));
  o.push(path("M58 604C80 576 116 562 172 562L760 562", "s"), path("M760 562L1430 562C1496 562 1516 598 1586 598L1700 598", "s"), path("M1700 598L1862 598C1888 598 1904 606 1914 622", "s"));
  o.push(path("M176 555L1426 555", "s1 dim"), path("M1434 556C1488 558 1508 590 1572 591L1856 591", "s1 dim"));
  o.push(path("M66 614C88 588 122 571 176 571L1428 571C1492 571 1512 607 1582 607L1866 607", "s1 dim"));
  for (const [x0, x1, y] of [[468, 700, 546], [1186, 1404, 546]] as [number, number, number][]) {
    o.push(rect(x0, y - 3.5, x1 - x0, 7, "s1", 3.5), path(steps(x0 + 14, x1 - 14, 14).map((x) => `M${P(x, y - 2)}V${n(y + 2)}`).join(""), "s1 dim"));
  }
  // cabin walls and panel ends
  o.push(path("M40 600L28 1080", "s1"), path("M96 612L104 1080", "s"), path("M1914 622L1906 1080", "s"));
  o.push(path("M104 1046H1162", "s"), path("M1290 1052H1906", "s"));

  // --- pilot panel: instrument sub-panel, six pack + VOR / tach column
  o.push(rect(452, 572, 668, 338, "s1", 18));
  o.push(airspeed(COL[0], ROW[0], R6), attitude(COL[1], ROW[0], R6), altimeter(COL[2], ROW[0], R6), cdi(COL[3], ROW[0], R6));
  o.push(turnCoordinator(COL[0], ROW[1], R6), headingIndicator(COL[1], ROW[1], R6), vsi(COL[2], ROW[1], R6), tachometer(COL[3], ROW[1], R6));

  // engine strip
  o.push(rect(366, 580, 72, 322, "f s", 10), rect(372, 586, 60, 310, "s1 dim", 7));
  const eng: [string, string, string, number, [number, number]][] = [
    ["FUEL L", "E", "F", 62, [-40, 110]],
    ["FUEL R", "E", "F", 58, [-40, 110]],
    ["OIL °F", "C", "H", -18, [-60, 70]],
    ["OIL PSI", "0", "115", 6, [-40, 60]],
  ];
  eng.forEach(([cap, lo, hi, val, gr], i) => o.push(miniDial(402, 634 + i * 76, 21, cap, lo, hi, val, gr)));

  // left panel: clock, suction, key, switch row, primer + dimmers
  o.push(clock(262, 642, 36), suction(262, 776, 34));
  // primer + dimmers ride above the key and switch row: the HUD footer ("Cessna 172 Skyhawk / N172LZ")
  // covers art x < 330, y > 1010 on laptops, so the lower-left corner is left as plain panel
  o.push(ignition(160, 944, 17), switchRow(218, 926));
  o.push(pushPull(232, 870, 10, "carb", "PRIMER"), knurl(290, 872, 8.5), knurl(330, 872, 8.5));
  o.push(text(290, 891, "PANEL", { size: 5.6, cls: "tm dim" }), text(330, 891, "RADIO", { size: 5.6, cls: "tm dim" }));
  for (const [x, y] of [[120, 590], [120, 1030], [440, 1030]] as Pt[]) o.push(screw(x, y, 3.6));
  for (const [y, l] of [[648, "MIC"], [700, "PHONE"]] as [number, string][]) o.push(circle(154, y, 9, "f s"), circle(154, y, 4, "s1"), text(154, y + 19.5, l, { size: 5.6, cls: "tm dim" }));
  o.push(pushPull(154, 812, 9, "carb", "ALT STATIC"), text(154, 836.5, "PULL ON", { size: 5, cls: "tm dim" }));

  // --- centre stack
  const sx = ST.x, sw = ST.w;
  o.push(line(sx - 9, 574, sx - 9, 912, "s1"), line(sx + sw + 9, 574, sx + sw + 9, 912, "s1"));
  for (const y of [588, 900]) o.push(screw(sx - 9, y, 3.2), screw(sx + sw + 9, y, 3.2));
  o.push(audioPanel(sx, 576, sw, 36));
  o.push(navcom(sx, 617, sw, 64, "NAV/COM 1", ["121.90", "118.30"], ["114.50", "108.40"]));
  o.push(navcom(sx, 686, sw, 64, "NAV/COM 2", ["125.85", "132.25"], ["112.90", "110.60"]));
  o.push(gps(sx, 755, sw, 104), transponder(sx, 864, sw, 40));

  // engine controls + pedestal (trim wheel, fuel selector)
  // (labels share one baseline, centred between the transponder and the knob escutcheons)
  o.push(pushPull(1160, 948, 14, "carb", "CARB HT", 912), pushPull(1226, 948, 20, "throttle", "THROTTLE", 912), pushPull(1300, 948, 16, "mixture", "MIXTURE", 912));
  o.push(knurl(1226, 987.5, 6.5)); // throttle friction lock, clear of both the escutcheon and the pedestal
  o.push(path("M1162 1080V1012Q1162 1000 1174 1000H1278Q1290 1000 1290 1012V1080", "f s"));
  o.push(text(1182, 1009, "TRIM", { size: 5.6, cls: "tm dim" }));
  o.push(rect(1172, 1018, 20, 66, "f s1", 4), path(steps(1024, 1078, 6).map((y) => `M${P(1175, y)}H${n(1189)}`).join(""), "s1"));
  o.push(path(`M1200 1020V1070${steps(1020, 1070, 10).map((y) => `M1200 ${y}h5`).join("")}`, "s1 dim"), path("M1208 1040l6 -4v8z", "f s1"));
  o.push(path("M1212 1080A40 40 0 0 1 1286 1080", "s1"), path("M1243 1080V1046Q1249 1038 1255 1046V1080", "f s"), text(1249, 1028, "BOTH", { size: 5, cls: "tm dim" }));

  // flap lever: right of the stack, below the right sub-panel (its 0°…FULL scale needs clear panel)
  o.push(flapLever(1437, 884, 962));

  // --- right panel
  o.push(rect(1458, 614, 424, 248, "s1", 14));
  o.push(adf(1532, 698, 52));
  o.push(rect(1612, 628, 84, 24, "f s", 4), text(1654, 640.5, "2847.3", { size: 8, cls: "tm" }), text(1654, 622, "HOURS", { size: 4.4, cls: "tm dim" }));
  o.push(rect(1716, 628, 52, 24, "f s", 4), rect(1724, 634, 9, 12, "s1", 2), text(1752, 640.5, "ELT", { size: 5.4, cls: "tm dim" }));
  o.push(rect(1784, 628, 84, 24, "s1", 3), text(1826, 640.5, "N172LZ", { size: 7.5, cls: "tm" }));
  o.push(rect(1612, 670, 256, 64, "s1", 3));
  ["THIS AIRPLANE MUST BE OPERATED IN THE NORMAL", "OR UTILITY CATEGORY IN COMPLIANCE WITH THE", "OPERATING LIMITATIONS STATED IN THE FORM OF", "PLACARDS, MARKINGS AND MANUALS."].forEach((t, i) =>
    o.push(text(1622, 682 + i * 12, t, { size: 4.6, cls: "tm dim", anchor: "start" })),
  );
  const cbs = ["5", "10", "15", "5", "20", "10", "5", "15", "2", "30"];
  for (let row = 0; row < 2; row++) cbs.forEach((a, i) => o.push(breaker(1622 + i * 25.5, 792 + row * 34, row ? cbs[(i + 4) % 10] : a)));
  o.push(pushPull(1506, 824, 11, "carb", "CABIN HT"), pushPull(1566, 824, 11, "carb", "CABIN AIR"));
  o.push(text(1612, 760, "CIRCUIT BREAKERS", { size: 4.8, cls: "tm dim", anchor: "start" }), line(1700, 760, 1868, 760, "s1 dim"));
  o.push(rect(1712, 878, 174, 96, "f s", 10), rect(1724, 890, 150, 72, "s1 dim", 6), rect(1770, 900, 54, 12, "f s1", 6));
  for (const [x, y] of [[1868, 628], [1474, 846], [1868, 846]] as Pt[]) o.push(screw(x, y, 3.4));

  // --- yokes (in front of everything)
  o.push(controlWheel(1664, 1000, 356, 884, false));
  o.push(controlWheel(706, 992, 460, 906, true));

  return svg(...o);
}

function adf(cx: number, cy: number, r: number) {
  const out = [mount(cx, cy, r, [3])];
  out.push(path(ticks(cx, cy, r - 5, r - 1, steps(10, 350, 10).filter((v) => v % 30)), "s1"), path(ticks(cx, cy, r - 9, r - 1, steps(0, 330, 30)), "s"));
  ["N", "3", "6", "E", "12", "15", "S", "21", "24", "W", "30", "33"].forEach((l, i) => {
    const d = i * 30, [x, y] = polar(cx, cy, r - 17, d);
    out.push(text(x, y, l, { size: l.length > 1 ? 7 : 8, cls: "t dim", a: { transform: `rotate(${d} ${n(x)} ${n(y)})` } }));
  });
  out.push(text(cx + r * 0.05, cy + r * 0.36, "ADF", { size: 5.6, cls: "tm dim" }));
  out.push(g({ transform: `rotate(52 ${n(cx)} ${n(cy)})` }, path(`M${P(cx, cy - r + 11)}l-5 11h3.4V${n(cy + r * 0.62)}h3.2V${n(cy - r + 22)}h3.4z`, "f s")), hub(cx, cy));
  out.push(path(`M${P(cx, cy - r + 1)}l-4.5 8h9z`, "f s"));
  const k = knobK(r);
  out.push(knurl(cx - k, cy + k, 10), text(cx - k, cy + k + 19, "HDG", { size: 6.5, cls: "tm dim" }));
  return g({}, ...out);
}

/* ================================================================== side view (looking left) */

// The engine turns the head 84° left and 3° up for this view (vertical FOV 56° → f ≈ 1015.6 art px).
const SIDE_F = 1015.6;
function proj([x, y, z]: V3): Pt {
  const sy = Math.sin(84 * RAD), cyw = Math.cos(84 * RAD), sp = Math.sin(3 * RAD), cp = Math.cos(3 * RAD);
  const F: V3 = [-sy * cp, sp, cyw * cp], U: V3 = [sy * sp, cp, -cyw * sp], R: V3 = [cyw, 0, sy];
  const dot = (a: V3) => a[0] * x + a[1] * y + a[2] * z;
  const zc = dot(F);
  return [960 + (SIDE_F * dot(R)) / zc, 430 - (SIDE_F * dot(U)) / zc];
}

const WIN = "M206 118H1556C1624 118 1666 150 1680 206L1750 662C1756 698 1734 716 1700 716H202C170 716 150 698 150 666V170C150 138 172 118 206 118Z";

function side() {
  const o: string[] = [];
  // Everything outside the glass goes into `glass`, clipped to the window: the wing is projected from
  // s = 0.6 m, so unclipped it would paint a dark slab above the cabin on phones (.ck is overflow: visible).
  const glass: string[] = [];
  // --- wing underside (aircraft frame: x right, y up, z forward, metres from the pilot's eye)
  const LE = 0.4, TIP = 5.2;
  const ch = (s: number) => (s <= 2.2 ? 1.63 : 1.63 - (0.51 * (s - 2.2)) / (TIP - 2.2));
  const wh = (s: number) => 0.45 + 0.03 * (s - 0.3);
  const at = (s: number, frac: number) => proj([-s, wh(s), LE - frac * ch(s)]);
  const tip = steps(0, 1, 0.125).map((t) => proj([-(TIP + 0.17 * Math.sin(Math.PI * t)), wh(TIP), LE - t * ch(TIP)]));
  glass.push(path(pl([at(0.6, 0), at(TIP, 0), ...tip, at(2.2, 1), at(0.6, 1)], true), "scr s"));
  for (const s of [1.0, 1.35, 1.7, 2.05, 2.45, 2.85, 3.25, 3.65, 4.05, 4.45, 4.85]) glass.push(line(...at(s, 0.015), ...at(s, 0.75), "s1"));
  glass.push(path(pl([at(0.6, 0.055), at(TIP, 0.055)]), "s1"));
  // flap (inboard) and aileron (outboard) hinge lines, meeting on ONE chordwise break line at s = BRK
  // (the flap's outboard edge is the aileron's inboard edge; two lines 7 px apart read as a stray bar)
  const hinge = (s: number, c: number) => proj([-s, wh(s), LE - ch(s) + c]);
  const BRK = 2.22;
  glass.push(path(pl([hinge(0.6, 0.42), hinge(BRK, 0.42), at(BRK, 1)]), "s"));
  glass.push(path(pl([hinge(BRK, 0.38), hinge(4.92, 0.32), at(4.92, 1)]), "s"));
  glass.push(line(...hinge(3.6, 0.35), ...at(3.6, 1), "s1"));
  glass.push(circle(...at(TIP + 0.02, 0.06), 3, "f s1"));
  // lift strut + its wing fitting
  const c = 0.085, A0: V3 = [-0.35, -0.7, 0.3], A1: V3 = [-2.45, wh(2.45) - 0.012, 0.05];
  const sp = (p: V3, df: number): Pt => proj([p[0], p[1], p[2] + df]);
  const along = (t: number, df: number): Pt => proj([A0[0] + (A1[0] - A0[0]) * t, A0[1] + (A1[1] - A0[1]) * t, A0[2] + (A1[2] - A0[2]) * t + df]);
  glass.push(path(pl([proj([-2.37, wh(2.37), 0.2]), proj([-2.53, wh(2.53), 0.2]), proj([-2.53, wh(2.53), -0.1]), proj([-2.37, wh(2.37), -0.1])], true), "scr s1"));
  glass.push(path(pl([sp(A0, -c / 2), sp(A1, -c / 2), sp(A1, c / 2), sp(A0, c / 2)], true), "scr s"));
  glass.push(line(...along(0.3, c * 0.14), ...along(0.9, c * 0.14), "s1"));
  glass.push(path(pl([along(0.9, -c * 0.8), along(1, -c * 0.8), along(1, c * 0.8), along(0.9, c * 0.8)], true), "scr s"));
  glass.push(line(...along(0.935, -c * 0.8), ...along(0.935, c * 0.8), "s1"), circle(...along(0.965, 0), 2.2, "s1"));
  // fuel vent: the left tank's vent tube drops from the wing just outboard of and behind the strut
  // fitting, then bends forward into the airflow. Built in the (z, y) plane at span VS: a 0.12 m drop,
  // a 0.04 m-radius bend and a 0.05 m forward run, outlined as a tube of radius VR.
  const VS = 2.66, VZ = -0.13, VY = wh(VS), VR = 0.0085, BR = 0.04;
  const vp = (z: number, y: number) => proj([-VS, y, z]);
  const bend = (rb: number, a0: number, a1: number) => steps(0, 1, 1 / 6).map((t) => {
    const a = (a0 + (a1 - a0) * t) * RAD;
    return vp(VZ + BR + rb * Math.cos(a), VY - 0.12 + rb * Math.sin(a));
  });
  const tube: Pt[] = [
    vp(VZ - VR, VY), ...bend(BR + VR, 180, 270), vp(VZ + BR + 0.05, VY - 0.12 - BR - VR),
    vp(VZ + BR + 0.05, VY - 0.12 - BR + VR), ...bend(BR - VR, 270, 180), vp(VZ + VR, VY),
  ];
  glass.push(path(pl([vp(VZ - 0.026, VY), vp(VZ + 0.026, VY), proj([-VS - 0.03, wh(VS + 0.03), VZ + 0.02]), proj([-VS - 0.03, wh(VS + 0.03), VZ - 0.02])], true), "scr s1"));
  glass.push(path(pl(tube, true), "scr s1"));
  o.push(el("clipPath", { id: uid("win") }, path(WIN, "")), g({ "clip-path": `url(#${uid("win")})` }, ...glass));

  // --- door + cabin shell with the window cut out
  o.push(path(`M0 0H1920V1080H0Z${WIN}`, "f", { "fill-rule": "evenodd" }));
  o.push(path("M150 666V170C150 138 172 118 206 118", "s"), path("M206 118H1556C1624 118 1666 150 1680 206", "s"), path("M1680 206L1750 662C1756 698 1734 716 1700 716", "s"), path("M150 666C150 698 170 716 202 716H1700", "s"));
  o.push(path("M138 668V168C138 130 166 106 206 106H1558C1634 106 1678 142 1692 204L1762 660C1770 708 1738 728 1700 728H202C162 728 138 706 138 668Z", "s1"));
  o.push(path("M100 684V160C100 102 146 68 206 68H1562C1664 68 1718 118 1734 196L1800 650C1812 732 1760 770 1700 770H200C134 770 100 734 100 684Z", "s"));
  // door edges, seals, headliner, B-pillar with the shoulder harness. Hairlines on purpose: the site HUD
  // (brand, chapter rail, Autopilot / Exit) sits on art y 0–70, so the window frame (top at y 68) is the
  // first bright line, as on the front view; a full-white door top at y 40 would strike through the HUD.
  o.push(path("M64 1080V40", "s1"), path("M64 40H1790L1906 1080", "s1"), path("M50 1080V26H1800L1920 1012", "s1 dim"), path("M0 14H1920", "s1 dim"));
  o.push(path("M6 0L34 0L42 1080L14 1080Z", "f s1"), rect(4, 132, 44, 66, "f s", 7), circle(26, 165, 7, "s1"), circle(26, 165, 3, "s1"), line(16, 210, 18, 320, "s1 dim"));
  // trim moulding, screws
  o.push(path("M84 806H1800", "s1"), path("M84 816H1802", "s1 dim"));
  for (const [x, y] of [[84, 96], [84, 790], [1778, 790], [84, 1046], [1846, 1046], [960, 92]] as Pt[]) o.push(screw(x, y, 4));
  // window latch at the bottom of the frame
  o.push(rect(912, 712, 56, 18, "f s", 5), path("M936 718L1006 734Q1013 739 1006 744L934 728Z", "f s"), circle(938, 722, 4, "f s1"), rect(1000, 740, 22, 10, "s1", 2));
  // armrest with its pull cup
  o.push(rect(396, 880, 1062, 62, "f s", 9), rect(386, 856, 1084, 30, "f s", 13), line(404, 866, 1452, 866, "s1 dim"), line(410, 926, 1446, 926, "s1 dim"));
  o.push(el("ellipse", { cx: 1290, cy: 909, rx: 76, ry: 14, class: "f s" }), el("ellipse", { cx: 1290, cy: 912, rx: 60, ry: 8, class: "s1" }));
  o.push(screw(420, 910, 3.6), screw(1436, 910, 3.6));
  // inner door handle (kept inside x ≤ 1540 so phones, which see x 360…1560, show all of it)
  o.push(rect(1362, 800, 136, 40, "f s", 12), path("M1388 816L1526 810Q1540 810 1540 819Q1540 828 1526 828L1388 826Z", "f s"), circle(1388, 820, 9, "f s"), circle(1388, 820, 3.4, "s1"));
  o.push(text(1310, 834, "OPEN", { size: 7, cls: "tm dim" }), path("M1328 834h18m-5 -3.5l5 3.5l-5 3.5", "s1"));
  // map pocket
  o.push(rect(250, 986, 600, 140, "f s", 12), line(262, 998, 838, 998, "s1"), line(262, 1006, 838, 1006, "s1"));
  for (const x of [400, 550, 700]) o.push(line(x, 1012, x + 6, 1080, "s1 dim"));
  // forward cabin wall / panel end beyond the door's front edge
  o.push(path("M1920 636H1888Q1872 636 1872 652L1880 1080", "s1"), path("M1830 30L1920 22", "s1 dim"));
  return svg(...o);
}

export function c172(): CockpitArt {
  return { id: "c172", front: front(), side: { dir: "left", svg: side() } };
}
