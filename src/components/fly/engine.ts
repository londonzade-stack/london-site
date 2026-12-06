import type * as T3 from "three";
import { be40 } from "./cockpits/be40";
import { c172 } from "./cockpits/c172";
import { c182 } from "./cockpits/c182";
import { c421 } from "./cockpits/c421";
import { crj } from "./cockpits/crj";
import { loadKit, type JetLayer, type Three } from "./kit";
import * as S from "./story";
import type { CockpitArt, Vec3 } from "./types";
import { BG, buildWorld, type World } from "./world";

const ART: Record<S.CockpitId, () => CockpitArt> = { c172, c182, c421, be40, crj };
const IDS = Object.keys(ART) as S.CockpitId[];
const GLYPHS = "{}()[]<>/\\|;:=+-*01ef8ixao#%&$~^?!lkcz";
const RAD = Math.PI / 180;

interface View {
  el: HTMLDivElement;
  svg: SVGSVGElement;
}
interface Rig {
  id: S.CockpitId;
  el: HTMLDivElement;
  clip: HTMLDivElement;
  unclip: HTMLDivElement;
  pan: HTMLDivElement;
  wipe: number;
  front: View;
  side?: View & { dir: "left" | "right" };
  needles: { el: Element; name: string; cx: number; cy: number; from: number; to: number }[];
  attitude: { el: Element; cx: number; cy: number; ppd: number }[];
  yokes: { el: Element; cx: number; cy: number }[];
  props: { el: Element; cx: number; cy: number; a: number }[];
  door: Element | null;
  lights: Element[];
  cas: Element[];
  readouts: { el: Element; key: string; last: string }[];
  panW: number;
}

/**
 * All five cockpits live in the DOM at once and the kit names clip paths by coordinates, so give each
 * view its own id namespace (otherwise one cockpit could clip against another's hidden clipPath).
 */
const scope = (svg: string, ns: string) =>
  svg
    .replace(/\bid="([^"]+)"/g, `id="${ns}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${ns}$1)`)
    .replace(/\bhref="#([^"]+)"/g, `href="#${ns}$1"`);

const num = (el: Element, k: string, d = 0) => {
  const v = parseFloat(el.getAttribute(k) ?? "");
  return Number.isFinite(v) ? v : d;
};
const noise = (t: number, s: number) => Math.sin(t * 1.7 + s) * 0.5 + Math.sin(t * 3.1 + s * 2.3) * 0.3 + Math.sin(t * 7.3 + s * 4.1) * 0.2;

/** Starts the /fly experience inside `root` (the .fly element). Returns a cleanup function. */
export function startFlight(root: HTMLElement): () => void {
  const $ = <E extends Element>(sel: string) => root.querySelector(sel) as E;
  const canvas = $<HTMLCanvasElement>(".fly-world");
  const cockpits = $<HTMLDivElement>(".fly-cockpits");
  const mist = $<HTMLDivElement>(".fly-mist");
  const flash = $<HTMLDivElement>(".fly-flash");
  const black = $<HTMLDivElement>(".fly-black");
  const beam = $<HTMLDivElement>(".fly-beam");
  const sparks = $<HTMLCanvasElement>(".fly-sparks");
  const xf = $<HTMLDivElement>(".fly-xf");
  const xfTitle = $<HTMLElement>(".fly-xf b");
  const xfSub = $<HTMLElement>(".fly-xf span");
  const jetEl = $<HTMLDivElement>(".fly-jet");
  const trail = $<HTMLCanvasElement>(".fly-trail");
  const leader = $<SVGSVGElement>(".fly-leader");
  const leaderLine = leader.querySelector("line")!;
  const leaderDot = leader.querySelector("g")!;
  const autoBtn = root.querySelector<HTMLButtonElement>("[data-autopilot]");
  const pops = S.POPUPS.map((d) => ({ d, el: root.querySelector<HTMLElement>(`.pop[data-pop="${d.id}"]`), on: false }));
  const rail = S.CHAPTERS.map((c) => ({ c, el: root.querySelector<HTMLElement>(`[data-chapter="${c.id}"]`) }));
  const hud = {
    aircraft: root.querySelector<HTMLElement>('[data-hud="aircraft"]'),
    tail: root.querySelector<HTMLElement>('[data-hud="tail"]'),
    alt: root.querySelector<HTMLElement>('[data-hud="alt"]'),
    ias: root.querySelector<HTMLElement>('[data-hud="ias"]'),
    hdg: root.querySelector<HTMLElement>('[data-hud="hdg"]'),
  };
  const hudLast: Record<string, string> = {};
  const setHud = (k: keyof typeof hud, v: string) => {
    if (hudLast[k] !== v && hud[k]) hud[k]!.textContent = hudLast[k] = v;
  };

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = innerWidth;
  let H = innerHeight;
  let portrait = H > W;
  let disposed = false;

  /* ------------------------------------------------------------ cockpits (SVG overlays) */
  const rigs = {} as Record<S.CockpitId, Rig>;
  for (const id of IDS) {
    const art = ART[id]();
    const el = document.createElement("div");
    el.className = "ck-rig off";
    el.dataset.ck = id;
    el.innerHTML = `<div class="ck-clip"><div class="ck-unclip"><div class="ck-pan"><div class="ck-view ck-front">${scope(art.front, `${id}-f-`)}</div>${art.side ? `<div class="ck-view ck-side ck-${art.side.dir}">${scope(art.side.svg, `${id}-s-`)}</div>` : ""}</div></div></div>`;
    cockpits.appendChild(el);
    const view = (v: HTMLDivElement): View => ({ el: v, svg: v.querySelector("svg")! });
    const frontEl = el.querySelector<HTMLDivElement>(".ck-front")!;
    const sideEl = el.querySelector<HTMLDivElement>(".ck-side");
    const q = (sel: string) => [...el.querySelectorAll(sel)];
    rigs[id] = {
      id,
      el,
      clip: el.querySelector<HTMLDivElement>(".ck-clip")!,
      unclip: el.querySelector<HTMLDivElement>(".ck-unclip")!,
      pan: el.querySelector<HTMLDivElement>(".ck-pan")!,
      wipe: 0,
      front: view(frontEl),
      side: sideEl && art.side ? { ...view(sideEl), dir: art.side.dir } : undefined,
      needles: q("[data-needle]").map((n) => ({ el: n, name: n.getAttribute("data-needle")!, cx: num(n, "data-cx"), cy: num(n, "data-cy"), from: num(n, "data-from", -135), to: num(n, "data-to", 135) })),
      attitude: q('[data-part="attitude"]').map((n) => ({ el: n, cx: num(n, "data-cx"), cy: num(n, "data-cy"), ppd: num(n, "data-ppd", 1.6) })),
      yokes: q('[data-part="yoke"]').map((n) => ({ el: n, cx: num(n, "data-cx"), cy: num(n, "data-cy") })),
      props: q('[data-part="prop"]').map((n, i) => ({ el: n, cx: num(n, "data-cx"), cy: num(n, "data-cy"), a: i * 37 })),
      door: el.querySelector('[data-part="door"]'),
      lights: q("[data-light]"),
      cas: q('[data-part="cas"]'),
      readouts: q("[data-readout]").map((n) => ({ el: n, key: n.getAttribute("data-readout")!, last: "" })),
      panW: 0,
    };
  }

  function layout() {
    W = innerWidth;
    H = innerHeight;
    portrait = H > W * 1.05;
    root.classList.toggle("portrait", portrait);
    for (const id of IDS) {
      const r = rigs[id];
      for (const v of [r.front, r.side]) v?.svg.setAttribute("preserveAspectRatio", portrait ? "xMidYMax meet" : "xMidYMax slice");
      r.panW = r.front.el.offsetWidth || W;
    }
    for (const c of [sparks, trail]) {
      c.width = Math.round(W * Math.min(2, devicePixelRatio));
      c.height = Math.round(H * Math.min(2, devicePixelRatio));
    }
    if (renderer && camera) {
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      // Put the horizon where each cockpit's windshield expects it (y = 430 of the 1080-tall art).
      const sw = portrait ? W * 1.6 : Math.max(W, (H * 1920) / 1080);
      const s = sw / 1920;
      const horizonY = H - 1080 * s + 430 * s;
      camera.setViewOffset(W, H, 0, H / 2 - horizonY, W, H);
      camera.updateProjectionMatrix();
    }
  }

  /* ------------------------------------------------------------ scroll + autopilot */
  let target = 0;
  let cur = 0;
  let auto = false;
  const readScroll = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    target = max > 0 ? S.clamp(scrollY / max) : 0;
  };
  const stopAuto = () => {
    if (!auto) return;
    auto = false;
    autoBtn?.setAttribute("aria-pressed", "false");
  };
  const onAuto = () => {
    auto = !auto;
    autoBtn?.setAttribute("aria-pressed", String(auto));
    if (auto && target > 0.999) scrollTo({ top: 0 });
  };
  autoBtn?.addEventListener("click", onAuto);
  addEventListener("scroll", readScroll, { passive: true });
  addEventListener("wheel", stopAuto, { passive: true });
  addEventListener("touchstart", stopAuto, { passive: true });
  addEventListener("keydown", stopAuto);
  addEventListener("resize", layout);
  readScroll();
  cur = target;

  // Preview hooks: ?p=0.42 opens the ride at that point; ?capture lets a frame renderer drive progress directly.
  const params = new URLSearchParams(location.search);
  const startP = params.get("p");
  const capture = params.has("capture");
  if (startP !== null) {
    target = cur = S.clamp(parseFloat(startP) || 0);
    removeEventListener("scroll", readScroll);
  }
  if (capture) {
    removeEventListener("scroll", readScroll);
    (window as unknown as { __flyTarget: (p: number, snap?: boolean) => void }).__flyTarget = (p, snap) => {
      target = S.clamp(p);
      if (snap) cur = target;
    };
  }

  /* ------------------------------------------------------------ three.js world + exterior jet */
  let THREE: Three | null = null;
  let renderer: T3.WebGLRenderer | null = null;
  let camera: T3.PerspectiveCamera | null = null;
  let world: World | null = null;
  let jet: JetLayer | null = null;
  let qAc: T3.Quaternion, qHead: T3.Quaternion, eul: T3.Euler, v3: T3.Vector3;

  loadKit()
    .then(async ({ kit, THREE: T }) => {
      if (disposed) return;
      await document.fonts.ready;
      THREE = T;
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setClearColor(BG, 1);
      camera = new T.PerspectiveCamera(56, W / H, 0.5, 90000);
      qAc = new T.Quaternion();
      qHead = new T.Quaternion();
      eul = new T.Euler();
      v3 = new T.Vector3();
      const family = getComputedStyle(root).fontFamily || "sans-serif";
      world = buildWorld(T, family);
      jet = kit.wireframe(jetEl, { model: "jet", x: 0.5, y: 0.52, size: 0.95, rotation: [17, 30, -3], drift: 0, parallax: 0, smoothing: 0, intro: "none", opacity: 1, dpr: Math.min(2, devicePixelRatio) });
      layout();
      await warmUp();
      if (disposed) return;
      root.dataset.ready = "1";
    })
    .catch(() => root.classList.add("fly-nogl"));

  /**
   * Preflight: upload every zone's geometry to the GPU and rasterise every cockpit view once (invisibly),
   * so the first visit to a zone, a head turn or a transformation never stalls mid-scroll.
   */
  async function warmUp() {
    if (!renderer || !camera || !world) return;
    warming = true;
    const frames = (n: number) => new Promise<void>((res) => { const step = () => (n-- <= 0 ? res() : requestAnimationFrame(step)); step(); });
    for (const z of ["A", "C", "E", "F"] as S.Zone[]) world.zones[z].visible = true;
    world.sun.visible = true;
    world.stars.visible = true;
    world.jumpers.forEach((j) => (j.visible = true));
    renderer.compile(world.scene, camera);
    renderer.render(world.scene, camera);
    world.sun.visible = false;
    world.stars.visible = false;
    world.jumpers.forEach((j) => (j.visible = false));
    for (const id of IDS) {
      const r = rigs[id];
      r.el.classList.remove("off");
      r.el.style.opacity = "0.004";
      if (r.side) r.side.el.style.transform = "translateX(-50%)";
    }
    await frames(3);
    for (const id of IDS) {
      const r = rigs[id];
      r.el.classList.add("off");
      r.el.style.opacity = "";
      if (r.side) r.side.el.style.transform = "";
    }
    warming = false;
  }

  /* ------------------------------------------------------------ frame */
  let raf = 0;
  let warming = false;
  let last = performance.now();
  let frameNo = 0;
  const trailPts: { L: { x: number; y: number; t: number }[]; R: { x: number; y: number; t: number }[] } = { L: [], R: [] };

  function camAt(p: number) {
    const K = S.CAMERA;
    let a = K[0];
    if (p <= a.p) return { pos: a.pos, yaw: a.yaw, pitch: a.pitch ?? 0 };
    for (let i = 1; i < K.length; i++) {
      const b = K[i];
      if (p < b.p) {
        if (b.cut) return { pos: a.pos, yaw: a.yaw, pitch: a.pitch ?? 0 };
        const t = S.EASE[b.ease ?? "inOut"]((p - a.p) / (b.p - a.p));
        return {
          pos: [S.lerp(a.pos[0], b.pos[0], t), S.lerp(a.pos[1], b.pos[1], t), S.lerp(a.pos[2], b.pos[2], t)] as Vec3,
          yaw: S.lerp(a.yaw, b.yaw, t),
          pitch: S.lerp(a.pitch ?? 0, b.pitch ?? 0, t),
        };
      }
      a = b;
    }
    return { pos: a.pos, yaw: a.yaw, pitch: a.pitch ?? 0 };
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frameNo++;
    if (auto) {
      const max = document.documentElement.scrollHeight - innerHeight;
      scrollBy(0, (max / 80) * dt);
      if (target >= 0.9995) stopAuto();
    }
    cur += (target - cur) * (1 - Math.exp(-dt * 6.5));
    if (Math.abs(target - cur) < 1e-5) cur = target;
    render(cur, dt, now / 1000);
  }

  function render(p: number, dt: number, t: number) {
    const ck = S.cockpitAt(p);
    const pose = camAt(p);
    const roll = S.sample(S.ROLL, p);
    const look = S.sample(S.LOOK, p);
    const lookPitch = S.sample(S.LOOK_PITCH, p);
    const shake = reduced ? 0 : S.sample(S.SHAKE, p);
    const ias = S.sample(S.IAS, p);
    const alt = S.sample(S.ALT, p);
    const power = S.sample(S.POWER, p);
    const exterior = S.sample(S.EXTERIOR, p);
    const onGround = p < 0.43;
    const rumble = reduced ? 0 : onGround ? Math.min(1, ias / 40) * 0.35 + 0.08 : 0;
    const heading = (((-pose.yaw % 360) + 360) % 360) || 360;

    /* ---- cockpit overlays */
    const active = new Set<S.CockpitId>([ck.id]);
    if (ck.t?.from && !reduced) active.add(ck.t.from);
    for (const id of warming ? [] : IDS) {
      const r = rigs[id];
      const on = active.has(id) && exterior < 1;
      r.el.classList.toggle("off", !on);
      if (!on) continue;
      // head turn: slide the front view out and the side view in
      const frac = S.clamp(Math.abs(look) / 84);
      const dir = look >= 0 ? 1 : -1;
      const hasSide = r.side && ((dir > 0 && r.side.dir === "left") || (dir < 0 && r.side.dir === "right"));
      const panX = (hasSide ? frac : frac * 0.18) * (r.panW || W) * dir;
      const sx = shake * (noise(t * 9, 1) * 9) + rumble * noise(t * 23, 3) * 1.6;
      const sy = shake * (noise(t * 11, 2) * 7) + rumble * noise(t * 29, 5) * 1.2;
      const sr = shake * noise(t * 7, 4) * 0.5;
      const ext = id === ck.id && exterior > 0 ? `scale(${1 + S.EASE.in(exterior) * 1.8})` : "";
      r.pan.style.transform = `translate3d(${panX.toFixed(1)}px,0,0)`;
      r.el.style.transform = `translate3d(${sx.toFixed(2)}px,${sy.toFixed(2)}px,0) rotate(${sr.toFixed(3)}deg) ${ext}`;
      r.el.style.opacity = id === ck.id && exterior > 0 ? String(1 - S.EASE.in(exterior)) : "";
      updateInstruments(r, { p, t, dt, roll, pitch: pose.pitch, ias, alt, heading, power, shake });
    }

    /* ---- transformation beam */
    // Transformation wipe: a clipping window slides while its contents slide back the other way, so the
    // new cockpit is revealed left of the beam and the old one right of it — transforms only, no repaints.
    const tr = ck.t;
    for (const id of warming ? [] : IDS) {
      const r = rigs[id];
      const w = tr && !reduced ? (id === tr.to ? -(1 - ck.k) : id === tr.from ? ck.k : 0) : 0;
      if (w === r.wipe) continue;
      r.wipe = w;
      r.clip.style.transform = w ? `translate3d(${(w * 100).toFixed(3)}%,0,0)` : "";
      r.unclip.style.transform = w ? `translate3d(${(-w * 100).toFixed(3)}%,0,0)` : "";
    }
    if (tr && !reduced) {
      const k = ck.k;
      beam.style.transform = `translate3d(${(k * W).toFixed(1)}px,0,0)`;
      beam.style.opacity = String(S.clamp(k / 0.06) * S.clamp((1 - k) / 0.06));
      drawSparks(k);
    } else {
      beam.style.opacity = "0";
      if (sparksOn) clearSparks();
    }

    /* ---- big transformation title */
    const label = S.TRANSFORMS.find((x) => p >= x.p0 && p < x.p1 + S.LABEL_HOLD);
    if (label) {
      if (xfTitle.textContent !== label.label) {
        xfTitle.textContent = label.label;
        xfSub.textContent = label.sub;
      }
      const k = S.EASE.inOut(S.seg(p, label.p0, label.p1));
      xf.style.clipPath = `inset(0 ${((1 - k) * 100).toFixed(2)}% 0 0)`;
      xf.style.opacity = String(1 - S.seg(p, label.p1 + S.LABEL_HOLD * 0.45, label.p1 + S.LABEL_HOLD));
      xf.classList.add("on");
    } else xf.classList.remove("on");

    /* ---- screen effects */
    const mistK = S.sample(S.MIST, p);
    mist.style.opacity = String(mistK);
    xf.classList.toggle("on-light", mistK > 0.45);
    flash.style.opacity = String(reduced ? 0 : S.sample(S.FLASH, p));
    black.style.opacity = String(S.sample(S.BLACK, p));

    /* ---- world */
    if (renderer && camera && world && THREE) {
      const zone = S.zoneAt(p);
      for (const z of ["A", "C", "E", "F"] as S.Zone[]) world.zones[z].visible = z === zone;
      const [fn, ff] = S.FOG[zone];
      world.setFog(fn, ff);
      camera.fov = portrait ? 66 : S.sample(S.FOV, p);
      camera.updateProjectionMatrix();
      world.setPointScale((H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * RAD) / 2)));
      const jy = shake * noise(t * 5.3, 7) * 1.6 + rumble * noise(t * 17, 8) * 0.25;
      const jp = shake * noise(t * 6.1, 9) * 1.4 + rumble * noise(t * 19, 10) * 0.35;
      const jr = shake * noise(t * 4.7, 11) * 2.4;
      const exitK = S.EASE.inOut(S.seg(p, S.JET_EXIT[0], S.JET_EXIT[1]));
      eul.set((pose.pitch + jp - exitK * 4) * RAD, (pose.yaw + jy + exitK * 10) * RAD, -(roll + jr) * RAD, "YXZ");
      qAc.setFromEuler(eul);
      eul.set(lookPitch * RAD, look * RAD, 0, "YXZ");
      qHead.setFromEuler(eul);
      camera.quaternion.copy(qAc).multiply(qHead);
      camera.position.set(pose.pos[0], pose.pos[1] + shake * noise(t * 8, 12) * 1.5, pose.pos[2]);
      placeJumpers(p, zone);
      // sunrise ahead (east), riding with the camera so it behaves like it's infinitely far away
      world.sun.visible = zone === "F";
      if (zone === "F") world.sun.position.set(pose.pos[0] + 14000, pose.pos[1] + 900, pose.pos[2]);
      world.stars.visible = zone === "E";
      if (zone === "E") world.stars.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      renderer.render(world.scene, camera);
    }

    /* ---- exterior jet */
    updateJet(p, exterior, t);

    /* ---- popups */
    updatePopups(p);

    /* ---- HUD */
    for (const { c, el } of rail) {
      if (!el) continue;
      el.style.setProperty("--fill", S.seg(p, c.p0, c.p1).toFixed(3));
      el.classList.toggle("on", p >= c.p0 && p < c.p1);
    }
    const ac = S.AIRCRAFT[ck.id];
    setHud("aircraft", ac.name);
    setHud("tail", ac.tail);
    setHud("alt", Math.round(alt / 10) * 10 >= 18000 ? `FL${Math.round(alt / 100)}` : `${Math.round(alt).toLocaleString("en-US")} ft`);
    setHud("ias", `${Math.round(ias)} kt`);
    setHud("hdg", String(Math.round(heading)).padStart(3, "0"));
    root.classList.toggle("moved", p > 0.006);
    root.classList.toggle("ended", p > 0.99);
  }

  /* ------------------------------------------------------------ instruments */
  function updateInstruments(r: Rig, s: { p: number; t: number; dt: number; roll: number; pitch: number; ias: number; alt: number; heading: number; power: number; shake: number }) {
    const vsi = (S.sample(S.ALT, s.p + 0.002) - S.sample(S.ALT, s.p)) / 0.002 / 80;
    const norm: Record<string, number> = {
      asi: s.ias / (S.AIRCRAFT[r.id].piston ? 200 : 400),
      ias: s.ias / 400,
      alt: (s.alt % 1000) / 1000,
      alt2: (s.alt % 10000) / 10000,
      vsi: 0.5 + S.clamp(vsi / 2000, -1, 1) * 0.5,
      rpm: 0.15 + s.power * 0.8,
      man: 0.2 + s.power * 0.7,
      hdg: s.heading / 360,
      turn: 0.5 + S.clamp(s.roll / 30, -1, 1) * 0.5,
    };
    for (const n of r.needles) {
      const base = norm[n.name] ?? norm[n.name.replace(/[^a-z]/g, "")] ?? 0.3;
      const jitter = s.shake * noise(s.t * 13, n.cx) * 0.03;
      const deg = n.from + (n.to - n.from) * S.clamp(base + jitter);
      n.el.setAttribute("transform", `rotate(${deg.toFixed(2)} ${n.cx} ${n.cy})`);
    }
    for (const a of r.attitude) a.el.setAttribute("transform", `rotate(${(-s.roll).toFixed(2)} ${a.cx} ${a.cy}) translate(0 ${(s.pitch * a.ppd * 10).toFixed(2)})`);
    for (const y of r.yokes) y.el.setAttribute("transform", `rotate(${(s.roll * 1.4 + s.shake * noise(s.t * 9, 3) * 3).toFixed(2)} ${y.cx} ${y.cy})`);
    if (!reduced && S.AIRCRAFT[r.id].piston)
      for (const pr of r.props) {
        pr.a = (pr.a + s.dt * 360 * (5 + 26 * s.power)) % 360;
        pr.el.setAttribute("transform", `rotate(${pr.a.toFixed(1)} ${pr.cx} ${pr.cy})`);
      }
    if (r.door) r.door.setAttribute("transform", `translate(0 ${(-560 * S.sample(S.DOOR, s.p)).toFixed(1)})`);
    const lit = s.p >= S.LIGHTS[0] && s.p < S.LIGHTS[1];
    const blink = Math.floor(s.t * 2.4) % 2 === 0;
    for (const l of r.lights) l.classList.toggle("on", lit && (l.getAttribute("data-light") === "warning" ? !blink : blink));
    for (const c of r.cas) c.classList.toggle("on", lit);
    for (const ro of r.readouts) {
      const v = ro.key === "alt" ? String(Math.round(s.alt / 20) * 20) : ro.key === "ias" ? String(Math.round(s.ias)) : ro.key === "hdg" ? String(Math.round(s.heading)).padStart(3, "0") : "";
      if (v && v !== ro.last) ro.el.textContent = ro.last = v;
    }
  }

  /* ------------------------------------------------------------ transformation sparks */
  const sctx = sparks.getContext("2d")!;
  let sparksOn = false;
  function drawSparks(k: number) {
    const dpr = sparks.width / W;
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.clearRect(0, 0, W, H);
    sctx.textAlign = "center";
    sctx.textBaseline = "middle";
    let seed = frameNo * 9301 + 49297;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const x0 = k * W;
    for (let i = 0; i < 46; i++) {
      const y = rnd() * H;
      const x = x0 - Math.pow(rnd(), 2) * 90 + 6;
      const a = rnd() * 0.85;
      sctx.font = `${10 + Math.floor(rnd() * 8)}px ui-monospace, Menlo, monospace`;
      sctx.fillStyle = `rgba(243,244,242,${a.toFixed(2)})`;
      sctx.fillText(GLYPHS[Math.floor(rnd() * GLYPHS.length)], x, y);
    }
    sparksOn = true;
  }
  function clearSparks() {
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, sparks.width, sparks.height);
    sparksOn = false;
  }

  /* ------------------------------------------------------------ skydivers */
  function placeJumpers(p: number, zone: S.Zone) {
    if (!world || !THREE) return;
    world.jumpers.forEach((g, i) => {
      const pe = S.JUMPERS[i];
      if (zone !== "C" || p < pe || p > 0.69) {
        g.visible = false;
        return;
      }
      const tt = (p - pe) * 700; // seconds after exit
      const exit = camAt(pe);
      const yaw = exit.yaw * RAD;
      const fwd: Vec3 = [-Math.sin(yaw), 0, -Math.cos(yaw)];
      const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
      const ahead = 42 * 2.2 * (1 - Math.exp(-tt / 2.2)); // horizontal throw decays
      const fall = tt < 5 ? 4.9 * tt * tt : 122 + 54 * (tt - 5);
      const z0 = S.ZONE_OFFSET.C;
      g.visible = true;
      g.position.set(exit.pos[0] - z0[0] + fwd[0] * ahead + right[0] * (3 + i * 1.2), exit.pos[1] - 1.5 - fall, exit.pos[2] - z0[2] + fwd[2] * ahead + right[2] * (3 + i * 1.2));
      g.position.add(v3.set(z0[0], z0[1], z0[2]));
      g.rotation.set(0, yaw + i, 0);
      g.scale.setScalar(1.3);
    });
  }

  /* ------------------------------------------------------------ exterior shot */
  const tctx = trail.getContext("2d")!;
  const TRAIL_LIFE = 0.005;
  let trailP = 0;
  let trailSkip = 0;
  let qBase: T3.Quaternion | null = null;
  function updateJet(p: number, ext: number, t: number) {
    if (!jet || !THREE) return;
    jetEl.style.opacity = String(ext);
    if (ext <= 0) {
      if (trailPts.L.length || trailPts.R.length) {
        trailPts.L.length = trailPts.R.length = 0;
        tctx.clearRect(0, 0, trail.width, trail.height);
      }
      return;
    }
    if (!qBase) qBase = new THREE.Quaternion().setFromEuler(new THREE.Euler(17 * RAD, 30 * RAD, -3 * RAD, "XYZ"));
    // Roll into a steep bank in place first, then pull away and off the top-left of the screen.
    const raw = S.seg(p, S.JET_EXIT[0], S.JET_EXIT[1]);
    const k = S.EASE.inOut(raw);
    const kin = S.EASE.in(S.clamp((raw - 0.32) / 0.68));
    const bank = -74 * S.EASE.inOut(S.clamp(raw / 0.42));
    const turn = 38 * S.EASE.in(S.clamp((raw - 0.2) / 0.8));
    const q = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn * RAD)
      .multiply(qBase)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), bank * RAD));
    const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
    const size = S.lerp(2.1, 0.95, S.EASE.outCubic(ext)) * S.lerp(1, 0.3, kin);
    jet.set({
      x: S.lerp(0.5, 0.54, ext) - 0.95 * kin + Math.sin(t * 0.7) * 0.004,
      y: S.lerp(0.5, 0.52, ext) - 0.42 * kin + Math.sin(t * 0.9) * 0.004,
      size,
      rotation: [e.x / RAD, e.y / RAD, e.z / RAD],
    });
    // contrails from both nozzles while it leaves
    const dpr = trail.width / W;
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.clearRect(0, 0, W, H);
    if (Math.abs(p - trailP) > 0.003) {
      // jumped (scrub): don't connect, and skip a frame — the kit projects anchors with last frame's pose
      trailPts.L.length = trailPts.R.length = 0;
      trailSkip = 2;
    }
    trailP = p;
    if (k <= 0.02 || !jet.anchorsLocal || trailSkip-- > 0) return;
    for (const side of ["L", "R"] as const) {
      const eng = jet.anchorsLocal[`engine${side}`];
      const a = eng && jet.anchor([eng[0] + 0.33, eng[1], eng[2]])();
      const pts = trailPts[side];
      if (a) pts.push({ x: a.x, y: a.y, t: p });
      while (pts.length && p - pts[0].t > TRAIL_LIFE) pts.shift();
      for (let i = 1; i < pts.length; i++) {
        const life = 1 - (p - pts[i].t) / TRAIL_LIFE;
        tctx.strokeStyle = `rgba(243,244,242,${(0.5 * life * life).toFixed(3)})`;
        tctx.lineWidth = 1 + 2 * (1 - life);
        tctx.beginPath();
        tctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        tctx.lineTo(pts[i].x, pts[i].y);
        tctx.stroke();
      }
    }
  }

  /* ------------------------------------------------------------ popups + leader line */
  function updatePopups(p: number) {
    let leaderOn = false;
    for (const pop of pops) {
      if (!pop.el) continue;
      const on = p >= pop.d.p0 && p < pop.d.p1;
      if (on !== pop.on) {
        pop.on = on;
        pop.el.classList.toggle("on", on);
      }
      if (!on || !pop.d.anchor || portrait || !camera || !THREE) {
        if (pop.d.anchor && pop.el.hasAttribute("data-pinned")) {
          pop.el.style.transform = "";
          pop.el.removeAttribute("data-pinned");
        }
        continue;
      }
      const named = pop.d.anchor.name ? world?.anchors[pop.d.anchor.name] : undefined;
      const o = S.ZONE_OFFSET[pop.d.anchor.zone];
      const at = pop.d.anchor.at;
      if (named) v3.set(named[0], named[1], named[2]).project(camera);
      else v3.set(o[0] + at[0], o[1] + at[1], o[2] + at[2]).project(camera);
      if (v3.z > 1 || Math.abs(v3.x) > 1.05 || Math.abs(v3.y) > 1.05) continue;
      const ax = (v3.x * 0.5 + 0.5) * W;
      const ay = (0.5 - v3.y * 0.5) * H;
      const card = { width: pop.el.offsetWidth, height: pop.el.offsetHeight };
      const toRight = ax < W * 0.5;
      const cx = toRight ? Math.max(ax + 110, W - card.width - Math.max(40, W * 0.06)) : Math.min(ax - 110 - card.width, Math.max(40, W * 0.06));
      const cy = S.clamp(Math.min(ay - card.height - 70, H * 0.12), 84, H - card.height - 96);
      pop.el.style.transform = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0)`;
      pop.el.setAttribute("data-pinned", "");
      const ex = toRight ? cx : cx + card.width;
      const ey = Math.min(cy + card.height * 0.5, Math.max(cy + 28, ay));
      leaderLine.setAttribute("x1", ax.toFixed(1));
      leaderLine.setAttribute("y1", ay.toFixed(1));
      leaderLine.setAttribute("x2", ex.toFixed(1));
      leaderLine.setAttribute("y2", ey.toFixed(1));
      leaderDot.setAttribute("transform", `translate(${ax.toFixed(1)} ${ay.toFixed(1)})`);
      leaderOn = true;
    }
    leader.classList.toggle("on", leaderOn);
  }

  layout();
  raf = requestAnimationFrame(frame);

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    removeEventListener("scroll", readScroll);
    removeEventListener("wheel", stopAuto);
    removeEventListener("touchstart", stopAuto);
    removeEventListener("keydown", stopAuto);
    removeEventListener("resize", layout);
    autoBtn?.removeEventListener("click", onAuto);
    jet?.destroy();
    world?.dispose();
    renderer?.dispose();
    cockpits.innerHTML = "";
  };
}
