import type { LineGeo, PointGeo, Vec3 } from "./types";

/** Deterministic PRNG (mulberry32) so every build of the world is identical. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Accumulates line segments (with optional per-vertex brightness) into a LineGeo. */
export class Lines {
  private p: number[] = [];
  private a: number[] = [];

  /** One segment a→b. `alpha` (0–1) dims the whole segment; pass [a0, a1] to fade along it. */
  seg(a: Vec3, b: Vec3, alpha: number | [number, number] = 1) {
    const [a0, a1] = typeof alpha === "number" ? [alpha, alpha] : alpha;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    this.a.push(a0, a1);
    return this;
  }

  /** Connected polyline through pts (closed joins last→first). */
  poly(pts: Vec3[], closed = false, alpha: number = 1) {
    for (let i = 0; i < pts.length - 1; i++) this.seg(pts[i], pts[i + 1], alpha);
    if (closed && pts.length > 2) this.seg(pts[pts.length - 1], pts[0], alpha);
    return this;
  }

  /** Dashed straight line: `dash` meters on, `gap` meters off. */
  dashed(a: Vec3, b: Vec3, dash: number, gap: number, alpha: number = 1) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (d === 0) return this;
    const u: Vec3 = [(b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d];
    for (let t = 0; t < d; t += dash + gap) {
      const e = Math.min(d, t + dash);
      this.seg([a[0] + u[0] * t, a[1] + u[1] * t, a[2] + u[2] * t], [a[0] + u[0] * e, a[1] + u[1] * e, a[2] + u[2] * e], alpha);
    }
    return this;
  }

  /** Axis-aligned rectangle on the ground (y = const) from (x0,z0) to (x1,z1). */
  groundRect(x0: number, z0: number, x1: number, z1: number, y = 0, alpha: number = 1) {
    return this.poly([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], true, alpha);
  }

  /** All 12 edges of an axis-aligned box. */
  box(min: Vec3, max: Vec3, alpha: number = 1) {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], true, alpha);
    this.poly([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], true, alpha);
    this.seg([x0, y0, z0], [x0, y1, z0], alpha).seg([x1, y0, z0], [x1, y1, z0], alpha);
    this.seg([x1, y0, z1], [x1, y1, z1], alpha).seg([x0, y0, z1], [x0, y1, z1], alpha);
    return this;
  }

  /** Circle in the plane spanned by unit vectors u and v around center c. */
  circle(c: Vec3, r: number, u: Vec3 = [1, 0, 0], v: Vec3 = [0, 0, 1], segments = 32, alpha: number = 1) {
    const pts: Vec3[] = [];
    for (let i = 0; i < segments; i++) {
      const t = (i / segments) * Math.PI * 2;
      const cs = Math.cos(t) * r, sn = Math.sin(t) * r;
      pts.push([c[0] + u[0] * cs + v[0] * sn, c[1] + u[1] * cs + v[1] * sn, c[2] + u[2] * cs + v[2] * sn]);
    }
    return this.poly(pts, true, alpha);
  }

  /** Append another LineGeo, optionally transformed by `fn`. */
  add(geo: LineGeo, fn?: (p: Vec3) => Vec3) {
    const { positions: P, alpha: A } = geo;
    for (let i = 0; i < P.length; i += 3) {
      const v: Vec3 = fn ? fn([P[i], P[i + 1], P[i + 2]]) : [P[i], P[i + 1], P[i + 2]];
      this.p.push(v[0], v[1], v[2]);
      this.a.push(A ? A[i / 3] : 1);
    }
    return this;
  }

  get count() {
    return this.p.length / 6;
  }

  build(): LineGeo {
    return { positions: new Float32Array(this.p), alpha: new Float32Array(this.a) };
  }
}

/** Accumulates points (sized, with brightness) into a PointGeo. */
export class Points {
  private p: number[] = [];
  private s: number[] = [];
  private a: number[] = [];

  add(at: Vec3, size = 1, alpha = 1) {
    this.p.push(at[0], at[1], at[2]);
    this.s.push(size);
    this.a.push(alpha);
    return this;
  }

  get count() {
    return this.s.length;
  }

  build(): PointGeo {
    return { positions: new Float32Array(this.p), size: new Float32Array(this.s), alpha: new Float32Array(this.a) };
  }
}

/** Triangle soup for solid black occluders. */
export class Solids {
  private t: number[] = [];

  tri(a: Vec3, b: Vec3, c: Vec3) {
    this.t.push(...a, ...b, ...c);
    return this;
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
    return this.tri(a, b, c).tri(a, c, d);
  }

  /** Closed axis-aligned box (all 6 faces). */
  box(min: Vec3, max: Vec3) {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    return this;
  }

  build() {
    return new Float32Array(this.t);
  }
}
