import { useEffect, useRef, useState, type ReactNode } from "react";
import { DeviceFigure, DropoffFigure, ExplodedFigure } from "../components/Figures";
import { HeroScene, type HeroDevice } from "../components/HeroScene";
import { Button, Logo, Segmented } from "../components/ui";
import { FATE, type Fate } from "../teardown";
import "./landing.css";

// Where the hero device rests: fully separated, with most parts already sorted.
const OPEN = 0.62;

/** The hero device: assembled on load, then it comes apart once and stays open. */
function Bench() {
  const progress = useRef(0.1);
  const [device, setDevice] = useState<HeroDevice>("phone");

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { progress.current = OPEN; return; }
    let raf = 0;
    const t0 = performance.now() + 500;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / 2600));
      progress.current = 0.1 + (OPEN - 0.1) * (1 - (1 - k) ** 3);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="landing-bench">
      <div className="relative min-h-0 flex-1"><HeroScene progress={progress} device={device} /></div>
      <div className="landing-bench-foot">
        <p className="m-0 text-[12px] text-muted">Illustration. Your teardown is built from your own photo.</p>
        <Segmented value={device} onChange={setDevice} options={[{ value: "phone", label: "Phone" }, { value: "mouse", label: "Mouse" }]} />
      </div>
    </div>
  );
}

const STEPS: { fig: ReactNode; t: string; d: string }[] = [
  { fig: <DeviceFigure />, t: "Photograph it", d: "Take or upload one photo of an old phone, mouse, router or other device. Gemini names the model and gives its real dimensions in mm." },
  { fig: <ExplodedFigure />, t: "Take it apart in 3D", d: "The device opens into its parts, placed where your photo shows them. Rotate it, pull the layers apart and select any part." },
  { fig: <DropoffFigure />, t: "Send each part on", d: "Every part is marked reuse, recycle or hazardous, and the map lists electronics drop-offs around Oakville with hours and directions." },
];

const FATE_DETAIL: Record<Fate, string> = {
  reuse: "Parts that often still work on their own, such as screens, cameras, speakers, switches, motors and cables. Each comes with a way to test it and an idea for using it.",
  recycle: "Parts with no practical second use that still hold copper, gold and aluminium. A certified e-waste drop-off recovers the metals.",
  hazardous: "Batteries and similar parts that must never go in the household garbage. The result says how to handle them and which depot takes them.",
};

const FACTS = [
  { t: "The device and its size", d: "Model name plus width, height and depth in mm." },
  { t: "A part-by-part list", d: "What each part is made of and why it got its fate." },
  { t: "A model you can handle", d: "Orbit, explode and isolate parts in the browser." },
  { t: "A place to take it", d: "Drop-off locations from Recycle My Electronics and Halton Region." },
];

export function Landing() {
  return (
    <div className="landing min-h-screen">
      <header className="landing-head">
        <div className="landing-wrap flex h-14 items-center justify-between gap-3">
          <Logo />
          <nav className="landing-nav flex items-center gap-1" aria-label="Page">
            <a href="#how" className="landing-link max-md:!hidden" onClick={jump("how")}>How it works</a>
            <a href="#get" className="landing-link max-md:!hidden" onClick={jump("get")}>What you get</a>
            <a href="#/app/place" className="landing-link max-[420px]:!hidden">Drop-off map</a>
            <Button size="sm" href="#/app/scan" className="ml-2">Open the app</Button>
          </nav>
        </div>
      </header>

      <main>
        <section className="landing-wrap grid grid-cols-[minmax(0,1fr)] items-center gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12 lg:py-16">
          <div className="fade-up">
            <h1 className="landing-h1">See what is inside before you throw it out.</h1>
            <p className="landing-lede mt-6 max-w-[46ch] text-balance">
              One photo becomes a 3D teardown with a fate for every part.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button size="lg" href="#/app/scan" arrow>Scan a device</Button>
              <Button size="lg" variant="secondary" href="#/app/scan?sample=phone">Try a sample</Button>
            </div>
          </div>
          <Bench />
        </section>

        <section id="how" className="landing-wrap scroll-mt-14 py-12 lg:py-16">
          <h2 className="landing-h2 max-w-[20ch]">Three steps, one photo.</h2>
          <ol className="landing-steps m-0 mt-8 list-none p-0">
            {STEPS.map((s, i) => (
              <li key={s.t} className="landing-step">
                <div className="landing-step-fig">{s.fig}</div>
                <div className="landing-step-body">
                  <span className="landing-step-n num">{i + 1}</span>
                  <h3 className="m-0 text-[19px] font-semibold tracking-[-0.01em]">{s.t}</h3>
                  <p className="m-0 text-[15px] leading-relaxed text-muted">{s.d}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="get" className="landing-wrap scroll-mt-14 py-12 lg:py-16">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-12">
            <div>
              <h2 className="landing-h2 max-w-[16ch]">Every part gets one of three fates.</h2>
              <p className="landing-lede mt-4 max-w-[44ch]">The colours mean the same thing on the model, in the parts list and in the summary.</p>
            </div>
            <div className="landing-fates">
              {(Object.keys(FATE) as Fate[]).map((f) => (
                <div key={f} className="landing-fate">
                  <div className="landing-fate-name" style={{ "--c": FATE[f].color } as React.CSSProperties}><i />{FATE[f].label}</div>
                  <p className="m-0 text-[15px] leading-relaxed text-muted">{FATE_DETAIL[f]}</p>
                </div>
              ))}
            </div>
          </div>
          <ul className="landing-facts m-0 mt-12 list-none p-0">
            {FACTS.map((x) => <li key={x.t}><b>{x.t}</b>{x.d}</li>)}
          </ul>
        </section>

        <section className="landing-wrap py-12 lg:py-16">
          <div className="flex flex-wrap items-center justify-between gap-6 rounded-[20px] border border-line bg-well p-6 sm:p-8">
            <div>
              <h2 className="landing-h2">Got a drawer of old electronics?</h2>
              <p className="landing-lede mt-2">Start with one device and one photo.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" href="#/app/scan" arrow>Scan a device</Button>
              <Button size="lg" variant="secondary" href="#/app/place">See drop-offs</Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-wrap">
        <div className="landing-foot flex flex-wrap justify-between gap-x-8 gap-y-2">
          <p className="m-0 max-w-[60ch]">ReCircuit was built at Hack the Ridge 2026. Parts and dimensions come from Gemini and are estimates; check a part before you rely on it.</p>
          <p className="m-0">Drop-off data from Recycle My Electronics and Halton Region. Map data from OpenStreetMap.</p>
        </div>
      </footer>
    </div>
  );
}

// The app uses a hash router, so in-page anchors scroll by hand instead of changing the hash.
function jump(id: string) {
  return (e: React.MouseEvent) => {
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  };
}
