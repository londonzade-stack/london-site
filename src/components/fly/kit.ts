import type * as ThreeNS from "three";

export type Three = typeof ThreeNS;

/** The bits of the TechBio kit (public/techbio-kit.js) that /fly uses. */
export interface JetLayer {
  ready: boolean;
  set: (o: Record<string, unknown>) => JetLayer;
  anchor: (name: string | [number, number, number], offset?: [number, number]) => () => { x: number; y: number; alpha?: number } | null;
  anchorsLocal?: Record<string, [number, number, number]>;
  destroy: () => void;
}
export interface FlyKit {
  ready: Promise<Three>;
  reducedMotion: boolean;
  wireframe: (el: Element, o: Record<string, unknown>) => JetLayer;
}

let kitPromise: Promise<{ kit: FlyKit; THREE: Three }> | null = null;

/**
 * Loads the site's self-hosted visual kit and, through it, the single self-hosted copy of three.js r160
 * (the homepage uses the same files, so they're shared from cache).
 */
export function loadKit(): Promise<{ kit: FlyKit; THREE: Three }> {
  if (!kitPromise) {
    kitPromise = new Promise<FlyKit>((resolve, reject) => {
      const existing = window.TechBio as unknown as FlyKit | undefined;
      if (existing) return resolve(existing);
      window.TECHBIO_THREE_URL = "/vendor/three-0.160.0.module.min.js";
      const s = document.createElement("script");
      s.src = "/techbio-kit.js";
      s.async = true;
      s.onload = () => (window.TechBio ? resolve(window.TechBio as unknown as FlyKit) : reject(new Error("kit missing")));
      s.onerror = () => reject(new Error("kit failed to load"));
      document.head.appendChild(s);
    })
      .then(async (kit) => ({ kit, THREE: await kit.ready }))
      .catch((e) => {
        kitPromise = null;
        throw e;
      });
  }
  return kitPromise;
}
