/**
 * SVG drawing kit for the /fly cockpits. Every cockpit is plain SVG markup built from these
 * primitives so all five aircraft share one look: white hairline strokes on near-black panels,
 * like the rest of londonzade.com.
 *
 * Canvas: viewBox "0 0 1920 1080". The windshield stays transparent (the 3D world shows
 * through); everything else that should hide the world gets class "f" (opaque fill).
 *
 * Classes (styled in src/app/fly/fly.css, scoped under .ck):
 *   f     opaque panel fill            s   main stroke (2px, white)
 *   s1    fine detail stroke (dim)     s3  bold stroke (3px)
 *   face  instrument face fill         t   text (Geist)      tm  mono text (Geist Mono)
 *   dim   50% opacity                  scr display screen fill (very dark, slightly lifted)
 * Combine freely: class="f s" = filled panel with an outline.
 *
 * Animation hooks the engine looks for (all optional):
 *   data-needle="asi|alt|vsi|rpm|hdg|man|…" + data-cx/data-cy  → rotated about (cx,cy) across its data-from…data-to sweep
 *   data-part="attitude" + data-cx/data-cy + data-ppd          → horizon group: rotated by bank, shifted by
 *                                                                pitch · ppd · 10 px (so data-ppd = px per degree ÷ 10)
 *   data-part="yoke" + data-cx/data-cy                         → rotated by bank input
 *   data-part="prop" + data-cx/data-cy                         → spun (prop blades/disc)
 *   data-part="door"                                           → slid up (translateY) as it opens
 *   data-light="caution|warning"                               → flashes amber/red when the engine says so
 *   data-part="cas"                                            → crew-alert messages, revealed with the lights
 */

export type Attrs = Record<string, string | number | undefined | false>;

const n = (v: number) => +v.toFixed(2);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function attrs(a: Attrs) {
  return Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== false)
    .map(([k, v]) => ` ${k}="${typeof v === "number" ? n(v) : esc(String(v))}"`)
    .join("");
}

/** Generic element. Children are already-built markup strings. */
export function el(tag: string, a: Attrs = {}, ...children: string[]) {
  return children.length ? `<${tag}${attrs(a)}>${children.join("")}</${tag}>` : `<${tag}${attrs(a)}/>`;
}

export const g = (a: Attrs, ...children: string[]) => el("g", a, ...children);
export const path = (d: string, cls = "s", a: Attrs = {}) => el("path", { d, class: cls, ...a });
export const line = (x1: number, y1: number, x2: number, y2: number, cls = "s", a: Attrs = {}) => el("line", { x1, y1, x2, y2, class: cls, ...a });
export const rect = (x: number, y: number, w: number, h: number, cls = "s", rx = 0, a: Attrs = {}) => el("rect", { x, y, width: w, height: h, rx: rx || undefined, class: cls, ...a });
export const circle = (cx: number, cy: number, r: number, cls = "s", a: Attrs = {}) => el("circle", { cx, cy, r, class: cls, ...a });

export function text(x: number, y: number, content: string, o: { size?: number; anchor?: "start" | "middle" | "end"; cls?: string; a?: Attrs } = {}) {
  return el("text", { x, y, "font-size": o.size ?? 14, "text-anchor": o.anchor ?? "middle", "dominant-baseline": "central", class: o.cls ?? "t", ...o.a }, esc(content));
}

/** Point on a circle; angle in degrees, 0 = straight up, clockwise positive (like a gauge). */
export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
}

/** Arc path from deg a0 to a1 (gauge convention: 0 = up, clockwise). */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M${n(x0)} ${n(y0)}A${n(r)} ${n(r)} 0 ${large} 1 ${n(x1)} ${n(y1)}`;
}

/** Smooth closed/open path through points (Catmull–Rom → cubic Bézier). Handy for organic frames. */
export function smoothPath(pts: [number, number][], closed = false, tension = 0.5) {
  if (pts.length < 2) return "";
  const P = closed ? [pts[pts.length - 1], ...pts, pts[0], pts[1]] : [pts[0], ...pts, pts[pts.length - 1]];
  let d = `M${n(P[1][0])} ${n(P[1][1])}`;
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const c1 = [p1[0] + ((p2[0] - p0[0]) * tension) / 3, p1[1] + ((p2[1] - p0[1]) * tension) / 3];
    const c2 = [p2[0] - ((p3[0] - p1[0]) * tension) / 3, p2[1] - ((p3[1] - p1[1]) * tension) / 3];
    d += `C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return closed ? d + "Z" : d;
}

export interface GaugeOpts {
  cx: number;
  cy: number;
  r: number;
  /** Sweep in gauge degrees (0 = up, clockwise). Default −135…135. */
  from?: number;
  to?: number;
  /** Total minor ticks across the sweep, and every Nth is major. */
  ticks?: number;
  major?: number;
  /** Labels spread evenly across major ticks (or pass explicit [deg, label] pairs). */
  labels?: string[] | [number, string][];
  /** Name for data-needle; omit for no needle. */
  needle?: string;
  /** Small caption inside the face (e.g. "AIRSPEED", "RPM"). */
  caption?: string;
  /** Colored-free "arcs" drawn as thicker strokes just inside the rim: [fromDeg, toDeg]. */
  arcs?: [number, number][];
  /** Needle initial angle in gauge degrees. */
  value?: number;
}

/** Round steam gauge: bezel, face, ticks, labels, optional needle. */
export function gauge(o: GaugeOpts) {
  const { cx, cy, r } = o;
  const from = o.from ?? -135, to = o.to ?? 135, ticks = o.ticks ?? 40, major = o.major ?? 5;
  const parts: string[] = [];
  parts.push(circle(cx, cy, r + 7, "f s"));
  parts.push(circle(cx, cy, r, "face s1"));
  for (const [a0, a1] of o.arcs ?? []) parts.push(path(arc(cx, cy, r - 7, a0, a1), "s3"));
  for (let i = 0; i <= ticks; i++) {
    const deg = from + ((to - from) * i) / ticks;
    const isMajor = i % major === 0;
    const [x0, y0] = polar(cx, cy, r - (isMajor ? 14 : 8), deg);
    const [x1, y1] = polar(cx, cy, r - 2, deg);
    parts.push(line(x0, y0, x1, y1, isMajor ? "s" : "s1"));
  }
  if (o.labels?.length) {
    const pairs: [number, string][] = typeof o.labels[0] === "string"
      ? (o.labels as string[]).map((l, i, arr) => [from + ((to - from) * i) / Math.max(1, arr.length - 1), l])
      : (o.labels as [number, string][]);
    for (const [deg, l] of pairs) {
      const [x, y] = polar(cx, cy, r - 28, deg);
      parts.push(text(x, y, l, { size: Math.max(10, r * 0.16), cls: "tm" }));
    }
  }
  if (o.caption) parts.push(text(cx, cy + r * 0.42, o.caption, { size: Math.max(8, r * 0.11), cls: "tm dim" }));
  if (o.needle) {
    parts.push(
      g(
        { "data-needle": o.needle, "data-cx": cx, "data-cy": cy, "data-from": from, "data-to": to, transform: `rotate(${n(o.value ?? from)} ${n(cx)} ${n(cy)})` },
        path(`M${n(cx - 3)} ${n(cy + 12)}L${n(cx)} ${n(cy - r + 16)}L${n(cx + 3)} ${n(cy + 12)}Z`, "f s"),
      ),
    );
  }
  parts.push(circle(cx, cy, Math.max(4, r * 0.07), "f s"));
  return g({}, ...parts);
}

/** Attitude indicator: fixed aircraft symbol over a horizon group the engine rotates. */
export function attitude(cx: number, cy: number, r: number) {
  const id = `ai${Math.round(cx)}${Math.round(cy)}`;
  const horizon = g(
    { "data-part": "attitude", "data-cx": cx, "data-cy": cy, "data-ppd": r * 0.0022 },
    rect(cx - r * 2, cy, r * 4, r * 2, "scr"),
    line(cx - r * 2, cy, cx + r * 2, cy, "s"),
    ...[-20, -10, 10, 20].map((p) => {
      const y = cy - (p / 10) * r * 0.22;
      const w = Math.abs(p) === 20 ? r * 0.36 : r * 0.22;
      return line(cx - w, y, cx + w, y, "s1");
    }),
  );
  return g(
    {},
    circle(cx, cy, r + 7, "f s"),
    el("clipPath", { id }, circle(cx, cy, r, "")),
    g({ "clip-path": `url(#${id})` }, circle(cx, cy, r, "face"), horizon),
    ...[-60, -30, -20, -10, 0, 10, 20, 30, 60].map((d) => {
      const [x0, y0] = polar(cx, cy, r - (d % 30 === 0 ? 14 : 8), d);
      const [x1, y1] = polar(cx, cy, r - 2, d);
      return line(x0, y0, x1, y1, "s1");
    }),
    path(`M${n(cx - r * 0.55)} ${n(cy)}H${n(cx - r * 0.18)}L${n(cx)} ${n(cy + r * 0.12)}L${n(cx + r * 0.18)} ${n(cy)}H${n(cx + r * 0.55)}`, "s3"),
    circle(cx, cy, 3, "f s"),
  );
}

/** Glass display (CRT/LCD) with a bezel. `content` is markup drawn inside, already in absolute coords. */
export function display(x: number, y: number, w: number, h: number, content = "", a: Attrs = {}) {
  const id = `d${Math.round(x)}${Math.round(y)}`;
  return g(
    a,
    rect(x - 10, y - 10, w + 20, h + 20, "f s", 8),
    el("clipPath", { id }, rect(x, y, w, h, "", 3)),
    rect(x, y, w, h, "scr s1", 3),
    g({ "clip-path": `url(#${id})` }, content),
    ...[0.2, 0.4, 0.6, 0.8].map((t) => rect(x + w * t - 9, y + h + 3, 18, 5, "s1", 1)),
  );
}

/** Primary flight display content: attitude, speed & altitude tapes, heading arc. */
export function pfd(x: number, y: number, w: number, h: number) {
  const cx = x + w / 2, cy = y + h * 0.46;
  const r = Math.min(w, h) * 0.32;
  const tapeW = w * 0.16;
  const id = `p${Math.round(x)}${Math.round(y)}`;
  const parts: string[] = [];
  parts.push(el("clipPath", { id }, rect(x + tapeW + 6, y + 8, w - 2 * tapeW - 12, h * 0.74, "")));
  parts.push(
    g(
      { "clip-path": `url(#${id})` },
      g(
        { "data-part": "attitude", "data-cx": cx, "data-cy": cy, "data-ppd": r / 260 },
        line(x - w, cy, x + w * 2, cy, "s"),
        ...[-20, -10, -5, 5, 10, 20].map((p) => {
          const yy = cy - p * (r / 26);
          const ww = Math.abs(p) % 10 === 0 ? r * 0.38 : r * 0.18;
          return line(cx - ww, yy, cx + ww, yy, "s1");
        }),
        ...[-10, 10].map((p) => text(cx + r * 0.52, cy - p * (r / 26), String(Math.abs(p)), { size: 11, cls: "tm dim" })),
      ),
    ),
  );
  parts.push(path(`M${n(cx - r * 0.7)} ${n(cy)}H${n(cx - r * 0.25)}l12 14M${n(cx + r * 0.7)} ${n(cy)}H${n(cx + r * 0.25)}l-12 14`, "s3"));
  parts.push(rect(cx - 4, cy - 4, 8, 8, "s"));
  // speed tape (left) and altitude tape (right)
  for (const side of [0, 1]) {
    const tx = side ? x + w - tapeW - 4 : x + 4;
    parts.push(rect(tx, y + 12, tapeW, h * 0.7, "s1"));
    for (let i = 0; i < 9; i++) {
      const yy = y + 24 + (i * h * 0.66) / 8;
      parts.push(line(side ? tx : tx + tapeW - 10, yy, side ? tx + 10 : tx + tapeW, yy, "s1"));
    }
    parts.push(rect(tx - 2, cy - 15, tapeW + 4, 30, "f s"));
    parts.push(text(tx + tapeW / 2, cy, side ? "13500" : "160", { size: 15, cls: "tm", a: { "data-readout": side ? "alt" : "ias" } }));
  }
  // heading arc
  const hy = y + h * 0.93;
  parts.push(path(arc(cx, hy + r * 0.9, r * 0.9, -40, 40), "s1"));
  for (let d = -40; d <= 40; d += 10) {
    const [x0, y0] = polar(cx, hy + r * 0.9, r * 0.9, d);
    const [x1, y1] = polar(cx, hy + r * 0.9, r * 0.9 - 8, d);
    parts.push(line(x0, y0, x1, y1, "s1"));
  }
  parts.push(text(cx, hy - 22, "080", { size: 13, cls: "tm", a: { "data-readout": "hdg" } }));
  return parts.join("");
}

/** Navigation display content: compass rose arc, aircraft symbol, a route line. */
export function nd(x: number, y: number, w: number, h: number) {
  const cx = x + w / 2, cy = y + h * 0.78, r = Math.min(w, h) * 0.62;
  const parts: string[] = [path(arc(cx, cy, r, -60, 60), "s1"), path(arc(cx, cy, r * 0.5, -60, 60), "s1 dim")];
  for (let d = -60; d <= 60; d += 10) {
    const [x0, y0] = polar(cx, cy, r, d);
    const [x1, y1] = polar(cx, cy, r - (d % 30 === 0 ? 14 : 7), d);
    parts.push(line(x0, y0, x1, y1, "s1"));
  }
  parts.push(path(`M${n(cx)} ${n(cy - 14)}l-10 22h20z`, "s"));
  parts.push(path(`M${n(cx)} ${n(cy - 14)}L${n(cx + r * 0.25)} ${n(cy - r * 0.55)}L${n(cx + r * 0.1)} ${n(cy - r * 0.95)}`, "s1"));
  parts.push(circle(cx + r * 0.25, cy - r * 0.55, 4, "s1"), circle(cx + r * 0.1, cy - r * 0.95, 4, "s1"));
  parts.push(text(x + 14, y + 18, "GS 312", { size: 12, anchor: "start", cls: "tm dim" }));
  parts.push(text(x + w - 14, y + 18, "TAS 318", { size: 12, anchor: "end", cls: "tm dim" }));
  return parts.join("");
}

/** Engine/crew-alerting display content: two engine arcs per engine plus message lines. */
export function eicas(x: number, y: number, w: number, h: number, engines = 2) {
  const parts: string[] = [];
  for (let e = 0; e < engines; e++) {
    const cx = x + (w * (e + 0.5)) / engines;
    for (let k = 0; k < 2; k++) {
      const cy = y + h * (0.2 + k * 0.28), r = Math.min(w / engines, h) * 0.17;
      parts.push(path(arc(cx, cy, r, -120, 90), "s1"));
      parts.push(line(cx, cy, ...polar(cx, cy, r - 3, 40 - k * 30), "s"));
      parts.push(text(cx + r * 0.5, cy + r * 0.55, k ? "ITT" : "N1", { size: 10, cls: "tm dim" }));
    }
  }
  parts.push(g({ "data-part": "cas" }, ...["MASTER CAUTION", "HYD 2 LO PRESS", "BLEED 1 FAIL"].map((m, i) => text(x + 14, y + h * 0.78 + i * 16, m, { size: 11, anchor: "start", cls: "tm cas" }))));
  return parts.join("");
}

/** Annunciator / push-light. With `light`, the engine can flash it. */
export function annunciator(x: number, y: number, w: number, h: number, label: string, light?: "caution" | "warning") {
  return g(
    light ? { "data-light": light } : {},
    rect(x, y, w, h, "f s lamp", 4),
    ...label.split("\n").map((l, i, arr) => text(x + w / 2, y + h / 2 + (i - (arr.length - 1) / 2) * 13, l, { size: 11, cls: "tm lamp-t" })),
  );
}

/** Knob with a pointer line. */
export function knob(cx: number, cy: number, r: number, deg = -30) {
  return g({}, circle(cx, cy, r, "f s"), circle(cx, cy, r * 0.62, "s1"), line(cx, cy, ...polar(cx, cy, r * 0.9, deg), "s"));
}

/** Row of toggle switches with small bases. */
export function switches(x: number, y: number, count: number, gap = 34, h = 24) {
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const cx = x + i * gap;
    parts.push(rect(cx - 10, y, 20, h, "s1", 3), line(cx, y + h * 0.5, cx + (i % 3 === 1 ? -5 : 5), y + 3, "s"));
  }
  return g({}, ...parts);
}

/** Radio/avionics stack unit: bezel, a readout window, two knobs. */
export function radio(x: number, y: number, w: number, h: number, readout: string) {
  return g(
    {},
    rect(x, y, w, h, "f s", 4),
    rect(x + w * 0.16, y + h * 0.2, w * 0.56, h * 0.6, "scr s1", 2),
    text(x + w * 0.44, y + h / 2, readout, { size: Math.min(16, h * 0.42), cls: "tm" }),
    knob(x + w * 0.86, y + h / 2, Math.min(h * 0.3, 14)),
    circle(x + w * 0.07, y + h / 2, 4, "s1"),
  );
}

/**
 * Propeller seen through the windshield: a faint disc plus blades the engine spins.
 * `rx`/`ry` let the disc foreshorten when seen at an angle.
 */
export function prop(cx: number, cy: number, rx: number, ry: number, blades = 2) {
  const b: string[] = [];
  for (let i = 0; i < blades; i++) {
    const deg = (360 / blades) * i;
    const [x, y] = polar(cx, cy, 1, deg);
    const dx = (x - cx) * rx, dy = (y - cy) * ry;
    b.push(path(`M${n(cx)} ${n(cy)}L${n(cx + dx)} ${n(cy + dy)}`, "s3 dim"));
  }
  return g(
    {},
    el("ellipse", { cx, cy, rx, ry, class: "s1 dim prop-disc" }),
    g({ "data-part": "prop", "data-cx": cx, "data-cy": cy }, ...b),
    circle(cx, cy, Math.max(10, rx * 0.07), "f s"),
  );
}

/** Cessna-style yoke (two horns on a column) or a jet ram's-horn yoke. */
export function yoke(cx: number, cy: number, w: number, kind: "cessna" | "jet" = "cessna") {
  const h = w * 0.42;
  const horns =
    kind === "cessna"
      ? path(`M${n(cx - w / 2)} ${n(cy - h * 0.55)}C${n(cx - w / 2)} ${n(cy + h * 0.25)} ${n(cx - w * 0.3)} ${n(cy + h * 0.35)} ${n(cx - w * 0.12)} ${n(cy + h * 0.18)}H${n(cx + w * 0.12)}C${n(cx + w * 0.3)} ${n(cy + h * 0.35)} ${n(cx + w / 2)} ${n(cy + h * 0.25)} ${n(cx + w / 2)} ${n(cy - h * 0.55)}`, "f s3")
      : path(`M${n(cx - w / 2)} ${n(cy - h * 0.7)}V${n(cy + h * 0.1)}Q${n(cx - w / 2)} ${n(cy + h * 0.3)} ${n(cx - w * 0.3)} ${n(cy + h * 0.3)}H${n(cx + w * 0.3)}Q${n(cx + w / 2)} ${n(cy + h * 0.3)} ${n(cx + w / 2)} ${n(cy + h * 0.1)}V${n(cy - h * 0.7)}`, "f s3");
  return g(
    { "data-part": "yoke", "data-cx": cx, "data-cy": cy },
    rect(cx - w * 0.06, cy + h * 0.15, w * 0.12, h * 1.6, "f s", 6),
    horns,
    rect(cx - w * 0.13, cy - h * 0.05, w * 0.26, h * 0.32, "f s", 8),
    circle(cx, cy + h * 0.1, w * 0.035, "s1"),
  );
}

/** Wrap finished art into a root <svg>. */
export function svg(...children: string[]) {
  return `<svg class="ck" viewBox="0 0 1920 1080" xmlns="http://www.w3.org/2000/svg">${children.join("")}</svg>`;
}
