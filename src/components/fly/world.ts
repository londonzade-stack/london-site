import type * as T3 from "three";
import type { Three } from "./kit";
import { ZONE_OFFSET, type Zone } from "./story";
import { Points, rng } from "./geo";
import type { SceneGeo, TextItem, Vec3 } from "./types";
import { buildAirport } from "./world/airport";
import { buildF15 } from "./world/f15";
import { buildCloud, buildCloudDeck, buildCoast, buildFarmland, buildSkydiver, buildSun } from "./world/scenery";

export const BG = 0x0d0e0f;

export interface World {
  scene: T3.Scene;
  zones: Record<Zone, T3.Group>;
  /** Skydivers live in world space; the engine places them each frame. */
  jumpers: T3.Group[];
  /** Sunrise disc; the engine keeps it at a fixed distance ahead of the camera (a sun at "infinity"). */
  sun: T3.Group;
  /** Night sky for the Wheels Up leg; the engine centres it on the camera (stars at "infinity"). */
  stars: T3.Group;
  /** Named anchors from the art modules, in world coordinates (popup leader lines point at these). */
  anchors: Record<string, Vec3>;
  /** Fog distances (meters) and point-size scale (px per meter at 1 m). */
  setFog: (near: number, far: number) => void;
  setPointScale: (s: number) => void;
  dispose: () => void;
}

/** A sparse star dome (upper hemisphere), radius 18 km, brighter toward the zenith. */
function buildStars(): SceneGeo {
  const P = new Points();
  const r = rng(77);
  for (let i = 0; i < 2600; i++) {
    const az = r() * Math.PI * 2;
    const el = Math.asin(0.02 + r() * 0.98) * (0.35 + 0.65 * r());
    const R = 18000;
    P.add([Math.cos(az) * Math.cos(el) * R, Math.sin(el) * R, Math.sin(az) * Math.cos(el) * R], 26 + r() * 40, 0.25 + 0.75 * Math.pow(r(), 3));
  }
  return { points: [P.build()] };
}

/** Zone-local anchors → world coordinates. */
function worldAnchors(zone: Zone, anchors: Record<string, Vec3> | undefined): Record<string, Vec3> {
  const o = ZONE_OFFSET[zone];
  return Object.fromEntries(Object.entries(anchors ?? {}).map(([k, v]) => [k, [v[0] + o[0], v[1] + o[1], v[2] + o[2]] as Vec3]));
}

interface Placement {
  pos?: Vec3;
  rotY?: number;
  scale?: number;
}

/**
 * Builds the four flight zones from the art modules, in the site's white-hairline look. `breathe` is
 * awaited between zones so the page stays responsive (the cockpit and intro are already on screen).
 */
export async function buildWorld(THREE: Three, fontFamily: string, breathe: () => Promise<void>): Promise<World> {
  const scene = new THREE.Scene();
  const uniforms = {
    uFogNear: { value: 150 },
    uFogFar: { value: 5000 },
    uColor: { value: new THREE.Color(0xf3f4f2) },
    uScale: { value: 800 },
  };

  const lineMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float alpha;
      varying float vA;
      varying float vD;
      void main() {
        vA = alpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vD = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFogNear, uFogFar;
      varying float vA;
      varying float vD;
      void main() {
        float f = 1.0 - smoothstep(uFogNear, uFogFar, vD);
        gl_FragColor = vec4(uColor, clamp(vA, 0.0, 1.0) * f);
      }`,
    transparent: true,
    depthWrite: false,
  });

  const pointMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float alpha;
      uniform float uScale;
      varying float vA;
      varying float vD;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vD = -mv.z;
        float px = size * uScale / max(vD, 0.1);
        vA = alpha * min(1.0, px * px); // sub-pixel points dim instead of all becoming 1 px pills
        gl_PointSize = clamp(px, 1.0, 18.0); // capped: lights stay crisp dots up close
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFogNear, uFogFar;
      varying float vA;
      varying float vD;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float soft = smoothstep(0.5, 0.05, d);
        float f = 1.0 - smoothstep(uFogNear, uFogFar, vD);
        float near = smoothstep(2.0, 18.0, vD); // don't blind the camera when flying through
        gl_FragColor = vec4(uColor, soft * clamp(vA, 0.0, 1.0) * f * near);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const solidMat = new THREE.MeshBasicMaterial({
    color: BG,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const disposables: { dispose: () => void }[] = [lineMat, pointMat, solidMat];

  function textMesh(t: TextItem) {
    const px = 112;
    const c = document.createElement("canvas");
    const x = c.getContext("2d")!;
    const font = `600 ${px}px ${fontFamily}`;
    x.font = font;
    const pad = t.style === "sign" ? px * 0.55 : px * 0.1;
    c.width = Math.ceil(x.measureText(t.text).width + pad * 2);
    c.height = Math.ceil(px * 1.45);
    const y = c.getContext("2d")!;
    y.font = font;
    y.textAlign = "center";
    y.textBaseline = "middle";
    if (t.style === "sign") {
      y.fillStyle = "#08090a";
      y.fillRect(0, 0, c.width, c.height);
      y.strokeStyle = "rgba(243,244,242,0.95)";
      y.lineWidth = 7;
      y.strokeRect(5, 5, c.width - 10, c.height - 10);
    }
    y.fillStyle = `rgba(243,244,242,${t.alpha ?? 1})`;
    y.fillText(t.text, c.width / 2, c.height / 2 + px * 0.04);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    const h = t.height * 1.45;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry((h * c.width) / c.height, h), mat);
    mesh.position.set(t.position[0], t.position[1], t.position[2]);
    mesh.rotation.y = t.rotationY ?? 0;
    disposables.push(tex, mat, mesh.geometry);
    return mesh;
  }

  /** Adds a SceneGeo to `parent`, optionally moved/rotated/scaled. Returns the holder group. */
  function add(parent: T3.Object3D, geo: SceneGeo, at: Placement = {}) {
    const holder = new THREE.Group();
    if (at.pos) holder.position.set(at.pos[0], at.pos[1], at.pos[2]);
    if (at.rotY) holder.rotation.y = at.rotY;
    if (at.scale) holder.scale.setScalar(at.scale);
    for (const l of geo.lines ?? []) {
      if (!l.positions.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(l.positions, 3));
      g.setAttribute("alpha", new THREE.BufferAttribute(l.alpha ?? new Float32Array(l.positions.length / 3).fill(1), 1));
      const m = new THREE.LineSegments(g, lineMat);
      m.frustumCulled = false;
      m.renderOrder = 2;
      holder.add(m);
      disposables.push(g);
    }
    for (const pt of geo.points ?? []) {
      if (!pt.positions.length) continue;
      const count = pt.positions.length / 3;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pt.positions, 3));
      g.setAttribute("size", new THREE.BufferAttribute(pt.size ?? new Float32Array(count).fill(1), 1));
      g.setAttribute("alpha", new THREE.BufferAttribute(pt.alpha ?? new Float32Array(count).fill(1), 1));
      const m = new THREE.Points(g, pointMat);
      m.frustumCulled = false;
      m.renderOrder = 3;
      holder.add(m);
      disposables.push(g);
    }
    for (const s of geo.solids ?? []) {
      if (!s.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(s, 3));
      const m = new THREE.Mesh(g, solidMat);
      m.renderOrder = 1;
      holder.add(m);
      disposables.push(g);
    }
    for (const t of geo.texts ?? []) holder.add(textMesh(t));
    parent.add(holder);
    return holder;
  }

  const zone = (id: Zone) => {
    const g = new THREE.Group();
    const o = ZONE_OFFSET[id];
    g.position.set(o[0], o[1], o[2]);
    scene.add(g);
    return g;
  };
  const zones: Record<Zone, T3.Group> = { A: zone("A"), C: zone("C"), E: zone("E"), F: zone("F") };

  /* ---------------- Zone A: KJAX, the 125th FW ramp, the climb-out and the cloud we fly into */
  const airport = buildAirport();
  add(zones.A, airport);
  await breathe();
  const f15 = buildF15();
  const spots = [1, 2, 3, 4, 5, 6].map((i) => airport.anchors?.[`f15_${i}`] ?? ([-110, 0, -330 - (i - 1) * 60] as Vec3));
  for (const s of spots) add(zones.A, f15, { pos: s, rotY: -Math.PI / 2 }); // nose toward the taxiway (+x)
  await breathe();
  add(zones.A, buildFarmland(11, { size: 16000 }), { pos: [12000, 0, -1200] });
  await breathe();
  add(zones.A, buildCloud(7, { length: 1500, width: 1000, height: 360 }), { pos: [3350, 430, -980], rotY: Math.PI / 2 });
  await breathe();
  for (const [i, x, y, z] of [
    [21, 2600, 520, -2600],
    [22, 3600, 380, 900],
    [23, 6200, 600, -2200],
    [24, 7400, 420, 1600],
  ]) {
    add(zones.A, buildCloud(i, { length: 700, width: 500, height: 220 }), { pos: [x, y, z] });
    await breathe();
  }

  /* ---------------- Zone C: Amelia Island at 13,500 ft, then inland for the ZADE leg */
  const coast = buildCoast();
  add(zones.C, coast);
  await breathe();
  add(zones.C, buildFarmland(31, { size: 36000, crisp: ["e"] }), { pos: [-24200, 0, -6000] }); // its east edge meets US 17
  await breathe();
  for (const [i, x, y, z, l] of [
    [41, -4800, 2500, 1800, 900], // west of the jump run, so jumpers fall against the ground, not a cloud
    [42, 2600, 2300, -4500, 1100],
    [43, -7000, 2900, -7000, 900],
    [44, -11000, 3200, -11000, 1300],
    [45, -4200, 3400, -12500, 800],
  ]) {
    add(zones.C, buildCloud(i, { length: l, width: l * 0.7, height: 260 }), { pos: [x, y, z] });
    await breathe();
  }

  /* ---------------- Zone E: the Beechjet in the cloud tops at night (turbulence) */
  // one deck (the slowest thing to build) serves both high-altitude legs; they're never on screen together
  const deck = buildCloudDeck(51, { size: 46000 });
  add(zones.E, deck, { pos: [0, 2600, 0] });
  await breathe();
  for (const [i, x, z] of [
    [52, 2500, -3800],
    [53, 7800, 2600],
    [54, 14000, -1600],
  ]) {
    add(zones.E, buildCloud(i, { length: 1800, width: 1300, height: 1400 }), { pos: [x, 3100, z] });
    await breathe();
  }

  /* ---------------- Zone F: sunrise over the deck (Slate) */
  add(zones.F, deck, { pos: [0, 2400, 0], rotY: Math.PI, scale: 50000 / 46000 }); // turned around: a different sky
  const sun = add(scene, buildSun(), { rotY: -Math.PI / 2, scale: 22 });
  sun.visible = false;
  const stars = add(scene, buildStars());
  stars.visible = false;

  /* ---------------- Skydivers (placed by the engine) */
  const diver = buildSkydiver();
  const jumpers = [0, 1, 2].map(() => {
    const g = add(scene, diver);
    g.visible = false;
    return g;
  });

  return {
    scene,
    zones,
    jumpers,
    sun,
    stars,
    anchors: {
      ...worldAnchors("A", airport.anchors),
      ...worldAnchors("C", coast.anchors),
    },
    setFog: (near, far) => {
      uniforms.uFogNear.value = near;
      uniforms.uFogFar.value = far;
    },
    setPointScale: (s) => {
      uniforms.uScale.value = s;
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
