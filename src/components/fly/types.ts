/**
 * Shared contracts between the /fly engine and its art modules.
 *
 * World units are meters. Right-handed, y up. Each geometry module documents its own
 * local frame; the engine positions/rotates modules into the flight world.
 */

export type Vec3 = [number, number, number];

export interface LineGeo {
  /** Segment endpoints: x1,y1,z1, x2,y2,z2, … (2 vertices per segment) */
  positions: Float32Array;
  /** Optional per-vertex brightness 0–1 (one value per vertex). Default 1. */
  alpha?: Float32Array;
}

export interface PointGeo {
  /** x,y,z per point */
  positions: Float32Array;
  /** Optional per-point diameter in meters (world space). */
  size?: Float32Array;
  /** Optional per-point brightness 0–1. */
  alpha?: Float32Array;
}

export interface TextItem {
  text: string;
  /** Center of the text block */
  position: Vec3;
  /** Rotation about +y in radians; at 0 the text reads facing +z. */
  rotationY?: number;
  /** Cap height in meters */
  height: number;
  /** 0–1, default 1 */
  alpha?: number;
  /** "sans": plain Geist text. "sign": text in a framed box, like an airfield sign. */
  style?: "sans" | "sign";
}

export interface SceneGeo {
  lines?: LineGeo[];
  points?: PointGeo[];
  texts?: TextItem[];
  /**
   * Solid black occluders as triangle soup (x,y,z × 3 per triangle) so lines behind
   * solid objects (hangar walls, fuselages) are hidden — gives the hidden-line look.
   */
  solids?: Float32Array[];
  /** Named points of interest in the module's local frame (popup anchors, parking spots…) */
  anchors?: Record<string, Vec3>;
}

/** One aircraft's cockpit art: SVG markup strings, viewBox "0 0 1920 1080". */
export interface CockpitArt {
  id: string;
  /** Forward view. The windshield area must be left transparent (no fill). */
  front: string;
  /** Optional side view used for head turns (looking out a side window/door). */
  side?: { dir: "left" | "right"; svg: string };
}
