/**
 * The script for /fly. Everything is a pure function of scroll progress p ∈ [0, 1], so the ride is
 * fully scrubbable (forwards and backwards) and every frame is reproducible.
 *
 * World layout (meters, y up, north = −z): zones sit far apart and the camera cuts between them
 * under cover of a cloud whiteout, a flash, or a fade to black.
 *   A  KJAX airport at the origin (taxiway B north along −z, runway 08 eastbound along +x at z = −980)
 *   C  Amelia Island coast at x = 100 km (frame: x east, z south)
 *   E  high cruise over a cloud deck at x = 300 km
 *   F  sunrise over a cloud deck at x = 500 km
 */
import type { Vec3 } from "./types";

export type Ease = "linear" | "in" | "out" | "inOut" | "outCubic";
export type CockpitId = "c172" | "c182" | "c421" | "be40" | "crj";
export type Zone = "A" | "C" | "E" | "F";

export const EASE: Record<Ease, (t: number) => number> = {
  linear: (t) => t,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
};

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));

/** Scalar keyframe track: [p, value, easing into this key]. Holds the first/last value outside. */
export type Track = [number, number, Ease?][];

export function sample(track: Track, p: number) {
  if (p <= track[0][0]) return track[0][1];
  for (let i = 1; i < track.length; i++) {
    const [p1, v1, e] = track[i];
    if (p <= p1) {
      const [p0, v0] = track[i - 1];
      return lerp(v0, v1, EASE[e ?? "inOut"](p1 === p0 ? 1 : (p - p0) / (p1 - p0)));
    }
  }
  return track[track.length - 1][1];
}

/* ------------------------------------------------------------------ camera path */

export interface CamKey {
  p: number;
  pos: Vec3;
  /** Aircraft heading as camera yaw in degrees: 0 = north (−z), +90 = west (turn left), −90 = east. */
  yaw: number;
  pitch?: number;
  roll?: number;
  /** Easing into this key (default inOut). */
  ease?: Ease;
  /** Teleport: hold the previous key until p, then jump here. */
  cut?: boolean;
}

const EYE = 2.1; // C172 eye height on the ground
const ZC = 100_000; // zone offsets (x)
const ZE = 300_000;
const ZF = 500_000;

/** Quarter-turn from taxiway B onto runway 08: centre (80, −900), r 80, from (0,−900) to (80,−980). */
function leadOn(p0: number, p1: number, steps = 8): CamKey[] {
  const keys: CamKey[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const a = Math.PI + (Math.PI / 2) * t; // 180° → 270°
    keys.push({ p: lerp(p0, p1, t), pos: [80 + 80 * Math.cos(a), EYE, -900 + 80 * Math.sin(a)], yaw: -90 * t, pitch: -3, ease: i === steps ? "out" : "linear" });
  }
  return keys;
}

export const CAMERA: CamKey[] = [
  // Zone A — KJAX
  { p: 0.0, pos: [0, EYE, 60], yaw: 0, pitch: -3 },
  { p: 0.03, pos: [0, EYE, 60], yaw: 0, pitch: -3 },
  { p: 0.14, pos: [0, EYE, -450], yaw: 0, pitch: -3 }, // stop abeam the 125th FW ramp
  { p: 0.285, pos: [0, EYE, -450], yaw: 0, pitch: -3 },
  { p: 0.33, pos: [0, EYE, -900], yaw: 0, pitch: -3, ease: "in" },
  ...leadOn(0.33, 0.355),
  { p: 0.375, pos: [80, EYE, -980], yaw: -90, pitch: -3 }, // lined up on runway 08
  // Takeoff roll accelerates ("in" ends at 2× its average speed ≈ 28,800 m per unit p);
  // rotate, climb and cloud entry keep that same speed so the motion never jerks.
  { p: 0.418, pos: [700, EYE, -980], yaw: -90, pitch: -2.5, ease: "in" },
  { p: 0.43, pos: [1046, EYE + 5, -980], yaw: -90, pitch: 9, ease: "linear" }, // rotate
  { p: 0.48, pos: [2488, 330, -980], yaw: -90, pitch: 8, ease: "linear" }, // climb out
  { p: 0.505, pos: [3210, 420, -980], yaw: -90, pitch: 4, ease: "linear" }, // inside the cloud
  // Zone C — Amelia Island at 13,500 ft (cut under the whiteout)
  { p: 0.5051, pos: [ZC - 2600, 4100, 9000], yaw: 0, pitch: 0, cut: true },
  { p: 0.585, pos: [ZC - 2600, 4100, 3200], yaw: 0, pitch: 0, roll: 0, ease: "linear" },
  { p: 0.66, pos: [ZC - 2600, 4100, -1200], yaw: 0, pitch: 0, roll: 0, ease: "linear" },
  { p: 0.705, pos: [ZC - 3000, 4300, -4200], yaw: 10, pitch: 1, ease: "linear" },
  { p: 0.771, pos: [ZC - 6500, 4800, -9000], yaw: 38, pitch: 1, ease: "linear" }, // ZADE cruise, turning inland
  // Zone E — Beechjet skimming the cloud tops at night (cut under the flash); the deck top is y = 2600,
  // so it fills the windshield and the turbulence happens in the tops
  { p: 0.7711, pos: [ZE - 9000, 3450, 0], yaw: -90, pitch: 0, cut: true },
  { p: 0.9, pos: [ZE + 9000, 3450, 0], yaw: -90, pitch: 0, ease: "linear" },
  // Zone F — Challenger 850 at sunrise above the deck (top y = 2400) (cut in the dark)
  { p: 0.9001, pos: [ZF - 7000, 3500, 0], yaw: -90, pitch: 0, cut: true },
  { p: 1.0, pos: [ZF + 7000, 3500, 0], yaw: -90, pitch: 0, ease: "linear" },
];

/** Bank (deg, + = right wing down). */
export const ROLL: Track = [
  [0.0, 0],
  [0.56, 0],
  [0.585, 22],
  [0.655, 22],
  [0.675, 0],
  [0.705, 0],
  [0.735, -9],
  [0.765, 0],
];

/** Head turn (deg, + = look left), head pitch (deg, + = up). */
export const LOOK: Track = [
  [0.0, 0],
  [0.14, 0],
  [0.175, 84],
  [0.255, 84],
  [0.285, 0],
  [0.56, 0],
  [0.585, -84],
  [0.655, -84],
  [0.675, 0],
];
export const LOOK_PITCH: Track = [
  [0.0, 0],
  [0.14, 0],
  [0.175, 3],
  [0.255, 3],
  [0.285, 0],
  [0.505, 0],
  [0.53, -9], // over the island the pilot looks down at the coast…
  [0.56, -9],
  [0.585, -34], // …then right, out of the jump door
  [0.655, -34],
  [0.675, -9],
  [0.765, -9],
  [0.771, 0],
];

export const FOV: Track = [
  [0, 56],
  [0.375, 56],
  [0.43, 60, "in"],
  [0.505, 58],
];

/* ------------------------------------------------------------------ world zones & fog */

export const ZONES: [number, Zone][] = [
  [0, "A"],
  [0.5051, "C"],
  [0.7711, "E"],
  [0.9001, "F"],
];
export const zoneAt = (p: number): Zone => ZONES.reduce<Zone>((z, [p0, id]) => (p >= p0 ? id : z), "A");
export const ZONE_OFFSET: Record<Zone, Vec3> = { A: [0, 0, 0], C: [ZC, 0, 0], E: [ZE, 0, 0], F: [ZF, 0, 0] };
export const FOG: Record<Zone, [number, number]> = { A: [120, 5200], C: [4000, 42000], E: [3000, 36000], F: [3000, 40000] };

/* ------------------------------------------------------------------ aircraft & transformations */

export interface Transformation {
  from: CockpitId | null;
  to: CockpitId;
  p0: number;
  p1: number;
  label: string;
  sub: string;
}

export const TRANSFORMS: Transformation[] = [
  { from: "c172", to: "c182", p0: 0.503, p1: 0.531, label: "Cessna 182", sub: "Skylane · Skydive Amelia" },
  { from: "c182", to: "c421", p0: 0.678, p1: 0.705, label: "Cessna 421", sub: "Golden Eagle · ZADE Aviation" },
  { from: "c421", to: "be40", p0: 0.768, p1: 0.795, label: "Beechjet 400A", sub: "Wheels Up" },
  { from: null, to: "crj", p0: 0.905, p1: 0.928, label: "Challenger 850", sub: "CRJ200 · Slate Aviation" },
];

export function cockpitAt(p: number): { id: CockpitId; t: Transformation | null; k: number } {
  let id: CockpitId = "c172";
  for (const t of TRANSFORMS) {
    if (p >= t.p1) id = t.to;
    else if (p >= t.p0) return { id: t.to, t, k: EASE.inOut(seg(p, t.p0, t.p1)) };
  }
  return { id, t: null, k: 1 };
}

export const AIRCRAFT: Record<CockpitId, { name: string; short?: string; tail: string; piston: boolean }> = {
  c172: { name: "Cessna 172 Skyhawk", tail: "N172LZ", piston: true },
  c182: { name: "Cessna 182 Skylane", tail: "N182LZ", piston: true },
  c421: { name: "Cessna 421 Golden Eagle", short: "Cessna 421", tail: "N421LZ", piston: true },
  be40: { name: "Beechjet 400A", tail: "N400LZ", piston: false },
  crj: { name: "Challenger 850", tail: "N850LZ", piston: false },
};

/* ------------------------------------------------------------------ effects */

/** White cloud mist behind the cockpit (we fly through the cloud). */
export const MIST: Track = [
  [0.482, 0],
  [0.498, 1, "in"],
  [0.516, 1],
  [0.548, 0, "out"],
];
/** Quick white flash that hides the zone cut inside a transformation. */
export const FLASH: Track = [
  [0.764, 0],
  [0.7711, 0.9, "in"],
  [0.781, 0, "out"],
];
/** Fade to black (Wheels Up → Slate, and the outro). */
export const BLACK: Track = [
  [0.878, 0],
  [0.897, 1, "in"],
  [0.905, 1],
  [0.924, 0, "out"],
  [0.988, 0],
  [0.997, 1, "in"],
];
/** Turbulence. */
export const SHAKE: Track = [
  [0.808, 0],
  [0.826, 1, "in"],
  [0.86, 0.85],
  [0.895, 0.15],
  [0.9, 0],
];
/** Master caution / warning lamps flashing. */
export const LIGHTS: [number, number] = [0.83, 0.9];
/** Skydive door (0 closed → 1 rolled up). */
export const DOOR: Track = [
  [0.585, 0],
  [0.603, 1],
  [0.656, 1],
  [0.672, 0],
];
/** Each jumper lets go of the strut at these points… */
export const JUMPERS = [0.606, 0.614, 0.622];
/** …and falls in seconds of story time per unit of p (so one jumper crosses the door view in ~0.01 p). */
export const JUMP_K = 150;
/** Pull back out of the cockpit to a chase view from behind (0 → 1)… */
export const EXTERIOR: Track = [
  [0.957, 0],
  [0.972, 1],
];
/** …then it rolls into a steep left bank and peels off out of frame. */
export const JET_EXIT: [number, number] = [0.972, 0.994];

/* ------------------------------------------------------------------ instruments & HUD */

/** Altitude in feet (MSL). */
export const ALT: Track = [
  [0, 30],
  [0.43, 30],
  [0.505, 3200, "out"],
  [0.5051, 13500, "linear"],
  [0.675, 13500],
  [0.771, 22000],
  [0.7711, 41000, "linear"],
  [0.9, 41000],
  [0.9001, 37000, "linear"],
];
/** Indicated airspeed in knots. */
export const IAS: Track = [
  [0, 0],
  [0.03, 0],
  [0.08, 12],
  [0.13, 6],
  [0.14, 0],
  [0.285, 0],
  [0.3, 14],
  [0.355, 8],
  [0.375, 0],
  [0.428, 60, "in"],
  [0.48, 76],
  [0.505, 80],
  [0.5051, 85, "linear"],
  [0.675, 85],
  [0.705, 190],
  [0.771, 200],
  [0.7711, 280, "linear"],
  [0.9, 275],
  [0.9001, 250, "linear"],
];
/** Engine power 0–1 (tach / manifold needles, prop speed). */
export const POWER: Track = [
  [0, 0.25],
  [0.375, 0.25],
  [0.385, 1],
  [0.48, 0.92],
  [0.505, 0.85],
  [0.6, 0.55],
  [0.7, 0.9],
];

/* ------------------------------------------------------------------ chapters, popups, labels */

export interface Chapter {
  id: string;
  label: string;
  p0: number;
  p1: number;
}

/** Progress rail at the top. */
export const CHAPTERS: Chapter[] = [
  { id: "usaf", label: "125th FW", p0: 0.03, p1: 0.375 },
  { id: "amelia", label: "Skydive Amelia", p0: 0.375, p1: 0.675 },
  { id: "zade", label: "ZADE Aviation", p0: 0.675, p1: 0.768 },
  { id: "wheelsup", label: "Wheels Up", p0: 0.768, p1: 0.9 },
  { id: "slate", label: "Slate", p0: 0.9, p1: 1 },
];

export interface Popup {
  id: string;
  p0: number;
  p1: number;
  /**
   * World point the card points at with a leader line: a named anchor exported by the art modules
   * (preferred), else `at` in zone-local coordinates.
   */
  anchor?: { zone: Zone; at: Vec3; name?: string };
  /** Screen placement when there's no anchor (or on phones). */
  place: "left" | "right" | "center" | "top";
}

export const POPUPS: Popup[] = [
  { id: "intro", p0: -1, p1: 0.022, place: "left" },
  { id: "kjax", p0: 0.034, p1: 0.13, place: "top" },
  { id: "fw125", p0: 0.18, p1: 0.252, place: "right", anchor: { zone: "A", at: [-250, 16, -365], name: "hangarSign" } },
  { id: "takeoff", p0: 0.357, p1: 0.41, place: "top" },
  { id: "amelia", p0: 0.6, p1: 0.654, place: "left" }, // jumpers fall aft, i.e. screen-right in the door view
  { id: "zade", p0: 0.712, p1: 0.765, place: "top" }, // both side windows (the twin's engines) stay clear
  { id: "wheelsup", p0: 0.797, p1: 0.828, place: "top" },
  { id: "furlough", p0: 0.85, p1: 0.889, place: "center" },
  { id: "slate", p0: 0.934, p1: 0.958, place: "left" },
  { id: "end", p0: 0.995, p1: 2, place: "center" },
];

/** Big transformation titles show from the start of the scan until a little after it. */
export const LABEL_HOLD = 0.014;
