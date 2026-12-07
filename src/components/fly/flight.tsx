"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { CHAPTERS, POPUPS } from "./story";

const place = (id: string) => POPUPS.find((p) => p.id === id)?.place ?? "left";

function Pop({ id, chip, children }: { id: string; chip?: boolean; children: React.ReactNode }) {
  return (
    // inert until the engine shows it, so hidden cards keep their links out of the tab order
    <section className={`pop${chip ? " pop-chip" : ""}`} data-pop={id} data-place={place(id)} inert>
      <div className="pop-card">{children}</div>
    </section>
  );
}

/** londonzade.com/fly — a scroll-driven flight through London's career. The engine is loaded client-side. */
export function Flight() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    document.documentElement.classList.add("fly-doc");
    import("./engine")
      .then(({ startFlight }) => {
        if (!cancelled && ref.current) stop = startFlight(ref.current);
      })
      .catch(() => ref.current?.classList.add("fly-failed"));
    return () => {
      cancelled = true;
      stop?.();
      document.documentElement.classList.remove("fly-doc");
    };
  }, []);

  return (
    <div className="fly" ref={ref}>
      <div className="fly-track" aria-hidden="true" />
      <div className="fly-stage">
        <canvas className="fly-world" aria-hidden="true" />
        <div className="fly-mist" aria-hidden="true" />
        <div className="fly-jet" aria-hidden="true" />
        <canvas className="fly-trail" aria-hidden="true" />
        <div className="fly-cockpits" aria-hidden="true" />
        <div className="fly-beam" aria-hidden="true">
          <i />
        </div>
        <canvas className="fly-sparks" aria-hidden="true" />
        <div className="fly-xf" aria-hidden="true">
          <b />
          <span />
        </div>
        <div className="fly-flash" aria-hidden="true" />
        <div className="fly-black" aria-hidden="true" />
        <svg className="fly-leader" aria-hidden="true">
          <line />
          <g>
            <rect x={-12} y={-12} width={24} height={24} />
            <circle r={3.6} />
          </g>
        </svg>

        <div className="fly-pops">
          <Pop id="intro">
            <p className="pop-k">
              <span className="node" aria-hidden="true" />
              London Zade · The flight
            </p>
            <h1>
              From the flight line <span className="soft">to the flight deck.</span>
            </h1>
            <p>Five airplanes, one career. Scroll to taxi.</p>
          </Pop>

          <Pop id="kjax" chip>
            <span className="node" aria-hidden="true" />
            <b>KJAX</b> Jacksonville International · Taxiway B
          </Pop>

          <Pop id="fw125">
            <p className="pop-k">
              <span className="node" aria-hidden="true" />
              U.S. Air Force · Florida Air National Guard
            </p>
            <h2>125th Fighter Wing</h2>
            <div className="pop-m">
              <span>Crew Chief</span>
              <span>2020–2026</span>
            </div>
            <p>Six years on the flight line at Jacksonville — launching, recovering and wrenching on fighter jets. It&apos;s where I learned what it takes to keep an aircraft ready to fly.</p>
          </Pop>

          <Pop id="takeoff" chip>
            <span className="node" aria-hidden="true" />
            <b>Runway 8</b> Cleared for takeoff
          </Pop>

          <Pop id="amelia">
            <p className="pop-k">
              <span className="node" aria-hidden="true" />
              Skydive Amelia · Fernandina Beach
            </p>
            <h2>Jump pilot</h2>
            <div className="pop-m">
              <span>Cessna 182</span>
              <span>2023</span>
            </div>
            <p>Hauling jumpers to 13,500 ft over Amelia Island. Door up, green light — they&apos;re gone.</p>
          </Pop>

          <Pop id="zade">
            <p className="pop-k">
              <span className="node" aria-hidden="true" />
              ZADE Aviation LLC · Founder
            </p>
            <h2>ZADE Aviation</h2>
            <div className="pop-m">
              <span>Ferry flights</span>
              <span>Repositioning</span>
              <span>Contract pilot</span>
              <span>2024–Now</span>
            </div>
            <p>Contract pilot services and repo flights for owners who need their airplane delivered — fresh out of maintenance, or to its new home.</p>
          </Pop>

          <Pop id="wheelsup" chip>
            <span className="node" aria-hidden="true" />
            <b>Wheels Up</b> First Officer · Beechjet 400A · 2024
          </Pop>

          <Pop id="furlough">
            <p className="pop-k">
              <span className="node node-warn" aria-hidden="true" />
              Wheels Up · 2024
            </p>
            <h2>The Furlough</h2>
            <p>
              Signed off IOE in two weeks. The next week, about half the pilots were cut — me included. I gave myself thirty seconds, had a new résumé by 10:20, and started ZADE
              Aviation to keep flying.
            </p>
            <Link className="pop-go" href="/blog/the-furlough">
              Read the story →
            </Link>
          </Pop>

          <Pop id="slate">
            <p className="pop-k">
              <span className="node" aria-hidden="true" />
              Slate Aviation
            </p>
            <h2>First Officer</h2>
            <div className="pop-m">
              <span>Challenger 850</span>
              <span>2025–Now</span>
            </div>
            <p>Bigger jet, better crew. Flying the Challenger 850 from the right seat.</p>
            <a className="pop-go" href="https://www.flyslate.com/" target="_blank" rel="noopener noreferrer">
              flyslate.com ↗
            </a>
          </Pop>

          <Pop id="end">
            <Link className="end-link" href="/">
              <span className="end-url">londonzade.com</span>
              <span className="end-arrow" aria-hidden="true">
                ↓
              </span>
              <span className="end-cap">
                <span className="by-mouse">Click</span>
                <span className="by-touch">Tap</span>
                {" "}to see London&apos;s personal bio
              </span>
            </Link>
          </Pop>
        </div>

        <header className="fly-hud">
          <Link href="/" className="fly-brand">
            <span className="node" aria-hidden="true" />
            London Zade
          </Link>
          <div className="fly-rail" aria-hidden="true">
            {CHAPTERS.map((c) => (
              <span key={c.id} data-chapter={c.id}>
                {c.label}
                <i aria-hidden="true" />
              </span>
            ))}
          </div>
          <div className="fly-ctl">
            <button type="button" data-autopilot aria-pressed="false">
              <span aria-hidden="true">▶</span> Autopilot
            </button>
            <Link href="/">Exit</Link>
          </div>
        </header>

        <footer className="fly-foot">
          <div className="fly-ac">
            <span data-hud="aircraft">Cessna 172 Skyhawk</span>
            <small data-hud="tail">N172LZ</small>
          </div>
          <div className="fly-hint" aria-hidden="true">
            Scroll to taxi
            <i />
          </div>
          <dl className="fly-data">
            <div>
              <dt>ALT</dt>
              <dd data-hud="alt">30 ft</dd>
            </div>
            <div>
              <dt>IAS</dt>
              <dd data-hud="ias">0 kt</dd>
            </div>
            <div>
              <dt>HDG</dt>
              <dd data-hud="hdg">360</dd>
            </div>
          </dl>
        </footer>
        <div className="fly-loading" aria-hidden="true">
          <span className="node" />
          Preflight
        </div>
        {/* shown only if the engine never starts (failed download, very old browser): no JS needed */}
        <p className="fly-stall">
          The flight didn&apos;t load. <a href="/fly">Try again</a> · <Link href="/">londonzade.com</Link>
        </p>
      </div>
    </div>
  );
}
