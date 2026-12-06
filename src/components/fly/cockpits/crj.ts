/**
 * Bombardier CRJ200 / Challenger 850 flight deck (Slate Aviation) — right seat, First Officer POV.
 *
 * Drawn as a one-point-perspective technical illustration. The vanishing point is straight ahead on
 * the world horizon (960, 430). The main instrument panel is the picture plane; anything in front of
 * or behind it is placed with P(x, y, z), which pushes a panel-plane point toward / away from the
 * vanishing point (z = 1 panel, z > 1 farther, z < 1 nearer). The aircraft centreline sits at x = 780
 * on the panel — left of the vanishing point — so centre-line structure (centre post, pedestal) leans
 * left and the right-hand side window swings out toward you: you are in the right seat.
 *
 * Layout (viewBox 1920×1080):
 *   y   0–61   lower edge of the overhead panel (switch rows) between the windscreen headers
 *   y  70–530  windscreens (transparent): left (partial) | centre post + standby compass | right,
 *              captain side-window sliver, FO direct-vision window with its sliding sash (sills at
 *              panel-y 550, clear of the glareshield)
 *   y 530–653  glareshield: MC/MW · DCP · flight control panel (FCP) · DCP · MW/MC
 *   y 660–898  six Pro Line 4 displays: PFD1 MFD1 | ED1 ED2 | MFD2 PFD2
 *   y 898–1080 RTUs, clocks, pedestal (FMS CDUs behind a 1.25× throttle quadrant), right side console
 *              with the oxygen-mask box, the captain's wheel (0.85) and the FO's own wheel (1.08, the
 *              nearest object, cropped by the bottom edge)
 *
 * Live hooks: two attitude groups (+ data-ppd), roll pointers ("turn"), VSI pointers ("vsi"),
 * rotating HSI / map compass cards ("hdg", from 0 to −360), N1 ("rpm") and ITT ("man") needles,
 * ias / alt / hdg readouts, two yokes, master caution / warning lamps, EICAS crew-alert group.
 */
import { annunciator, arc, circle, display, el, g, line, path, polar, rect, smoothPath, svg, text } from "../art/svg";
import { rng } from "../geo";
import type { CockpitArt } from "../types";

type P2 = [number, number];
type Anchor = "start" | "middle" | "end";

/* ------------------------------------------------------------------ perspective + path helpers */

const VX = 960; // vanishing point = straight ahead, on the world horizon
const VY = 430;
const CL = 780; // aircraft centreline on the main-panel plane

/** Main-panel-plane point (x, y) pushed to depth z (1 = panel, >1 farther away, <1 nearer). */
const P = (x: number, y: number, z: number): P2 => [VX + (x - VX) / z, VY + (y - VY) / z];
/** x on the ray from the vanishing point through (x0, y0), at height y. */
const ray = (x0: number, y0: number, y: number) => VX + ((x0 - VX) * (y - VY)) / (y0 - VY);
const q = (v: number) => Math.round(v * 10) / 10;
const xy = (p: P2) => `${q(p[0])} ${q(p[1])}`;
const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const atX = (a: P2, b: P2, x: number) => lerp(a, b, (x - a[0]) / (b[0] - a[0]));
const atY = (a: P2, b: P2, y: number) => lerp(a, b, (y - a[1]) / (b[1] - a[1]));
const seg = (a: P2, b: P2) => `M${xy(a)}L${xy(b)}`;
const hseg = (x0: number, x1: number, y: number) => `M${q(x0)} ${q(y)}H${q(x1)}`;
const vseg = (x: number, y0: number, y1: number) => `M${q(x)} ${q(y0)}V${q(y1)}`;
const poly = (pts: P2[], close = true) => pts.map((p, i) => (i ? "L" : "M") + xy(p)).join("") + (close ? "Z" : "");
const ring = (x: number, y: number, r: number) => `M${q(x - r)} ${q(y)}a${r} ${r} 0 1 0 ${q(2 * r)} 0a${r} ${r} 0 1 0 ${q(-2 * r)} 0`;
const rrect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${q(x + r)} ${q(y)}H${q(x + w - r)}Q${q(x + w)} ${q(y)} ${q(x + w)} ${q(y + r)}V${q(y + h - r)}Q${q(x + w)} ${q(y + h)} ${q(x + w - r)} ${q(y + h)}H${q(x + r)}Q${q(x)} ${q(y + h)} ${q(x)} ${q(y + h - r)}V${q(y + r)}Q${q(x)} ${q(y)} ${q(x + r)} ${q(y)}Z`;
const ell = (cx: number, cy: number, rx: number, ry: number, cls = "s") => el("ellipse", { cx, cy, rx, ry, class: cls });
/** A long horizontal line as several shapes, so the left→right scan-build reaches each piece in turn. */
const hrun = (x0: number, x1: number, y: number, cls: string, piece = 320) => {
  const n = Math.max(1, Math.round((x1 - x0) / piece));
  return range(0, n - 1, 1).map((i) => path(hseg(x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n, y), cls)).join("");
};
/** Rivets / bolts as individual circles (each one is drawn as the beam passes it). */
const rivets = (pts: P2[], r: number) => pts.map((p) => circle(p[0], p[1], r, "s1")).join("");
function range(a: number, b: number, step: number) {
  const o: number[] = [];
  for (let v = a; v <= b + 1e-6; v += step) o.push(Math.round(v * 1000) / 1000);
  return o;
}
function isect(a1: P2, a2: P2, b1: P2, b2: P2): P2 {
  const d = (a1[0] - a2[0]) * (b1[1] - b2[1]) - (a1[1] - a2[1]) * (b1[0] - b2[0]);
  const t = ((a1[0] - b1[0]) * (b1[1] - b2[1]) - (a1[1] - b1[1]) * (b1[0] - b2[0])) / d;
  return lerp(a1, a2, t);
}
/** Segment a→b moved d px to its right-hand side (screen coordinates, y down). */
function shift(a: P2, b: P2, d: number): [P2, P2] {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  const nx = (-dy / L) * d, ny = (dx / L) * d;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]];
}
const along = (a: P2, b: P2, t: number, d: number) => {
  const [p, r] = shift(a, b, d);
  return lerp(p, r, t);
};
/** Polygon with per-corner radii (open paths leave their two ends square). */
function rounded(pts: P2[], rad: number[], closed = true) {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const r = rad[i] ?? 0;
    if (r <= 0 || (!closed && (i === 0 || i === n - 1))) {
      d += (d ? "L" : "M") + xy(p);
      continue;
    }
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const p1 = lerp(p, a, Math.min(r, la / 2) / la), p2 = lerp(p, b, Math.min(r, lb / 2) / lb);
    d += (d ? "L" : "M") + xy(p1) + "Q" + xy(p) + " " + xy(p2);
  }
  return closed ? d + "Z" : d;
}
/** Closed polygon shrunk by d px (orientation-independent). */
function inset(pts: P2[], d: number): P2[] {
  const n = pts.length;
  let a = 0;
  for (let i = 0; i < n; i++) a += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  const L = pts.map((p, i) => shift(p, pts[(i + 1) % n], (a > 0 ? 1 : -1) * d));
  return pts.map((_, i) => isect(L[(i + n - 1) % n][0], L[(i + n - 1) % n][1], L[i][0], L[i][1]));
}
/** Open polyline offset by d (to the right of travel), mitred joints, ends re-cut by endA / endB. */
function offsetOpen(pts: P2[], d: number, endA: (a: P2, b: P2) => P2, endB: (a: P2, b: P2) => P2): P2[] {
  const L = pts.slice(0, -1).map((p, i) => shift(p, pts[i + 1], d));
  const out: P2[] = [endA(L[0][0], L[0][1])];
  for (let i = 1; i < L.length; i++) out.push(isect(L[i - 1][0], L[i - 1][1], L[i][0], L[i][1]));
  out.push(endB(L[L.length - 1][0], L[L.length - 1][1]));
  return out;
}
type Seg = { c: "L"; p: P2 } | { c: "C"; a: P2; b: P2; p: P2 };
/** Closed outline symmetric about x = 0: the right half is given (top of axis → bottom of axis), the left is mirrored. */
function mirrored(start: P2, half: Seg[], T: (p: P2) => P2) {
  let d = `M${xy(T(start))}`;
  for (const s of half) d += s.c === "L" ? `L${xy(T(s.p))}` : `C${xy(T(s.a))} ${xy(T(s.b))} ${xy(T(s.p))}`;
  const pts: P2[] = [start, ...half.map((s) => s.p)];
  const m = (p: P2): P2 => [-p[0], p[1]];
  for (let i = half.length - 1; i >= 0; i--) {
    const s = half[i];
    d += s.c === "L" ? `L${xy(T(m(pts[i])))}` : `C${xy(T(m(s.b)))} ${xy(T(m(s.a)))} ${xy(T(m(pts[i])))}`;
  }
  return d + "Z";
}

/* ------------------------------------------------------------------ small parts */

const tx = (x: number, y: number, s: string, size = 9, anchor: Anchor = "middle", cls = "tm") => text(x, y, s, { size, anchor, cls });
const lbl = (x: number, y: number, s: string, size = 6.5, anchor: Anchor = "middle") => text(x, y, s, { size, anchor, cls: "tm dim" });
const ro = (x: number, y: number, s: string, key: string, size = 12) => text(x, y, s, { size, cls: "tm", a: { "data-readout": key } });
const screw = (x: number, y: number, r = 2.6) => path(ring(x, y, r) + seg([x - r * 0.62, y + r * 0.62], [x + r * 0.62, y - r * 0.62]), "s1");

/** Concentric, knurled rotary knob with a pointer line. */
function cknob(cx: number, cy: number, r: number, deg = -35) {
  const kn = range(0, 345, 15)
    .map((d) => seg(polar(cx, cy, r - 0.6, d), polar(cx, cy, r - 3.4, d)))
    .join("");
  return circle(cx, cy, r + 3.5, "s1") + circle(cx, cy, r, "f s") + path(kn, "s1") + circle(cx, cy, r * 0.56, "f s1") + line(cx, cy, ...polar(cx, cy, r * 0.5, deg), "s");
}

/** Push button with an engraved legend and an optional "armed" bar. */
function pb(x: number, y: number, w: number, h: number, label: string, on = false, size = 6.5) {
  return rect(x, y, w, h, "f s1", 2) + (on ? line(x + w * 0.3, y + 3.2, x + w * 0.7, y + 3.2, "s") : "") + tx(x + w / 2, y + h / 2 + (on ? 1.6 : 0.4), label, size);
}

/* ------------------------------------------------------------------ cockpit geometry */

// right windscreen: centre post → right post, glareshield → header
const WR: P2[] = [P(CL + 18, 560, 1.3), P(1520, 560, 1.3), P(1520, 142, 0.8), P(CL + 18, 142, 0.8)];
// left windscreen (runs off the left edge)
const WLb = { br: P(CL - 18, 560, 1.3), bl: P(40, 560, 1.3), tl: P(40, 142, 0.8), tr: P(CL - 18, 142, 0.8) };
const wlCut = atX(WLb.bl, WLb.tl, 0);
const WL: P2[] = [WLb.br, WLb.bl, wlCut, [0, WLb.tr[1]], WLb.tr];
// FO direct-vision window on the right sidewall (swings out toward the viewer). The side-window sills sit
// at panel-y 550, above the glareshield top (560 at the back, 572 at the lip), so a sill never meets it.
const SILL = 550;
const dvFB = P(1560, SILL, 1.25);
const dvFT = P(1560, 150, 0.78);
const dvSill = atX(dvFB, P(1560, SILL, 0.62), 1920);
const dvTop = atY(dvFT, P(1560, 150, 0.65), 0);
const DV: P2[] = [dvFB, dvSill, [1920, 0], dvTop, dvFT];
// captain's side window: a sliver at the left edge
const slFB = P(0, SILL, 1.25);
const slTop = atX(slFB, P(0, 150, 0.78), 0);
const slSill = atX(slFB, P(0, SILL, 0.62), 0);
const SL: P2[] = [slFB, slSill, slTop];

// bottom edge of the overhead panel, and the windscreen-header trim it lines up with (9 px above the glass)
const OH_BOT = 61;
// the FO's own control wheel: the nearest object in the frame, cropped by the bottom edge. Its right grip
// stays left of x ≈ 1555 so phones (which see about x 360–1560) keep the whole wheel, and its left grip
// passes 11–17 px clear of RTU 2 and its selector panel.
const FO_YOKE = { cx: 1379, cy: 1056, s: 1.08 };

const GS_LIP = P(0, 572, 0.95)[1]; // front lip of the glareshield
const GS_BOT = P(0, 642, 0.95)[1]; // bottom of the glareshield face
const GS_END = P(1540, 572, 0.95)[0]; // right end of the glareshield (meets the sidewall)

// display units: six in a row, symmetric about the centreline
const DW = 204;
const DH = 200;
const DY = 674;
const BZ = 18; // outer bezel margin
const UX = (() => {
  const w = DW + 2 * BZ, pair = 6, grp = 18;
  const total = 6 * w + 3 * pair + 2 * grp;
  const x0 = CL - total / 2;
  const lefts = [x0, x0 + w + pair, x0 + 2 * w + pair + grp, x0 + 3 * w + 2 * pair + grp, x0 + 4 * w + 2 * pair + 2 * grp, x0 + 5 * w + 3 * pair + 2 * grp];
  return lefts.map((l) => l + BZ); // screen-left x of each display
})();
const [X_PFD1, X_MFD1, X_ED1, X_ED2, X_MFD2, X_PFD2] = UX;

/* ------------------------------------------------------------------ windows + structure */

function windows() {
  const o: string[] = [];
  const rWR = [10, 12, 18, 18];
  const holes = rounded(WL, [10, 12, 0, 0, 18]) + rounded(WR, rWR) + rounded(DV, [12, 0, 0, 0, 18]) + rounded(SL, [8, 0, 0]);
  o.push(path(`M0 0H1920V1080H0Z${holes}`, "f", { "fill-rule": "evenodd" }));

  // window edges (only the real ones — never the canvas border)
  o.push(path(rounded([[0, WLb.tr[1]], WLb.tr, WLb.br, WLb.bl, wlCut], [0, 18, 10, 12, 0], false), "s"));
  o.push(path(rounded(WR, rWR), "s"));
  o.push(path(rounded([slTop, slFB, slSill], [0, 8, 0], false), "s"));

  // posts: twin flange lines + a rivet row
  const post = (aT: P2, aB: P2, bT: P2, bB: P2, n: number) => {
    const L = (u: number, s: number) => lerp(lerp(aT, aB, s), lerp(bT, bB, s), u);
    return (
      path(seg(L(0.24, 0.05), L(0.24, 0.97)) + seg(L(0.76, 0.05), L(0.76, 0.97)), "s1") +
      rivets(range(0, n - 1, 1).map((i) => L(0.5, 0.08 + (0.86 * (i + 0.5)) / n)), 1.5)
    );
  };
  o.push(post(WLb.tr, WLb.br, WR[3], WR[0], 11));
  o.push(post(WR[2], WR[1], dvFT, dvFB, 11));
  o.push(post(wlCut, WLb.bl, slTop, slFB, 5));

  // windscreen header: rivet rows + sun-visor rails with end brackets
  const hx1 = atY(dvFT, dvTop, 54)[0] - 14;
  o.push(rivets([...range(14, 350, 24), ...range(1112, hx1, 24)].map((x): P2 => [x, 53]), 1.3));
  o.push(path(hseg(10, 306, 34) + hseg(10, 306, 40), "s1"), hrun(1124, hx1 - 12, 34, "s1"), hrun(1124, hx1 - 12, 40, "s1"));
  o.push(path(rrect(1112, 29, 12, 16, 3) + rrect(hx1 - 18, 29, 12, 16, 3) + rrect(306, 29, 12, 16, 3), "f s1"));
  // header + glareshield-back trims (the header trim continues the overhead panel's bottom edge)
  o.push(hrun(0, atY(dvFT, dvTop, OH_BOT)[0] - 8, OH_BOT, "s1"), hrun(WLb.bl[0] - 34, P(1540, 560, 1.3)[0], 537, "s1"));
  o.push(rivets([...range(12, 370, 26), ...range(1100, WR[2][0] - 14, 26)].map((x): P2 => [x, 65.5]), 1.2));

  // parked wipers lying on the glass
  const wiper = (pv: P2, tip: P2) => {
    const b0 = lerp(pv, tip, 0.2), b1 = lerp(pv, tip, 1.05);
    const [u0, u1] = shift(b0, b1, -3.4);
    return path(seg(lerp(pv, tip, 0.06), tip), "s") + path(rounded([b0, b1, u1, u0], [1.5, 1.5, 1.5, 1.5]), "s1") + circle(pv[0], pv[1], 4.5, "f s");
  };
  o.push(wiper([1350, 524], [1056, 517]), wiper([292, 524], [588, 518]));

  // electrically heated windscreens: faint heater-film boundary just inside the glass
  o.push(path(rounded(inset(WR, 15), [6, 8, 12, 12]), "s1 dim"));
  const toX0 = (a: P2, b: P2) => atX(a, b, 0);
  o.push(path(rounded(offsetOpen([[0, WLb.tr[1]], WLb.tr, WLb.br, WLb.bl, wlCut], 15, toX0, toX0), [0, 12, 6, 8, 0], false), "s1 dim"));

  // DV window: the sliding sash is a solid band flush with the window frame (no glass strip outside it,
  // so no world can flicker round it), with its latch handle on it
  const dvEdge: P2[] = [dvTop, dvFT, dvFB, dvSill];
  const cut = (y0: boolean) => (a: P2, b: P2) => (y0 ? atY(a, b, 0) : atX(a, b, 1920));
  const sIn = offsetOpen(dvEdge, -31, cut(true), cut(false));
  // same corner radii as the window hole (18 top, 12 bottom) outside, and as the inner stroke inside
  o.push(path(rounded([...dvEdge, ...[...sIn].reverse()], [0, 18, 12, 0, 0, 5, 7, 0]), "f"));
  o.push(path(rounded(dvEdge, [0, 18, 12, 0], false), "s"), path(rounded(sIn, [0, 7, 5, 0], false), "s"));
  // sash rivets + handle (low on the front member) + latch
  const sMid = offsetOpen(dvEdge, -22, cut(true), cut(false));
  const rv = [0.42, 0.52, 0.62, 0.72, 0.82, 0.92].map((t) => lerp(sMid[2], sMid[1], t));
  const rs = [0.18, 0.32, 0.46, 0.6, 0.74, 0.88].map((t) => lerp(sMid[2], sMid[3], t));
  o.push(rivets([...rv, ...rs], 1.3));
  const hd: P2[] = [along(dvFB, dvFT, 0.13, 17), along(dvFB, dvFT, 0.33, 17), along(dvFB, dvFT, 0.33, 27), along(dvFB, dvFT, 0.13, 27)];
  o.push(path(rounded(hd, [5, 5, 5, 5]), "f s"), path(seg(along(dvFB, dvFT, 0.16, 22), along(dvFB, dvFT, 0.3, 22)), "s1"));
  o.push(circle(...along(dvFB, dvFT, 0.075, 22), 5.5, "f s"), circle(...along(dvFB, dvFT, 0.075, 22), 2, "s1"));
  return o.join("");
}

/** Standby magnetic compass hanging at the top of the centre post. */
function compass(cx: number, y: number) {
  const card = range(-16, 16, 4)
    .map((d) => vseg(cx + d, y + 16 + (d % 8 === 0 ? 0 : 2.5), y + 19.5))
    .join("");
  return (
    rect(cx - 6, y - 2, 12, 11, "f s1", 2) +
    rect(cx - 25, y + 8, 50, 30, "f s", 6) +
    rect(cx - 18, y + 13, 36, 14, "scr s1", 2) +
    path(card, "s1") +
    line(cx, y + 12, cx, y + 27, "s") +
    tx(cx - 8, y + 23.5, "33", 5.5, "middle", "tm dim") +
    tx(cx + 8, y + 23.5, "N", 5.5, "middle", "tm dim") +
    rect(cx - 15, y + 30, 30, 5, "s1", 1)
  );
}

function overhead() {
  const o: string[] = [];
  const yB = OH_BOT;
  const mb = [385, 487, 590, 685, 785, 880, 983, 1085];
  const X = (b: number, y: number) => ray(b, yB, y);
  o.push(path(poly([[X(385, 0), 0], [X(1085, 0), 0], [1085, yB], [385, yB]]), "f"));
  o.push(path(`M${q(X(385, 0))} 0L385 ${yB}H1085L${q(X(1085, 0))} 0`, "s"));
  o.push(path(hseg(X(385, 32), X(1085, 32), 32) + hseg(X(385, 6), X(1085, 6), 6), "s1"));
  o.push(path(mb.slice(1, -1).map((b) => seg([b, yB], [X(b, 0), 0])).join(""), "s1"));

  const item = (k: string, x: number, y: number) => {
    switch (k) {
      case "t": // toggle
        return rect(x - 4, y - 5, 8, 10, "s1", 2) + line(x, y + 1, x + 1.5, y - 8, "s");
      case "k": // knob
        return ell(x, y, 7.5, 5.2, "f s") + line(x, y, x + 4.5, y - 3.2, "s1");
      case "p": // lit push button
        return rect(x - 10, y - 5.5, 20, 11, "f s1", 2) + line(x - 6, y, x + 6, y, "s1");
      case "g": // guarded switch
        return rect(x - 7.5, y - 6.5, 15, 13, "s1", 2) + line(x, y + 2, x, y - 5, "s");
    }
    return "";
  };
  const rows: { y: number; ly: number; spec: string[]; names: string[] }[] = [
    { y: 46, ly: 37, spec: ["tttt", "kpp", "ppp", "gg", "ppp", "ppk", "tgtt"], names: ["WSHLD HEAT", "WIPER", "ANTI-ICE", "STBY", "BLEED AIR", "PRESS", "ENG START"] },
    { y: 22, ly: 12, spec: ["ppp", "tktt", "ptp", "kk", "ppp", "ttkt", "pkp"], names: ["PROBES", "AVIONICS", "HYD", "DOME", "ELEC", "FUEL", "APU"] },
  ];
  for (const r of rows) {
    for (let m = 0; m < 7; m++) {
      const x0 = X(mb[m], r.y), x1 = X(mb[m + 1], r.y);
      const ks = r.spec[m].split("");
      ks.forEach((k, i) => o.push(item(k, x0 + ((x1 - x0) * (i + 1)) / (ks.length + 1), r.y + 3)));
      const lx0 = X(mb[m], r.ly), lx1 = X(mb[m + 1], r.ly);
      o.push(lbl((lx0 + lx1) / 2, r.ly, r.names[m], 6));
    }
  }
  return o.join("");
}

/* ------------------------------------------------------------------ glareshield */

function fcp(x: number, y: number, w: number, h: number) {
  const o: string[] = [rect(x, y, w, h, "f s", 6)];
  o.push(screw(x + 7, y + 7, 2.2), screw(x + w - 7, y + 7, 2.2), screw(x + 7, y + h - 7, 2.2), screw(x + w - 7, y + h - 7, 2.2));
  const ky = y + h / 2 + 3;
  const knobAt = (cx: number, name: string, r = 14) => o.push(cknob(cx, ky, r), lbl(cx, y + 8, name, 6));
  knobAt(x + 34, "CRS 1");
  knobAt(x + 198, "HDG", 15.5);
  knobAt(x + w - 198, "ALT", 15.5);
  knobAt(x + w - 34, "CRS 2");
  // mode buttons, two blocks of 2×3
  const bw = 32, bh = 15;
  const block = (bx: number, names: string[], lit: number[]) =>
    names.forEach((n, i) => o.push(pb(bx + (i % 3) * (bw + 4), y + 13 + Math.floor(i / 3) * (bh + 5), bw, bh, n, lit.includes(i))));
  block(x + 62, ["NAV", "APPR", "BC", "HDG", "1/2 BNK", "STBY"], [3]);
  block(x + w - 62 - (3 * bw + 8), ["SPEED", "VS", "ALT", "TURB", "VNAV", "FLC"], [2]);
  // centre: selected-value readouts over the AP / YD engage bar
  const cx = x + w / 2;
  const win = (wx: number, ww: number, name: string, v: string) => o.push(lbl(wx + ww / 2, y + 7.5, name, 5.5), rect(wx, y + 12, ww, 13, "scr s1", 2), tx(wx + ww / 2, y + 18.8, v, 8));
  win(cx - 112, 52, "SPD", "250");
  win(cx - 54, 50, "HDG", "080");
  win(cx + 2, 54, "ALT", "FL370");
  win(cx + 62, 50, "V/S", "+0");
  o.push(pb(cx - 82, y + 32, 50, 18, "AP ENG", true, 7));
  o.push(rect(cx - 25, y + 32, 50, 18, "f s1", 2), path(`M${q(cx - 13)} ${q(y + 41)}h26M${q(cx - 9)} ${q(y + 37.5)}l-4 3.5 4 3.5M${q(cx + 9)} ${q(y + 37.5)}l4 3.5-4 3.5`, "s1"));
  o.push(pb(cx + 32, y + 32, 50, 18, "YD ENG", true, 7));
  // pitch wheel
  const wx = cx + 92;
  o.push(rect(wx, y + 30, 14, 22, "f s1", 3), path(range(0, 5, 1).map((i) => hseg(wx + 2, wx + 12, y + 33 + i * 3.4)).join(""), "s1"));
  return o.join("");
}

function dcp(x: number, y: number, w: number, h: number) {
  const o: string[] = [rect(x, y, w, h, "f s", 5)];
  o.push(screw(x + 6, y + 6, 2), screw(x + w - 6, y + 6, 2), screw(x + 6, y + h - 6, 2), screw(x + w - 6, y + h - 6, 2));
  const ky = y + h / 2 + 3;
  o.push(cknob(x + 28, ky, 13, 20), lbl(x + 28, y + 8, "RANGE", 5.5));
  o.push(cknob(x + w - 26, ky, 11, -60), lbl(x + w - 26, y + 8, "MENU", 5.5));
  const names = ["NAV", "FRMT", "TCAS", "WX", "BRG1", "BRG2", "TERR", "REFS"];
  const bw = 30, bh = 15, bx = x + 54;
  names.forEach((n, i) => o.push(pb(bx + (i % 4) * (bw + 3), y + 12 + Math.floor(i / 4) * (bh + 5), bw, bh, n, i === 2)));
  return o.join("");
}

function glareshield() {
  const o: string[] = [];
  const endBack = P(1540, 560, 1.3);
  // top surface: defog grilles near the glass, pad seam, right end against the sidewall
  const grille = (x0: number, x1: number) =>
    range(x0, x1, 10)
      .map((x) => seg([x, 534], [ray(x, 534, 547), 547]))
      .join("");
  for (const [a, b] of [[306, 762], [884, 1332]]) for (let gx = a; gx < b; gx += 80) o.push(path(grille(gx, Math.min(b, gx + 70)), "s1"));
  o.push(hrun(0, atY(endBack, [GS_END, GS_LIP], 571)[0], 571, "s1"));
  o.push(path(seg(endBack, [GS_END, GS_LIP]), "s"));
  // the lip (bold), face bottom
  o.push(hrun(0, GS_END - 200, GS_LIP, "s3", 340), path(`M${q(GS_END - 200)} ${q(GS_LIP)}H${q(GS_END - 9)}Q${q(GS_END)} ${q(GS_LIP)} ${q(GS_END)} ${q(GS_LIP + 9)}V${q(GS_BOT)}`, "s3"));
  o.push(hrun(0, GS_END, GS_BOT, "s", 340));
  // panels on the face
  const fy = 588, fh = 58;
  o.push(fcp(432, fy, 696, fh));
  o.push(dcp(180, fy, 236, fh), dcp(1144, fy, 236, fh));
  o.push(annunciator(34, 594, 62, 36, "MASTER\nCAUTION", "caution"), annunciator(104, 594, 62, 36, "MASTER\nWARNING", "warning"));
  o.push(annunciator(1396, 594, 62, 36, "MASTER\nWARNING", "warning"), annunciator(1466, 594, 62, 36, "MASTER\nCAUTION", "caution"));
  return o.join("");
}

/* ------------------------------------------------------------------ Pro Line 4 display pages */

function pfd(x: number, y: number, w: number, h: number) {
  const o: string[] = [];
  const sw = 34, sx = x + 5;
  const aw = 38, ax = x + w - 14 - aw;
  const top = y + 22, bot = y + 132, cy = (top + bot) / 2;
  const adL = sx + sw + 5, adR = ax - 6, cx = (adL + adR) / 2;
  const K = 2.4; // px per degree of pitch
  const id = `adi${Math.round(x)}`;

  // ADI: horizon + pitch ladder (+ a faint ground fan) that the engine rolls and pitches
  const lad: string[] = [], nums: string[] = [];
  for (const p of [-30, -25, -20, -15, -10, -5, -2.5, 2.5, 5, 10, 15, 20, 25, 30]) {
    const yy = cy - p * K;
    const hw = p % 10 === 0 ? 19 : p % 5 === 0 ? 10 : 5;
    lad.push(hseg(cx - hw, cx + hw, yy));
    if (p % 10 === 0) {
      const tk = p > 0 ? 3.5 : -3.5;
      lad.push(vseg(cx - hw, yy, yy + tk) + vseg(cx + hw, yy, yy + tk));
      nums.push(tx(cx - hw - 8, yy, String(Math.abs(p)), 7), tx(cx + hw + 8, yy, String(Math.abs(p)), 7));
    }
  }
  const fan = [-2, -1, 1, 2].map((i) => seg([cx + i * 9, cy + 4], [cx + i * 96, cy + 150])).join("");
  o.push(el("clipPath", { id }, rect(adL, top, adR - adL, bot - top, "", 8)));
  o.push(
    g(
      { "clip-path": `url(#${id})` },
      g({ "data-part": "attitude", "data-cx": cx, "data-cy": cy, "data-ppd": K / 10 }, line(cx - 240, cy, cx + 240, cy, "s"), path(fan, "s1 dim"), path(lad.join(""), "s1"), ...nums),
    ),
  );
  o.push(rect(adL, top, adR - adL, bot - top, "s1", 8));
  // roll scale, fixed index, moving sky pointer + slip bar
  const rr = 47;
  o.push(path(arc(cx, cy, rr, -60, 60), "s1"));
  o.push(path([-60, -45, -30, -20, -10, 10, 20, 30, 45, 60].map((d) => seg(polar(cx, cy, rr, d), polar(cx, cy, rr + (Math.abs(d) % 30 === 0 ? 7 : 4), d))).join(""), "s1"));
  o.push(path(`M${q(cx)} ${q(cy - rr)}l-4.5 -7h9z`, "f s1"));
  o.push(g({ "data-needle": "turn", "data-cx": cx, "data-cy": cy, "data-from": 30, "data-to": -30 }, path(`M${q(cx)} ${q(cy - rr + 1.5)}l-5 8h10z`, "f s"), rect(cx - 6, cy - rr + 11.5, 12, 3, "s1")));
  // aircraft symbol (single-cue delta) + flight-director cue
  o.push(path(`M${q(cx)} ${q(cy)}L${q(cx - 34)} ${q(cy + 12)}H${q(cx - 20)}L${q(cx)} ${q(cy + 5)}L${q(cx + 20)} ${q(cy + 12)}H${q(cx + 34)}Z`, "f s"));
  o.push(path(`M${q(cx - 33)} ${q(cy + 3)}L${q(cx)} ${q(cy - 8)}L${q(cx + 33)} ${q(cy + 3)}`, "s1"));

  // speed tape: FL370 at M.77 is 250 KIAS (CRJ200 / CL850 Mmo is M.85); story.ts drives the live readout
  const IAS = 250;
  const sp: string[] = [], sl: string[] = [];
  for (let v = IAS - 60; v <= IAS + 60; v += 5) {
    const yy = cy - (v - IAS);
    if (yy < top + 4 || yy > bot - 4) continue;
    sp.push(hseg(sx + sw - (v % 10 === 0 ? 7 : 4), sx + sw, yy));
    if (v % 20 === 10 && Math.abs(v - IAS) >= 20) sl.push(tx(sx + sw / 2 - 3, yy, String(v), 7.5));
  }
  o.push(rect(sx, top, sw, bot - top, "s1", 2), path(sp.join(""), "s1"), ...sl);
  o.push(path(vseg(sx + sw - 2, cy - 11, cy - 25) + `M${q(sx + sw - 5)} ${q(cy - 21)}L${q(sx + sw - 2)} ${q(cy - 25)}L${q(sx + sw + 1)} ${q(cy - 21)}`, "s"));
  o.push(path(`M${q(sx - 1)} ${q(cy - 10)}H${q(sx + sw - 3)}L${q(sx + sw + 4)} ${q(cy)}L${q(sx + sw - 3)} ${q(cy + 10)}H${q(sx - 1)}Z`, "f s"), ro(sx + sw / 2 - 1, cy, String(IAS), "ias", 12));
  o.push(tx(sx + sw / 2, y + 11, String(IAS), 8), tx(sx + sw / 2, bot + 9, "M.77", 7.5));

  // altitude tape + selected altitude + baro
  const ALT = 37000;
  const at: string[] = [], al: string[] = [];
  for (let v = ALT - 300; v <= ALT + 300; v += 50) {
    const yy = cy - (v - ALT) * 0.2;
    if (yy < top + 4 || yy > bot - 4) continue;
    at.push(hseg(ax, ax + (v % 100 === 0 ? 7 : 4), yy));
    if (v % 100 === 0 && v !== ALT) al.push(tx(ax + aw / 2 + 3, yy, String(v), 7));
  }
  o.push(rect(ax, top, aw, bot - top, "s1", 2), path(at.join(""), "s1"), ...al);
  o.push(path(`M${q(ax + aw + 1)} ${q(cy - 11)}H${q(ax + 3)}L${q(ax - 4)} ${q(cy)}L${q(ax + 3)} ${q(cy + 11)}H${q(ax + aw + 1)}Z`, "f s"), ro(ax + aw / 2 + 1, cy, "37000", "alt", 10.5));
  o.push(rect(ax + 2, y + 5, aw - 4, 13, "s1", 2), tx(ax + aw / 2, y + 11.5, "37000", 7.5), tx(ax + aw / 2, bot + 9, "STD", 7.5));

  // vertical speed: scale + pointer pivoting off the right edge
  const vx = ax + aw + 3;
  o.push(path([0, 12, -12, 24, -24, 40, -40].map((d) => hseg(vx, vx + (d % 24 === 0 ? 7 : 4), cy - d)).join(""), "s1"));
  o.push(g({ "data-needle": "vsi", "data-cx": x + w + 46, "data-cy": cy, "data-from": -35, "data-to": 35 }, line(x + w + 46, cy, vx + 1, cy, "s")));

  // HSI: compass card turned by the heading
  const hc = y + h + 42, R = 82;
  const card = range(0, 355, 5)
    .map((d) => seg(polar(cx, hc, R, d), polar(cx, hc, R - (d % 10 === 0 ? 8 : 4), d)))
    .join("");
  const cardLbl = range(0, 330, 30).map((d) => {
    const [lx, ly] = polar(cx, hc, R - 17, d);
    const s = d === 0 ? "N" : d === 90 ? "E" : d === 180 ? "S" : d === 270 ? "W" : String(d / 10);
    return text(lx, ly, s, { size: 7.5, cls: "tm", a: { transform: `rotate(${d} ${q(lx)} ${q(ly)})` } });
  });
  const [c0, c1] = [polar(cx, hc, R - 11, 78), polar(cx, hc, R - 46, 78)];
  o.push(
    g(
      { "data-needle": "hdg", "data-cx": cx, "data-cy": hc, "data-from": 0, "data-to": -360, transform: `rotate(-80 ${q(cx)} ${q(hc)})` },
      circle(cx, hc, R, "s1"),
      path(card, "s1"),
      ...cardLbl,
      path(seg(c0, c1), "s"),
      path(`M${xy(polar(cx, hc, R - 7, 78))}L${xy(polar(cx, hc, R - 15, 75))}L${xy(polar(cx, hc, R - 15, 81))}Z`, "f s1"),
    ),
  );
  o.push(path(`M${q(cx)} ${q(hc - R + 0.5)}l-4 -6h8z`, "f s1"), rect(cx - 17, hc - R - 23, 34, 15, "f s", 2), ro(cx, hc - R - 15.5, "080", "hdg", 10));
  o.push(tx(x + 5, y + h - 27, "FMS1", 7.5, "start"), tx(x + 5, y + h - 16, "CRS 078", 6.5, "start", "tm dim"));
  o.push(tx(x + w - 5, y + h - 27, "CRG", 7.5, "end"), tx(x + w - 5, y + h - 16, "42.0 NM", 6.5, "end", "tm dim"));
  // flight mode annunciations
  o.push(tx(adL + 15, y + 11, "HDG", 8), rect(cx - 11, y + 4, 22, 14, "s1", 2), tx(cx, y + 11, "AP", 8), tx(adR - 15, y + 11, "ALT", 8));
  return o.join("");
}

function mfd(x: number, y: number, w: number, h: number, seed: number, flip: boolean) {
  const o: string[] = [];
  const cx = x + w / 2, ac = y + h - 26, R = 150;
  const rand = rng(seed);
  // weather / terrain contours (behind everything)
  const blob = (bx: number, by: number, r: number) => {
    const pts: P2[] = range(0, 9, 1).map((i) => {
      const a = (i / 10) * Math.PI * 2, rr = r * (0.72 + rand() * 0.5);
      return [bx + Math.cos(a) * rr * 1.35, by + Math.sin(a) * rr * 0.8];
    });
    return smoothPath(pts, true);
  };
  const s = flip ? -1 : 1;
  const w1 = polar(cx, ac, R * 0.78, -34 * s), w2 = polar(cx, ac, R * 0.5, 38 * s);
  o.push(path(blob(w1[0], w1[1], 22), "s1 dim"), path(blob(w1[0] + 3, w1[1] + 1, 11), "s1"));
  o.push(path(blob(w2[0], w2[1], 15), "s1 dim"), path(blob(w2[0] - 2, w2[1], 7), "s1"));
  // compass arc card (rotates with heading)
  const card = range(0, 355, 5)
    .map((d) => seg(polar(cx, ac, R, d), polar(cx, ac, R - (d % 10 === 0 ? 9 : 5), d)))
    .join("");
  const lbls = range(0, 330, 30).map((d) => {
    const [lx, ly] = polar(cx, ac, R - 18, d);
    const t = d === 0 ? "N" : d === 90 ? "E" : d === 180 ? "S" : d === 270 ? "W" : String(d / 10);
    return text(lx, ly, t, { size: 8, cls: "tm", a: { transform: `rotate(${d} ${q(lx)} ${q(ly)})` } });
  });
  o.push(g({ "data-needle": "hdg", "data-cx": cx, "data-cy": ac, "data-from": 0, "data-to": -360, transform: `rotate(-80 ${q(cx)} ${q(ac)})` }, circle(cx, ac, R, "s1"), path(card, "s1"), ...lbls));
  // half-range ring, drawn as dashes
  o.push(path(range(-70, 64, 9).map((d) => arc(cx, ac, R / 2, d, d + 4.5)).join(""), "s1"));
  o.push(tx(...polar(cx, ac, R / 2 + 9, -58), "20", 7, "middle", "tm dim"));
  // route
  const p1 = polar(cx, ac, R * 0.62, -2), p2 = polar(cx, ac, R * 1.0, 24 * s), p3 = polar(cx, ac, R * 1.6, 42 * s);
  const star = (p: P2) => `M${q(p[0])} ${q(p[1] - 5.5)}L${q(p[0] + 1.6)} ${q(p[1] - 1.6)}L${q(p[0] + 5.5)} ${q(p[1])}L${q(p[0] + 1.6)} ${q(p[1] + 1.6)}L${q(p[0])} ${q(p[1] + 5.5)}L${q(p[0] - 1.6)} ${q(p[1] + 1.6)}L${q(p[0] - 5.5)} ${q(p[1])}L${q(p[0] - 1.6)} ${q(p[1] - 1.6)}Z`;
  const vor = (p: P2) => poly(range(0, 300, 60).map((d) => polar(p[0], p[1], 6, d + 30))) + ring(p[0], p[1], 1.2);
  o.push(path(seg(polar(p1[0], p1[1], 120, 300), polar(p1[0], p1[1], 120, 120)), "s1 dim"));
  o.push(path(seg([cx, ac - 10], p1), "s"), path(seg(p1, p2) + seg(p2, p3), "s1"), path(vor(p1) + star(p2), "s"));
  o.push(tx(p1[0] + 9, p1[1] + 1, "CRG", 7.5, "start"), tx(p2[0] + 9 * s, p2[1] + 1, "OMN", 7.5, flip ? "end" : "start"));
  // airport + traffic
  const ap = polar(cx, ac, R * 0.34, -48 * s);
  o.push(path(ring(ap[0], ap[1], 3.5) + [0, 90, 180, 270].map((d) => seg(polar(ap[0], ap[1], 3.5, d), polar(ap[0], ap[1], 6.5, d))).join(""), "s1"), tx(ap[0], ap[1] + 11, "KSGJ", 6.5, "middle", "tm dim"));
  const dia = (p: P2) => `M${q(p[0])} ${q(p[1] - 4.5)}l4.5 4.5-4.5 4.5-4.5-4.5z`;
  const t1 = polar(cx, ac, R * 0.4, 26 * s), t2 = polar(cx, ac, R * 0.86, -18 * s);
  o.push(path(dia(t1) + dia(t2), "s1"), tx(t1[0], t1[1] - 9, "+12", 6.5, "middle", "tm dim"), tx(t2[0], t2[1] + 10, "-05", 6.5, "middle", "tm dim"));
  // ownship
  o.push(path(vseg(cx, ac - 10, ac + 10) + `M${q(cx - 10)} ${q(ac)}L${q(cx)} ${q(ac - 3)}L${q(cx + 10)} ${q(ac)}` + hseg(cx - 4.5, cx + 4.5, ac + 9), "s"));
  // heading box + lubber
  o.push(rect(cx - 17, y + 4, 34, 15, "f s", 2), ro(cx, y + 11.5, "080", "hdg", 9), path(`M${q(cx)} ${q(ac - R - 1)}l-4 -5.5h8z`, "f s1"));
  // data blocks: M.77 at FL370 is TAS 442; with 270/85 on an 080 heading that's a tailwind, GS 525
  o.push(tx(x + 6, y + 10, "GS 525", 7.5, "start"), tx(x + 6, y + 21, "TAS 442", 7, "start", "tm dim"));
  o.push(tx(x + w - 6, y + 10, "CRG", 7.5, "end"), tx(x + w - 6, y + 21, "42.0 NM", 7, "end", "tm dim"));
  // wind arrow (heading-up): 270/85 on an 080 heading blows from behind, 10° right of the nose
  const wa: P2 = [x + 14, y + h - 45], wd = 10;
  const wt = polar(wa[0], wa[1], 9, wd);
  o.push(path(seg(polar(wa[0], wa[1], 9, wd + 180), wt) + `M${xy(polar(wt[0], wt[1], 5, wd + 148))}L${xy(wt)}L${xy(polar(wt[0], wt[1], 5, wd + 212))}`, "s1"), tx(x + 6, y + h - 28, "270/85", 7, "start", "tm dim"));
  o.push(tx(x + 6, y + h - 12, "TFC", 7, "start", "tm dim"), tx(x + w - 6, y + h - 12, "WX +T", 7, "end", "tm dim"));
  return o.join("");
}

/** EICAS round dial: arc, ticks, redline, needle driven by `name`, digital readout. */
function dial(cx: number, cy: number, r: number, name: string, v: number, readout: string) {
  const a0 = -150, a1 = 60;
  const ticks = range(0, 10, 1)
    .map((i) => seg(polar(cx, cy, r, a0 + 21 * i), polar(cx, cy, r - (i % 5 === 0 ? 6 : 3.5), a0 + 21 * i)))
    .join("");
  return (
    path(arc(cx, cy, r, a0, a1), "s1") +
    path(ticks, "s1") +
    // redline: a short radial standing outside the arc, so it never reads as a second needle
    line(...polar(cx, cy, r + 1.5, a1), ...polar(cx, cy, r + 6.5, a1), "s") +
    g({ "data-needle": name, "data-cx": cx, "data-cy": cy, "data-from": a0, "data-to": a1, transform: `rotate(${q(a0 + (a1 - a0) * v)} ${q(cx)} ${q(cy)})` }, line(cx, cy, cx, cy - r + 3, "s")) +
    circle(cx, cy, 2.2, "f s1") +
    (name === "rpm" ? path(`M${xy(polar(cx, cy, r + 1.5, a0 + (a1 - a0) * 0.9))}L${xy(polar(cx, cy, r + 7, a0 + (a1 - a0) * 0.9 - 6))}L${xy(polar(cx, cy, r + 7, a0 + (a1 - a0) * 0.9 + 6))}Z`, "s1") : "") +
    rect(cx + 1, cy + 4, 28, 13, "f s1", 2) +
    tx(cx + 15, cy + 10.6, readout, 8.5)
  );
}

function ed1(x: number, y: number, w: number, h: number) {
  const o: string[] = [];
  const c1 = x + 30, c2 = x + 90, mid = x + 60;
  o.push(dial(c1, y + 38, 22, "rpm", 0.87, "89.6"), dial(c2, y + 38, 22, "rpm", 0.87, "89.4"), lbl(mid, y + 14, "N1", 7), tx(mid, y + 62, "CRZ", 7));
  o.push(dial(c1, y + 100, 18, "man", 0.8, "781"), dial(c2, y + 100, 18, "man", 0.8, "776"), lbl(mid, y + 80, "ITT", 7));
  const rows: [string, string, string][] = [["94.1", "N2", "94.0"], ["1460", "FF PPH", "1450"], ["82", "OIL TEMP", "81"], ["61", "OIL PRESS", "60"]];
  rows.forEach(([a, l, b], i) => {
    const yy = y + 140 + i * 14;
    o.push(tx(c1, yy, a, 8.5), lbl(mid, yy, l, 6), tx(c2, yy, b, 8.5));
  });
  o.push(path(vseg(x + 122, y + 8, y + h - 8), "s1 dim"));
  // crew-alerting messages (shown by the engine with the master caution)
  o.push(g({ "data-part": "cas" }, ...["AP TRIM IS ND", "YAW DAMPER", "SPOILERONS"].map((m, i) => text(x + 127, y + 13 + i * 11, m, { size: 7, anchor: "start", cls: "tm cas" }))));
  const rc = x + 163;
  o.push(lbl(rc, y + 106, "FLAPS", 6), rect(rc - 13, y + 112, 26, 13, "s1", 2), tx(rc, y + 118.5, "0", 8.5));
  o.push(lbl(rc, y + 136, "GEAR", 6));
  for (const [gx, gy] of [[rc - 9, y + 142], [rc - 22, y + 156], [rc + 4, y + 156]] as P2[]) o.push(rect(gx, gy, 18, 10, "s1", 1.5), tx(gx + 9, gy + 5.2, "UP", 5.5));
  o.push(lbl(rc, y + 180, "FUEL LBS", 6), tx(rc, y + 191, "11810", 8.5));
  return o.join("");
}

function ed2(x: number, y: number, w: number) {
  const o: string[] = [];
  const cx = x + w / 2;
  o.push(tx(cx, y + 11, "FUEL", 8.5), path(hseg(cx - 17, cx + 17, y + 19), "s1"));
  // engines + feed lines with open shut-off valves
  for (const s of [-1, 1]) {
    const ex = cx + s * 54;
    o.push(rect(ex - 17, y + 28, 34, 16, "s1", 3), tx(ex, y + 36, s < 0 ? "ENG 1" : "ENG 2", 6));
    o.push(path(`M${q(cx + s * 40)} ${q(y + 80)}V${q(y + 60)}H${q(ex)}V${q(y + 44)}`, "s1"));
    o.push(circle(cx + s * 47, y + 60, 4, "f s1"), path(hseg(cx + s * 47 - 3.5, cx + s * 47 + 3.5, y + 60), "s"));
  }
  // wing tanks + centre tank
  const wing = (s: number): P2[] => [[cx + s * 20, y + 74], [cx + s * 94, y + 91], [cx + s * 96, y + 105], [cx + s * 20, y + 116]];
  o.push(path(rounded(wing(-1), [0, 3, 3, 0]), "s"), path(rounded(wing(1), [0, 3, 3, 0]), "s"), rect(cx - 20, y + 68, 40, 52, "s", 2));
  o.push(tx(cx - 58, y + 103, "4810", 9), tx(cx + 58, y + 103, "4790", 9), tx(cx, y + 97, "2210", 8));
  o.push(lbl(cx - 58, y + 92, "L WING", 5.5), lbl(cx + 58, y + 92, "R WING", 5.5), lbl(cx, y + 84, "CTR", 5.5));
  o.push(path(ring(cx - 32, y + 108, 3.5) + ring(cx + 32, y + 108, 3.5), "s1"));
  // crossflow (closed)
  o.push(path(`M${q(cx - 70)} ${q(y + 108)}V${q(y + 134)}H${q(cx - 6)}M${q(cx + 6)} ${q(y + 134)}H${q(cx + 70)}V${q(y + 108)}`, "s1"));
  o.push(circle(cx, y + 134, 5.5, "f s1"), path(vseg(cx, y + 129, y + 139), "s"), lbl(cx, y + 146, "XFLOW", 5.5));
  o.push(lbl(cx, y + 162, "TOTAL FUEL", 6), tx(cx, y + 174, "11810 LBS", 9));
  o.push(tx(cx - 50, y + 191, "TEMP -18°C", 6.5, "middle", "tm dim"), tx(cx + 50, y + 191, "USED 1240", 6.5, "middle", "tm dim"));
  return o.join("");
}

/** A Pro Line 4 display unit: chunky outer bezel around the kit display. */
function unit(x: number, content: string, name: string) {
  return (
    rect(x - BZ, DY - 14, DW + 2 * BZ, DH + 38, "f s", 10) +
    lbl(x + DW / 2, DY + DH + 17, name, 5.5) +
    circle(x + DW / 2, DY - 7, 2.4, "s1") +
    display(x, DY, DW, DH, content) +
    screw(x - 11, DY - 7, 2.2) +
    screw(x + DW + 11, DY - 7, 2.2) +
    screw(x - 11, DY + DH + 16, 2.2) +
    screw(x + DW + 11, DY + DH + 16, 2.2)
  );
}

/* ------------------------------------------------------------------ main panel, lower panel, pedestal */

function mainPanel() {
  const o: string[] = [];
  o.push(path(vseg(20, GS_BOT, 1080) + vseg(1540, GS_BOT, 1080), "s"));
  // machined bays around each pair of displays (their tops tuck under the glareshield)
  const bay = (l: number, r: number) => `M${q(l)} ${q(GS_BOT)}V${q(DY + DH + 17)}Q${q(l)} ${q(DY + DH + 29)} ${q(l + 12)} ${q(DY + DH + 29)}H${q(r - 12)}Q${q(r)} ${q(DY + DH + 29)} ${q(r)} ${q(DY + DH + 17)}V${q(GS_BOT)}`;
  for (const i of [0, 2, 4]) o.push(path(bay(UX[i] - BZ - 5, UX[i + 1] + DW + BZ + 5), "s1"));
  o.push(unit(X_PFD1, pfd(X_PFD1, DY, DW, DH), "PFD 1"), unit(X_MFD1, mfd(X_MFD1, DY, DW, DH, 7, true), "MFD 1"));
  o.push(unit(X_ED1, ed1(X_ED1, DY, DW, DH), "EICAS 1"), unit(X_ED2, ed2(X_ED2, DY, DW), "EICAS 2"));
  o.push(unit(X_MFD2, mfd(X_MFD2, DY, DW, DH, 11, false), "MFD 2"), unit(X_PFD2, pfd(X_PFD2, DY, DW, DH), "PFD 2"));
  return o.join("");
}

function rtu(x: number, y: number, w: number, h: number, rows: [string, string, string][]) {
  const o: string[] = [rect(x, y, w, h, "f s", 4)];
  o.push(screw(x + 6, y + 6, 1.8), screw(x + 6, y + h - 6, 1.8));
  const sx = x + 30, sy = y + 6, sw = w - 76, sh = h - 12;
  o.push(rect(sx, sy, sw, sh, "scr s1", 2));
  rows.forEach(([a, b, c], i) => {
    const yy = sy + 7 + i * 12;
    o.push(tx(sx + 4, yy, a, 6, "start", "tm dim"), tx(sx + 29, yy, b, 8.5, "start"), tx(sx + sw - 4, yy, c, 7, "end", "tm dim"));
  });
  o.push(pb(x + 9, y + 11, 16, 11, "1/2", false, 5.5), pb(x + 9, y + 28, 16, 11, "DME", false, 5.5));
  o.push(cknob(x + w - 23, y + h / 2, 13));
  return o.join("");
}

function clock(cx: number, cy: number, r: number) {
  const ticks = range(0, 354, 6)
    .map((d) => seg(polar(cx, cy, r - 1, d), polar(cx, cy, r - (d % 30 === 0 ? 5 : 2.5), d)))
    .join("");
  return (
    circle(cx, cy, r + 5, "f s") +
    circle(cx, cy, r, "face s1") +
    path(ticks, "s1") +
    path(seg([cx, cy], polar(cx, cy, r * 0.5, 305)) + seg([cx, cy], polar(cx, cy, r * 0.78, 62)), "s") +
    line(...polar(cx, cy, r * 0.22, 200), ...polar(cx, cy, r * 0.86, 20), "s1") +
    circle(cx, cy, 2, "f s1") +
    tx(cx, cy + r * 0.45, "UTC", 5.5, "middle", "tm dim")
  );
}

function selector(cx: number, cy: number, name: string) {
  const marks: [number, string][] = [[-50, "1"], [0, "NORM"], [50, "2"]];
  return (
    path(marks.map(([d]) => seg(polar(cx, cy, 12, d), polar(cx, cy, 15, d))).join(""), "s1") +
    marks.map(([d, s]) => tx(...polar(cx, cy, 21, d), s, 5, "middle", "tm dim")).join("") +
    circle(cx, cy, 9.5, "f s") +
    path(seg(polar(cx, cy, 8, 180), polar(cx, cy, 8, 0)), "s") +
    lbl(cx, cy + 17, name, 5.5)
  );
}

function lowerPanels() {
  const o: string[] = [];
  // RTU 2 sits close to the pedestal so the FO wheel's left grip passes clear of its knob and selectors
  const r1x = X_MFD1 + 18, r2x = 1014;
  o.push(rtu(r1x, 908, 180, 50, [["COM1", "121.900", "118.70"], ["NAV1", "110.30", "113.50"], ["ATC", "4271", "TA/RA"]]));
  o.push(rtu(r2x, 908, 180, 50, [["COM2", "134.850", "121.50"], ["NAV2", "112.60", "115.20"], ["ADF", "359", "ANT"]]));
  for (const px of [r1x, r2x]) {
    o.push(rect(px, 966, 180, 48, "f s1", 3), screw(px + 6, 972, 1.8), screw(px + 174, 972, 1.8));
    o.push(selector(px + 40, 990, "ATT/HDG"), selector(px + 90, 990, "AIR DATA"), selector(px + 140, 990, "DISPLAY"));
  }
  const c1 = X_PFD1 + DW / 2, c2 = X_PFD2 + DW / 2;
  o.push(clock(c1, 934, 24), clock(c2, 934, 24));
  for (const c of [c1, c2]) o.push(pb(c - 25, 967, 23, 11, "CHR", false, 5.5), pb(c + 2, 967, 23, 11, "ET", false, 5.5));
  // knee-panel lower edges: below them is the dark foot well
  o.push(path("M20 1030H546Q556 1030 556 1020", "s"), path("M1004 1020Q1004 1030 1014 1030H1540", "s"));
  for (const fx of [r1x + 14, r1x + 166, r2x + 14, r2x + 166]) o.push(screw(fx, 1022, 2.6));
  // panel / flood light rheostats: beside the pedestal on the left, in the open bay between the FO wheel's
  // left grip and the clock on the right
  for (const kx of [(r1x + 180 + 556) / 2, 1314]) {
    o.push(cknob(kx, 934, 10, 30), lbl(kx, 916, "PNL", 5.5), cknob(kx, 984, 10, -60), lbl(kx, 966, "FLOOD", 5.5));
  }
  return o.join("");
}

/**
 * FMS CDU on the forward pedestal: bezel, screen, line-select keys, MSG / EXEC lamps. Its keypad sits
 * below the throttle-quadrant cover, which hides it, so only what shows above the cover is drawn.
 */
function cdu(x: number, y: number, w: number, title: string, rows: [string, string][]) {
  const o: string[] = [rect(x, y, w, 1052 - y, "f s", 7)];
  const sx = x + 30, sw = w - 60, sy = y + 8, sh = 78;
  o.push(rect(sx, sy, sw, sh, "scr s1", 3), tx(sx + sw / 2, sy + 8, title, 7.5));
  const ly = (i: number) => sy + 20 + i * 12;
  rows.forEach(([l, r], i) => o.push(tx(sx + 5, ly(i), l, 7, "start"), tx(sx + sw - 5, ly(i), r, 7, "end")));
  o.push(path(range(0, rows.length - 1, 1).map((i) => rrect(x + 9, ly(i) - 3, 15, 7, 1.5) + rrect(x + w - 24, ly(i) - 3, 15, 7, 1.5)).join(""), "s1"));
  // annunciators above the line-select keys
  o.push(path(rrect(x + 7, y + 10, 19, 9, 2) + rrect(x + w - 26, y + 10, 19, 9, 2), "s1"), lbl(x + 16.5, y + 14.6, "MSG", 4.8), lbl(x + w - 16.5, y + 14.6, "EXEC", 4.8));
  return o.join("");
}

function pedestal() {
  const o: string[] = [];
  // the pedestal hangs from the EICAS bay's lower edge (no top stroke of its own: three bold lines in 8 px read as a bar)
  o.push(path(vseg(556, DY + DH + 29, 1080) + vseg(1004, DY + DH + 29, 1080), "s"));
  o.push(
    cdu(568, 912, 206, "ACT RTE 1 LEGS   1/2", [["078°", "42 NM"], ["CRG", ".77/FL370"], ["091°", "61 NM"], ["OMN", ".77/FL370"], ["<RTE 2", "RTE DATA>"]]),
    cdu(786, 912, 206, "PROGRESS   1/3", [["TO  CRG", "DTG 42"], ["ETA 1432Z", "FUEL 11.8"], ["NEXT OMN", "DTG 103"], ["ETA 1441Z", "FUEL 11.5"], ["<POS REF", "NAV STAT>"]]),
  );
  o.push(quadrant());
  return o.join("");
}

/**
 * Throttle quadrant: the nearest thing on the pedestal, so it is drawn at 1.25× panel scale and cropped by
 * the bottom edge. A curved cover (sides running to the vanishing point) hides the CDU keypads; the four
 * levers stand against that plain cover, so no lever outline crosses a key or a label.
 */
function quadrant() {
  const o: string[] = [];
  const S = 1.25;
  const x0 = 598, x1 = 962, xm = (x0 + x1) / 2, yE = 1034, yC = 990; // cover top: quadratic (x0,yE) → (xm,yC) → (x1,yE)
  const topY = (x: number) => {
    const t = (x - x0) / (x1 - x0);
    return yE - 2 * (yE - yC) * t * (1 - t);
  };
  const xb0 = ray(x0, yE, 1080), xb1 = ray(x1, yE, 1080);
  o.push(path(`M${x0} ${yE}Q${xm} ${yC} ${x1} ${yE}L${q(xb1)} 1080H${q(xb0)}Z`, "f s"));
  // rim: a parallel line just inside the cover's top edge
  o.push(path(`M${x0 + 9} ${yE + 6}Q${xm} ${yC + 6} ${x1 - 9} ${yE + 6}`, "s1"));
  const xs = { splr: 652, t1: 740, t2: 820, flap: 902 };
  // detent scales hanging off the rim, outboard of the spoiler and flap levers
  const tick = (x: number, len: number) => seg([x, topY(x) + 9], [x, topY(x) + 9 + len]);
  const scale = (ds: number[]) => ds.map((x, i) => tick(x, i === 0 || i === ds.length - 1 ? 6 : 3.5)).join("");
  o.push(path(scale([606, 612, 618]) + scale([942, 946, 950, 954]), "s1"));
  o.push(lbl(612, topY(612) + 23, "SPLR", 5.5), lbl(948, topY(948) + 23, "FLAP", 5.5));
  const shaft = (x: number, yTop: number) => rect(x - 4.5 * S, yTop, 9 * S, 1090 - yTop, "f s", 2);

  // spoiler lever: square T-handle
  {
    const x = xs.splr, hy = topY(x) + 8;
    o.push(shaft(x, hy + 10 * S), path(rrect(x - 19 * S, hy, 38 * S, 15 * S, 3.5 * S), "f s"), path(hseg(x - 13 * S, x + 13 * S, hy + 7.5 * S), "s1"));
  }
  // flap lever: airfoil-shaped knob
  {
    const x = xs.flap, ky = topY(x) + 8;
    const F = (dx: number, dy: number) => `${q(x + dx * S)} ${q(ky + dy * S)}`;
    o.push(shaft(x, ky + 12 * S));
    o.push(
      path(`M${F(-24, 11)}C${F(-24, 4)} ${F(-15, 0)} ${F(-4, 0)}C${F(10, 0)} ${F(22, 4)} ${F(27, 9)}C${F(14, 13)} ${F(-4, 15)} ${F(-16, 15)}C${F(-21, 15)} ${F(-24, 14)} ${F(-24, 11)}Z`, "f s"),
      path(`M${F(-14, 6)}C${F(-4, 4)} ${F(8, 4)} ${F(18, 7)}`, "s1"),
    );
  }
  // thrust levers: big grips, TOGA buttons outboard, piggy-back reverse levers in front
  for (const [x, n, sd] of [[xs.t1, "1", -1], [xs.t2, "2", 1]] as [number, string, number][]) {
    const gy = topY(x) - 6 + 21 * S;
    const T = (p: P2): P2 => [x + p[0] * S, gy + p[1] * S];
    const R = (dx: number, dy: number) => `${q(x + dx * S)} ${q(gy + dy * S)}`;
    o.push(shaft(x, gy + 28 * S));
    o.push(path(`M${R(-10, 17)}V${q(gy + 29 * S)}Q${R(-10, 34)} ${R(-5, 34)}H${q(x + 5 * S)}Q${R(10, 34)} ${R(10, 29)}V${q(gy + 17 * S)}`, "f s"), path(hseg(x - 7 * S, x + 7 * S, gy + 27 * S), "s1"));
    o.push(path(rrect(x + sd * 26.5 * S - (sd < 0 ? 7 * S : 0), gy - 14 * S, 7 * S, 15 * S, 2.5 * S), "f s"));
    o.push(
      path(
        mirrored([0, -21], [{ c: "L", p: [17, -21] }, { c: "C", a: [22.5, -21], b: [25.5, -18], p: [25.5, -12] }, { c: "L", p: [23, 12] }, { c: "C", a: [22.5, 17], b: [19.5, 19], p: [15, 19] }, { c: "L", p: [0, 19] }], T),
        "f s3",
      ),
    );
    o.push(path(hseg(x - 21 * S, x + 21 * S, gy - 13 * S) + hseg(x - 20.5 * S, x + 20.5 * S, gy - 9 * S), "s1"), tx(x, gy + 5 * S, n, 9 * S));
  }
  return o.join("");
}

/* ------------------------------------------------------------------ yokes */

/** CRJ control wheel: ram's-horn grips raked outboard, centre hub with placard, column behind. */
function yoke(cx: number, cy: number, s: number, placard: string) {
  const T = (p: P2): P2 => [cx + p[0] * s, cy + p[1] * s];
  const half: Seg[] = [
    { c: "L", p: [80, -12] },
    { c: "C", a: [94, -12], b: [101, -16], p: [104, -26] },
    { c: "L", p: [121, -94] },
    { c: "C", a: [124, -104], b: [132, -110], p: [142, -110] },
    { c: "C", a: [154, -110], b: [162, -103], p: [161, -91] },
    { c: "L", p: [151, -2] },
    { c: "C", a: [149, 18], b: [136, 30], p: [114, 30] },
    { c: "L", p: [0, 30] },
  ];
  const k = (v: number) => v * s;
  // the grip's inner / outer edge x at a given height (both raked outboard)
  const inner = (y: number) => 104 + ((121 - 104) * (y + 26)) / (-94 + 26);
  const outer = (y: number) => 151 + ((161 - 151) * (y + 2)) / (-91 + 2);
  const grip = (sd: number) => {
    const X = (v: number) => cx + sd * k(v);
    const ridges = [-66, -56, -46].map((y) => seg([X(inner(y) + 1.5), cy + k(y)], [X(outer(y) - 1.5), cy + k(y + 1.5)])).join("");
    return (
      path(ridges, "s1") +
      circle(X(149), cy + k(-97), k(5), "f s1") +
      path(rrect(Math.min(X(127), X(137)), cy + k(-96), k(10), k(16), k(2.5)) + vseg(X(132), cy + k(-93), cy + k(-84)), "s1") +
      // touch-control-steering button on the inboard face
      circle(X(inner(-34) + 9), cy + k(-34), k(3), "s1")
    );
  };
  // column + collar below the wheel (skipped when the wheel is so near that they fall below the frame)
  const column = cy + k(30) < 1080 ? path(`M${q(cx - k(21))} ${q(cy + k(30))}L${q(cx - k(30))} ${q(cy + k(260))}H${q(cx + k(30))}L${q(cx + k(21))} ${q(cy + k(30))}Z`, "f s") : "";
  const collar = cy + k(27) < 1080 ? rect(cx - k(30), cy + k(27), k(60), k(17), "f s1", k(4)) : "";
  return (
    column +
    collar +
    (cy + k(52) < 1080 ? path(hseg(cx - k(30), cx + k(30), cy + k(52)), "s1") : "") +
    g(
      { "data-part": "yoke", "data-cx": cx, "data-cy": cy },
      path(mirrored([0, -12], half, T), "f s3"),
      grip(1),
      grip(-1),
      rect(cx - k(60), cy - k(30), k(120), k(62), "f s", k(11)),
      rect(cx - k(40), cy - k(13), k(80), k(26), "s1", k(4)),
      tx(cx, cy, placard, 7.2 * s, "middle", "tm dim"),
      screw(cx - k(50), cy, k(2.6)),
      screw(cx + k(50), cy, k(2.6)),
    )
  );
}

/* ------------------------------------------------------------------ right sidewall */

function sidewall() {
  const o: string[] = [];
  const W = (yp: number, z: number) => P(1540, yp, z); // a point on the right sidewall
  // window-sill trim
  const s0 = W(590, 0.95);
  o.push(path(seg(s0, atX(s0, W(590, 0.6), 1920)), "s1"));
  // lining panels with fasteners, gasper, map light
  const pa: P2[] = [W(606, 0.94), W(606, 0.7), W(850, 0.7), W(850, 0.94)];
  o.push(path(rounded(pa, [9, 9, 9, 9]), "s1"));
  const pb2: P2[] = [W(606, 0.68), [1920, atX(W(606, 0.68), W(606, 0.6), 1920)[1]], [1920, atX(W(850, 0.68), W(850, 0.6), 1920)[1]], W(850, 0.68)];
  o.push(path(rounded(pb2, [9, 0, 0, 9]), "s1"));
  o.push(path([W(620, 0.92), W(620, 0.72), W(836, 0.72), W(836, 0.92)].map((p) => ring(p[0], p[1], 1.6)).join(""), "s1"));
  const gp = W(684, 0.82);
  o.push(ell(gp[0], gp[1], 9, 16, "f s"), ell(gp[0], gp[1], 5, 9.5, "s1"), circle(gp[0] + 1, gp[1], 1.6, "s1"));
  o.push(path(rounded([W(770, 0.86), W(770, 0.76), W(790, 0.76), W(790, 0.86)], [4, 4, 4, 4]), "f s1"), path(seg(W(780, 0.85), W(780, 0.77)), "s1"));
  // side console: top surface + its inner face (both opaque: the console stands in front of the knee panel)
  const cf = P(1440, 870, 0.92), co = P(1540, 870, 0.92);
  const ci = atY(cf, P(1440, 870, 0.6), 1080), coo = atY(co, P(1540, 870, 0.6), 1080);
  o.push(path(poly([cf, ci, [cf[0], 1080]]), "f"), path(poly([cf, co, coo, ci]), "f s"), path(vseg(cf[0], cf[1], 1080), "s"));
  // oxygen mask stowage box, aft on the console, clear of the PFD 2 bezel and the FO wheel
  const B = (xp: number, yp: number, z: number) => P(xp, yp, z);
  const topF: P2[] = [B(1452, 828, 0.8), B(1528, 828, 0.8), B(1528, 828, 0.72), B(1452, 828, 0.72)];
  const aft: P2[] = [B(1452, 828, 0.72), B(1528, 828, 0.72), B(1528, 870, 0.72), B(1452, 870, 0.72)];
  const inner: P2[] = [B(1452, 828, 0.8), B(1452, 828, 0.72), B(1452, 870, 0.72), B(1452, 870, 0.8)];
  o.push(path(poly(inner), "f s1"), path(poly(topF), "f s"), path(poly(aft), "f s"));
  const ac = lerp(aft[0], aft[2], 0.5);
  o.push(tx(ac[0] - 14, ac[1] - 6, "OXY", 7), rect(ac[0] + 6, ac[1] - 11, 22, 10, "s1", 2), tx(ac[0] + 17, ac[1] - 6, "TEST", 5, "middle", "tm dim"));
  o.push(path(seg(lerp(aft[3], aft[2], 0.08), lerp(aft[3], aft[2], 0.92)), "s1"));
  const bl = lerp(aft[0], aft[2], 0.72);
  o.push(path(ring(bl[0], bl[1] - 2, 4.5) + seg([bl[0] - 3, bl[1] + 1], [bl[0] + 3, bl[1] - 5]) + seg([bl[0] - 3, bl[1] - 5], [bl[0] + 3, bl[1] + 1]), "s1"));
  return o.join("");
}

/* ------------------------------------------------------------------ assembly */

export function crj(): CockpitArt {
  const front = svg(
    windows(),
    overhead(),
    compass((WLb.tr[0] + WR[3][0]) / 2, OH_BOT),
    glareshield(),
    mainPanel(),
    lowerPanels(),
    // the sidewall + console sit nearer than the main panel, so they draw over its right edge
    sidewall(),
    pedestal(),
    // the captain's wheel across the cockpit, then the FO's own wheel: the nearest, largest object
    yoke(X_PFD1 + DW / 2, 1014, 0.85, "CL-600-2B19"),
    yoke(FO_YOKE.cx, FO_YOKE.cy, FO_YOKE.s, "N850LZ"),
  )
    // namespace clip ids so they never collide with the other cockpits living in the same document
    .replace(/ id="/g, ' id="crj-')
    .replace(/url\(#/g, "url(#crj-");
  return { id: "crj", front };
}
