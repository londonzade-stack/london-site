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
const ZONE_IDS: S.Zone[] = ["A", "C", "E", "F"];
const GLYPHS = "{}()[]<>/\\|;:=+-*01ef8ixao#%&$~^?!lkcz";
const RAD = Math.PI / 180;
/** The kit frames its wireframe jet with a 30° camera (frameCamera in public/techbio-kit.js). */
const KIT_TAN = Math.tan(15 * RAD);
const ENGINES = ["engineL", "engineR"] as const;
/** On portrait screens each cockpit is drawn this many viewport-widths wide (matches .portrait .ck-view in fly.css). */
const PORTRAIT_ART = 1.85;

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
const smooth = (a: number, b: number, v: number) => {
  const t = S.clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const nextFrame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));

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
  const rail = S.CHAPTERS.map((c, i) => ({ c, last: i === S.CHAPTERS.length - 1, el: root.querySelector<HTMLElement>(`[data-chapter="${c.id}"]`), fill: "" }));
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
  let portrait = H > W * 1.05;
  let disposed = false;
  /** Screen y (px) where the cockpit art wants the horizon; the exterior shot eases away from it. */
  let horizonCk = H * 0.4;
  let hzApplied = -1;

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
  /** The rig a warm-up step is rasterising right now (the frame loop leaves it alone). */
  let warmId: S.CockpitId | null = null;
  const activeRigs = (ck: ReturnType<typeof S.cockpitAt>) => {
    const s = new Set<S.CockpitId>([ck.id]);
    if (ck.t?.from && !reduced) s.add(ck.t.from);
    return s;
  };

  function layout() {
    W = innerWidth;
    H = innerHeight;
    portrait = H > W * 1.05;
    // very wide, short screens (phones on their side): centre the art vertically so the windshield isn't cropped away
    const wide = !portrait && W / H > 1.95;
    root.classList.toggle("portrait", portrait);
    const fit = portrait ? "xMidYMax meet" : wide ? "xMidYMid slice" : "xMidYMax slice";
    for (const id of IDS) {
      const r = rigs[id];
      for (const v of [r.front, r.side]) v?.svg.setAttribute("preserveAspectRatio", fit);
      r.panW = r.front.el.offsetWidth || W;
    }
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [sparks, trail]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    // where each cockpit's windshield expects the horizon: y = 430 of the 1080-tall art
    const s = (portrait ? W * PORTRAIT_ART : Math.max(W, (H * 1920) / 1080)) / 1920;
    const artTop = wide ? (H - 1080 * s) / 2 : H - 1080 * s;
    horizonCk = artTop + 430 * s;
    hzApplied = -1;
    if (renderer && camera) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
    }
  }

  /* ------------------------------------------------------------ scroll + autopilot */
  // Preview hooks: ?p=0.42 opens the ride at that point; ?capture lets a frame renderer drive progress directly.
  const params = new URLSearchParams(location.search);
  const startP = params.get("p");
  const capture = params.has("capture");
  const scrollDriven = startP === null && !capture;
  let target = 0;
  let cur = 0;
  let auto = false;
  let lastInput = -1e9;
  const maxScroll = () => document.documentElement.scrollHeight - innerHeight;
  const readScroll = () => {
    const max = maxScroll();
    const prev = target;
    target = max > 0 ? S.clamp(scrollY / max) : 0;
    // A big jump nobody scrolled for (back/forward scroll restoration, a scrollbar drag): cut, don't fast-forward.
    if (!auto && Math.abs(target - prev) > 0.04 && performance.now() - lastInput > 500) cur = target;
  };
  const setAuto = (on: boolean) => {
    auto = on;
    autoBtn?.setAttribute("aria-pressed", String(on));
  };
  const onInput = (e: Event) => {
    lastInput = performance.now();
    // the Autopilot button toggles itself; its own touchstart / keydown must not switch it off first
    if (!auto || (autoBtn && e.target instanceof Node && autoBtn.contains(e.target))) return;
    setAuto(false);
  };
  const onAuto = () => {
    setAuto(!auto);
    if (auto && target > 0.995) {
      // from the end card: start over at the top without rewinding through the whole ride
      scrollTo({ top: 0, behavior: "instant" });
      target = cur = 0;
    }
  };
  let lastW = W;
  let lastH = H;
  const onResize = () => {
    const big = Math.abs(innerWidth - lastW) > 1 || Math.abs(innerHeight - lastH) > lastH * 0.2;
    lastW = innerWidth;
    lastH = innerHeight;
    const keep = target;
    layout();
    if (!scrollDriven) return;
    if (big) {
      // rotation / window resize changes the track's pixel height: stay at the same point of the ride
      const max = maxScroll();
      if (max > 0) scrollTo({ top: keep * max, behavior: "instant" });
      target = keep;
    } else readScroll();
  };
  autoBtn?.addEventListener("click", onAuto);
  if (scrollDriven) addEventListener("scroll", readScroll, { passive: true });
  addEventListener("wheel", onInput, { passive: true });
  addEventListener("touchstart", onInput, { passive: true });
  addEventListener("keydown", onInput);
  addEventListener("resize", onResize);
  if (scrollDriven) readScroll();
  if (startP !== null) target = S.clamp(parseFloat(startP) || 0);
  cur = target;
  if (capture) {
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
  let glLost = false;
  let qAc: T3.Quaternion, qHead: T3.Quaternion, qJet: T3.Quaternion, qTmp: T3.Quaternion, eul: T3.Euler, v3: T3.Vector3;
  let AX: T3.Vector3, AY: T3.Vector3, AZ: T3.Vector3;
  const onLost = (e: Event) => {
    e.preventDefault(); // lets the browser restore the context; three re-uploads everything on its own
    glLost = true;
  };
  const onRestored = () => {
    glLost = false;
    hzApplied = -1;
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  loadKit()
    .then(async ({ kit, THREE: T }) => {
      if (disposed) return;
      await document.fonts.ready;
      if (disposed) return;
      THREE = T;
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
      renderer.setClearColor(BG, 1);
      camera = new T.PerspectiveCamera(56, W / H, 0.5, 90000);
      qAc = new T.Quaternion();
      qHead = new T.Quaternion();
      qJet = new T.Quaternion();
      qTmp = new T.Quaternion();
      eul = new T.Euler();
      v3 = new T.Vector3();
      AX = new T.Vector3(1, 0, 0);
      AY = new T.Vector3(0, 1, 0);
      AZ = new T.Vector3(0, 0, 1);
      layout();
      // built a zone at a time, yielding in between, so the page never locks up while it preflights
      const family = getComputedStyle(root).fontFamily || "sans-serif";
      const built = await buildWorld(T, family, () => new Promise((r) => setTimeout(r, 0)));
      if (disposed) return built.dispose();
      world = built;
      jet = kit.wireframe(jetEl, { model: "jet", x: 0.5, y: 0.58, size: 0.9, rotation: [12, -90, 0], drift: 0, parallax: 0, smoothing: 0, intro: "none", opacity: 1, dpr: 2 });
      await warmUp();
      if (disposed) return;
      root.dataset.ready = "1";
    })
    .catch(() => root.classList.add("fly-nogl"));

  /**
   * Preflight: compile every shader and upload every zone's buffers (one zone per frame), then rasterise
   * each cockpit that isn't on screen (one per frame, invisibly), so the first visit to a zone, a head turn
   * or a transformation never stalls mid-scroll. The cockpit you're looking at is never touched.
   */
  let warming = false;
  async function warmUp() {
    warming = true;
    if (!renderer || !camera || !world) return;
    // every shader, compiled in parallel where the GPU driver allows it (doesn't block the page)
    const showAll = (on: boolean) => {
      for (const k of ZONE_IDS) world!.zones[k].visible = on;
      world!.sun.visible = world!.stars.visible = on;
      world!.jumpers.forEach((j) => (j.visible = on));
    };
    showAll(true);
    const compiled = renderer.compileAsync(world.scene, camera);
    showAll(false); // compileAsync collected the materials synchronously; the frame loop owns visibility again
    await compiled.catch(() => undefined);
    // then each zone's buffers, uploaded one zone per frame
    for (const z of ZONE_IDS) {
      if (disposed || !renderer || !camera || !world) return;
      if (!glLost) {
        for (const k of ZONE_IDS) world.zones[k].visible = k === z;
        world.sun.visible = z === "F";
        world.stars.visible = z === "E";
        world.jumpers.forEach((j) => (j.visible = z === "C"));
        const culled: T3.Object3D[] = [];
        world.scene.traverse((o) => {
          if (o.frustumCulled) {
            culled.push(o);
            o.frustumCulled = false;
          }
        });
        renderer.render(world.scene, camera);
        culled.forEach((o) => (o.frustumCulled = true));
      }
      await nextFrame(); // the frame loop puts the real zone back on its next render
    }
    for (const id of IDS) {
      if (disposed) return;
      if (activeRigs(S.cockpitAt(cur)).has(id)) continue;
      const r = rigs[id];
      warmId = id;
      r.el.classList.remove("off");
      r.el.style.transform = "";
      r.el.style.opacity = "0.004";
      if (r.side) r.side.el.style.transform = "translateX(-50%)";
      await nextFrame();
      await nextFrame();
      r.el.classList.add("off");
      r.el.style.opacity = "";
      if (r.side) r.side.el.style.transform = "";
      warmId = null;
    }
    warming = false;
  }

  /* ------------------------------------------------------------ frame */
  let raf = 0;
  let last = performance.now();
  let frameNo = 0;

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
      scrollBy(0, (maxScroll() / 80) * dt);
      if (target >= 0.9995) setAuto(false);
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
    const active = activeRigs(ck);
    const frac = S.clamp(Math.abs(look) / 84);
    const dir = look >= 0 ? 1 : -1;
    for (const id of IDS) {
      if (id === warmId) continue;
      const r = rigs[id];
      const on = active.has(id) && exterior < 1;
      r.el.classList.toggle("off", !on);
      if (!on) continue;
      // head turn: slide the front view out and the side view in
      const hasSide = r.side && ((dir > 0 && r.side.dir === "left") || (dir < 0 && r.side.dir === "right"));
      const panX = (hasSide ? frac : frac * 0.18) * (r.panW || W) * dir;
      const sx = shake * (noise(t * 9, 1) * 9) + rumble * noise(t * 23, 3) * 1.6;
      const sy = shake * (noise(t * 11, 2) * 7) + rumble * noise(t * 29, 5) * 1.2;
      const sr = shake * noise(t * 7, 4) * 0.5;
      // the exterior shot pulls back out of the cockpit: the panel shrinks away and fades out
      const pull = id === ck.id ? exterior : 0;
      r.pan.style.transform = `translate3d(${panX.toFixed(1)}px,0,0)`;
      r.el.style.transform = `translate3d(${sx.toFixed(2)}px,${sy.toFixed(2)}px,0) rotate(${sr.toFixed(3)}deg)${pull > 0 ? ` scale(${(1 - 0.17 * S.EASE.out(pull)).toFixed(4)})` : ""}`;
      r.el.style.opacity = pull > 0 ? (1 - smooth(0, 0.72, pull)).toFixed(3) : "";
      updateInstruments(r, { p, t, dt, roll, pitch: pose.pitch, ias, alt, heading, power, shake });
    }

    /* ---- transformation beam */
    // Transformation wipe: a clipping window slides while its contents slide back the other way, so the
    // new cockpit is revealed left of the beam and the old one right of it — transforms only, no repaints.
    const tr = ck.t;
    for (const id of IDS) {
      if (id === warmId) continue;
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
    root.classList.toggle("misty", mistK > 0.4);
    flash.style.opacity = String(reduced ? 0 : S.sample(S.FLASH, p));
    black.style.opacity = String(S.sample(S.BLACK, p));

    /* ---- world */
    if (renderer && camera && world && THREE && !glLost) {
      const zone = S.zoneAt(p);
      for (const z of ZONE_IDS) world.zones[z].visible = z === zone;
      const [fn, ff] = S.FOG[zone];
      world.setFog(fn, ff);
      // the exterior shot is a free camera: ease the horizon from where the cockpit art wants it to ~37% down
      const hz = S.lerp(horizonCk, H * 0.37, smooth(0, 1, exterior));
      if (Math.abs(hz - hzApplied) > 0.25) {
        camera.setViewOffset(W, H, 0, H / 2 - hz, W, H);
        hzApplied = hz;
      }
      camera.fov = portrait ? 66 : S.sample(S.FOV, p);
      camera.updateProjectionMatrix();
      world.setPointScale((H * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * RAD) / 2)));
      const jy = shake * noise(t * 5.3, 7) * 1.6 + rumble * noise(t * 17, 8) * 0.25;
      const jp = shake * noise(t * 6.1, 9) * 1.4 + rumble * noise(t * 19, 10) * 0.35;
      const jr = shake * noise(t * 4.7, 11) * 2.4;
      const exitYaw = 5 * S.EASE.inOut(S.seg(p, S.JET_EXIT[0], S.JET_EXIT[1])); // the chase camera leans after it a little
      eul.set((pose.pitch + jp) * RAD, (pose.yaw + jy + exitYaw) * RAD, -(roll + jr) * RAD, "YXZ");
      qAc.setFromEuler(eul);
      eul.set(lookPitch * RAD, look * RAD, 0, "YXZ");
      qHead.setFromEuler(eul);
      camera.quaternion.copy(qAc).multiply(qHead);
      camera.position.set(pose.pos[0], pose.pos[1] + shake * noise(t * 8, 12) * 1.5, pose.pos[2]);
      placeJumpers(p, zone, pose);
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
    for (const ch of rail) {
      if (!ch.el) continue;
      const fill = S.seg(p, ch.c.p0, ch.c.p1).toFixed(3);
      if (fill !== ch.fill) ch.el.style.setProperty("--fill", (ch.fill = fill));
      ch.el.classList.toggle("on", p >= ch.c.p0 && (p < ch.c.p1 || (ch.last && p <= ch.c.p1)));
    }
    const ac = S.AIRCRAFT[ck.id];
    setHud("aircraft", ac.name);
    setHud("tail", ac.tail);
    setHud("alt", Math.round(alt / 10) * 10 >= 18000 ? `FL${Math.round(alt / 100)}` : `${Math.round(alt).toLocaleString("en-US")} ft`);
    setHud("ias", `${Math.round(ias)} kt`);
    setHud("hdg", String(Math.round(heading)).padStart(3, "0"));
    root.classList.toggle("moved", p > 0.006);
    root.classList.toggle("ended", p > 0.992);
  }

  /* ------------------------------------------------------------ instruments */
  function updateInstruments(r: Rig, s: { p: number; t: number; dt: number; roll: number; pitch: number; ias: number; alt: number; heading: number; power: number; shake: number }) {
    // vertical speed from the altitude track, never differenced across a zone cut (those are teleports)
    const dp = 0.002;
    const fwd = S.zoneAt(s.p + dp) === S.zoneAt(s.p);
    const vsi = (S.sample(S.ALT, fwd ? s.p + dp : s.p) - S.sample(S.ALT, fwd ? s.p : s.p - dp)) / dp / 80;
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
    // master caution / warning alternate; with reduced motion they just stay lit
    for (const l of r.lights) l.classList.toggle("on", lit && (reduced || (l.getAttribute("data-light") === "warning" ? !blink : blink)));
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
  /**
   * Jumpers fall away from the door as seen from the airplane (so they stay in the door view): pushed clear
   * of the step, drifting aft as the airplane pulls away, falling toward a 54 m/s terminal velocity.
   */
  function placeJumpers(p: number, zone: S.Zone, pose: { pos: Vec3; yaw: number }) {
    if (!world) return;
    const yaw = pose.yaw * RAD;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    world.jumpers.forEach((g, i) => {
      const tt = (p - S.JUMPERS[i]) * S.JUMP_K; // seconds since this jumper let go
      if (zone !== "C" || tt < 0.55 || tt > 9) {
        g.visible = false;
        return;
      }
      const fall = 297.6 * Math.log(Math.cosh(0.1815 * tt));
      const out = 2.5 + 3.2 * tt;
      const aft = 1 + 2.4 * tt;
      g.visible = true;
      g.position.set(pose.pos[0] + rx * out - fx * aft, pose.pos[1] - 1.2 - fall, pose.pos[2] + rz * out - fz * aft);
      g.rotation.set(0, yaw + 0.7 * i + tt * 0.3, 0);
      g.scale.setScalar(1.45 * smooth(0.55, 0.9, tt));
    });
  }

  /* ------------------------------------------------------------ exterior: a chase view from behind */
  const tctx = trail.getContext("2d")!;
  let trailDrawn = false;
  let jetShown = true;
  let jetAlpha = "";
  function updateJet(p: number, ext: number, t: number) {
    if (!jet || !THREE) return;
    // the kit's stage only renders while it's displayed, so keep it off for the rest of the ride
    const want = warming || p > S.EXTERIOR[0][0] - 0.012;
    if (want !== jetShown) {
      jetShown = want;
      jetEl.style.display = want ? "" : "none";
    }
    const a = smooth(0.12, 0.8, ext);
    const alpha = a.toFixed(3);
    if (alpha !== jetAlpha) jetEl.style.opacity = jetAlpha = alpha;
    if (ext <= 0) {
      if (trailDrawn) {
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.clearRect(0, 0, trail.width, trail.height);
        trailDrawn = false;
      }
      return;
    }
    // Rolls into a steep left bank first, then the nose swings left and it peels off out of frame.
    const raw = S.seg(p, S.JET_EXIT[0], S.JET_EXIT[1]);
    const bank = 76 * S.EASE.inOut(S.clamp(raw / 0.36));
    const turnK = S.EASE.in(S.clamp((raw - 0.2) / 0.8));
    const pull = S.EASE.in(S.clamp((raw - 0.3) / 0.7));
    // camera 12° above its flight path · heading (nose into the screen, turning left) · a little pull · the roll
    qJet
      .setFromAxisAngle(AX, 12 * RAD)
      .multiply(qTmp.setFromAxisAngle(AY, (-90 + 52 * turnK) * RAD))
      .multiply(qTmp.setFromAxisAngle(AZ, -7 * turnK * RAD))
      .multiply(qTmp.setFromAxisAngle(AX, bank * RAD));
    eul.setFromQuaternion(qJet, "XYZ");
    const bob = reduced ? 0 : 1;
    const x = 0.5 - 1.05 * pull + Math.sin(t * 0.7) * 0.003 * bob;
    const y = 0.58 - 0.17 * pull + Math.sin(t * 0.9) * 0.003 * bob;
    const size = S.lerp(2.2, 0.9, smooth(0.1, 1, ext)) * S.lerp(1, 0.42, pull); // dolly back from just behind the tail
    jet.set({ x, y, size, rotation: [eul.x / RAD, eul.y / RAD, eul.z / RAD] });
    drawContrails(x, y, size, a * (1 - smooth(0.82, 1, raw)), t);
  }

  /**
   * Contrails streaming back from both engines toward the camera. Projected with the same pinhole the kit
   * uses for the jet (and this frame's pose), so they stay glued to the nozzles; a straight line in 3D is a
   * straight line on screen, so each trail is one tapered polygon with a gradient along it.
   */
  function drawContrails(x: number, y: number, size: number, alpha: number, t: number) {
    const dpr = trail.width / W;
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.clearRect(0, 0, W, H);
    trailDrawn = true;
    const anchors = jet?.anchorsLocal;
    if (alpha < 0.01 || !anchors) return;
    const f = H / 2 / KIT_TAN;
    const d = Math.max(1.15, H / (KIT_TAN * Math.max(1, size * Math.min(W, H))));
    const ox = x * W;
    const oy = y * H;
    for (const name of ENGINES) {
      const e = anchors[name];
      if (!e) continue;
      const pts: { x: number; y: number; w: number; a: number }[] = [];
      for (let i = 0; i < 52; i++) {
        const s = 0.05 * (Math.pow(1.12, i) - 1); // denser near the nozzle
        v3.set(e[0] + 0.36 + s, e[1], e[2]).applyQuaternion(qJet);
        const depth = d - v3.z;
        if (depth < 0.08 * d) break;
        const px = ox + (f * v3.x) / depth;
        const py = oy - (f * v3.y) / depth;
        const w = Math.min(60, (f * (0.0045 + 0.007 * s)) / depth);
        const k = smooth(0.04, 0.4, s) * (1 - smooth(0.7, 2.8, s)) * (1 - smooth(10, 40, w));
        pts.push({ x: px, y: py, w, a: k });
        if (Math.abs(px - W / 2) > W * 2 || Math.abs(py - H / 2) > H * 2) break;
      }
      if (pts.length < 3) continue;
      const p0 = pts[0];
      const pn = pts[pts.length - 1];
      const len = Math.hypot(pn.x - p0.x, pn.y - p0.y);
      if (len < 2) continue;
      const nx = -(pn.y - p0.y) / len;
      const ny = (pn.x - p0.x) / len;
      for (const [wk, ak] of [
        [3.2, 0.09],
        [1, 0.55],
      ] as const) {
        const g = tctx.createLinearGradient(p0.x, p0.y, pn.x, pn.y);
        const step = Math.max(1, Math.floor(pts.length / 14));
        for (let i = 0; i < pts.length; i += step) {
          const q = pts[i];
          g.addColorStop(S.clamp(Math.hypot(q.x - p0.x, q.y - p0.y) / len), `rgba(243,244,242,${(q.a * ak * alpha).toFixed(3)})`);
        }
        g.addColorStop(1, `rgba(243,244,242,${(pn.a * ak * alpha).toFixed(3)})`);
        tctx.fillStyle = g;
        tctx.beginPath();
        pts.forEach((q, i) => (i ? tctx.lineTo(q.x + nx * q.w * wk, q.y + ny * q.w * wk) : tctx.moveTo(q.x + nx * q.w * wk, q.y + ny * q.w * wk)));
        for (let i = pts.length - 1; i >= 0; i--) tctx.lineTo(pts[i].x - nx * pts[i].w * wk, pts[i].y - ny * pts[i].w * wk);
        tctx.closePath();
        tctx.fill();
      }
    }
    // anti-collision strobes: a white double flash on each wingtip
    if (reduced) return;
    const ph = (t % 1.3) / 1.3;
    const flashK = Math.max(1 - Math.abs(ph - 0.03) / 0.03, 1 - Math.abs(ph - 0.15) / 0.03, 0);
    if (flashK <= 0) return;
    for (const name of ["wingtipL", "wingtipR"]) {
      const e = anchors[name];
      if (!e) continue;
      v3.set(e[0], e[1], e[2]).applyQuaternion(qJet);
      const depth = d - v3.z;
      if (depth <= 0.05) continue;
      const px = ox + (f * v3.x) / depth;
      const py = oy - (f * v3.y) / depth;
      const r = Math.max(10, (f * 0.07) / depth);
      const g = tctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(255,255,255,${(0.95 * flashK * alpha).toFixed(3)})`);
      g.addColorStop(0.18, `rgba(255,255,255,${(0.5 * flashK * alpha).toFixed(3)})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      tctx.fillStyle = g;
      tctx.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }

  /* ------------------------------------------------------------ popups + leader line */
  function updatePopups(p: number) {
    let leaderOn = false;
    // cards pin next to their world point only where there's room; elsewhere they keep their CSS spot
    const pinOK = W >= 900 && H >= 560 && !portrait && !!camera;
    for (const pop of pops) {
      const el = pop.el;
      if (!el) continue;
      const on = p >= pop.d.p0 && p < pop.d.p1;
      if (on !== pop.on) {
        pop.on = on;
        el.classList.toggle("on", on);
        el.toggleAttribute("inert", !on); // hidden cards keep their links out of the tab order
      }
      if (!pop.d.anchor) continue;
      if (!pinOK) {
        if (el.hasAttribute("data-pinned")) {
          el.style.transform = "";
          el.removeAttribute("data-pinned");
        }
        continue;
      }
      if (!on) continue; // fading out: stay where it was
      const named = pop.d.anchor.name ? world?.anchors[pop.d.anchor.name] : undefined;
      const o = S.ZONE_OFFSET[pop.d.anchor.zone];
      const at = pop.d.anchor.at;
      if (named) v3.set(named[0], named[1], named[2]).project(camera!);
      else v3.set(o[0] + at[0], o[1] + at[1], o[2] + at[2]).project(camera!);
      if (v3.z > 1 || Math.abs(v3.x) > 1.05 || Math.abs(v3.y) > 1.05) continue;
      const ax = (v3.x * 0.5 + 0.5) * W;
      const ay = (0.5 - v3.y * 0.5) * H;
      const cw = el.offsetWidth;
      const chh = el.offsetHeight;
      const margin = Math.max(40, W * 0.06);
      const toRight = ax < W * 0.5;
      const cx = S.clamp(toRight ? Math.max(ax + 110, W - cw - margin) : Math.min(ax - 110 - cw, margin), 16, W - cw - 16);
      const cy = S.clamp(Math.min(ay - chh - 70, H * 0.12), 84, Math.max(84, H - chh - 96));
      el.style.transform = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0)`;
      el.setAttribute("data-pinned", "");
      const ex = toRight ? cx : cx + cw;
      const ey = Math.min(cy + chh * 0.5, Math.max(cy + 28, ay));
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
    removeEventListener("wheel", onInput);
    removeEventListener("touchstart", onInput);
    removeEventListener("keydown", onInput);
    removeEventListener("resize", onResize);
    autoBtn?.removeEventListener("click", onAuto);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    jet?.destroy();
    world?.dispose();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss(); // hand the GL context back now, not whenever GC gets to it
    }
    cockpits.innerHTML = "";
  };
}
