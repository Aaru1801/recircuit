import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircuitBg } from "../components/CircuitBg";
import { DropoffMap } from "../components/DropoffMap";
import { HeroScene, type HeroDevice } from "../components/HeroScene";
import { Button, Logo, Segmented } from "../components/ui";

function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setShown(true), io.disconnect()), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  return (
    <div ref={setEl} className={`transition-all duration-1000 ease-[cubic-bezier(.2,.7,.2,1)] ${shown ? "translate-y-0 opacity-100 blur-0" : "translate-y-10 opacity-0 blur-[3px]"} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

export function Corners() {
  const c = "absolute h-4 w-4 border-text/30";
  return (
    <>
      <span className={`${c} left-3 top-3 border-l border-t`} />
      <span className={`${c} right-3 top-3 border-r border-t`} />
      <span className={`${c} bottom-3 left-3 border-b border-l`} />
      <span className={`${c} bottom-3 right-3 border-b border-r`} />
    </>
  );
}

/** Headline whose words rise in one by one. */
function SplitHead({ lines }: { lines: ReactNode[][] }) {
  let k = 0;
  return (
    <h1 className="font-display text-[54px] leading-[0.95] tracking-tight sm:text-[72px] lg:text-[92px]">
      {lines.map((words, li) => (
        <span key={li} className="block">
          {words.map((w, wi) => (
            <span key={wi} className="inline-block overflow-hidden pb-2 align-bottom">
              <span className="word-in inline-block" style={{ animationDelay: `${120 + k++ * 70}ms` }}>{w}&nbsp;</span>
            </span>
          ))}
        </span>
      ))}
    </h1>
  );
}

const STAGES = [
  { at: 0.16, n: "01", t: "Show it", body: "Point your camera at any old device: a phone, a mouse, a router, a controller." },
  { at: 0.42, n: "02", t: "Identify", body: "Gemini names the device and every part: the ones you can see and the ones almost certainly inside." },
  { at: 0.68, n: "03", t: "Sort", body: "Each part is marked: green to reuse, copper to recycle, amber when it needs careful handling." },
  { at: 0.86, n: "04", t: "Drop off", body: "See exactly where each part goes, with real drop-off locations around Oakville." },
];

function Story() {
  const wrap = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [p, setP] = useState(0);
  const [device, setDevice] = useState<HeroDevice>("phone");

  useEffect(() => {
    const on = () => {
      const r = wrap.current!.getBoundingClientRect();
      const v = Math.min(1, Math.max(0, -r.top / (r.height - window.innerHeight)));
      progress.current = v;
      setP(Math.round(v * 100) / 100);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);

  const stage = STAGES.reduce((acc, s, i) => (p >= s.at ? i : acc), -1);
  const intro = 1 - Math.min(1, Math.max(0, (p - 0.04) / 0.1));

  return (
    <section ref={wrap} className="relative h-[460vh]">
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[70vh] w-[70vh] -translate-x-[10%] -translate-y-1/2 rounded-full bg-cu/[0.10] blur-[120px]" />
        <div className="relative mx-auto grid h-full max-w-[1280px] grid-rows-[auto_minmax(0,1fr)] px-6 pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-1 lg:pt-0">
          {/* left: words */}
          <div className="relative z-10 flex flex-col justify-center">
            <div style={{ opacity: intro, transform: `translateY(${(1 - intro) * -30}px)` }} className={intro < 0.02 ? "pointer-events-none" : ""}>
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-text/10 bg-shell/60 px-3 py-1 text-[12px] text-text/60 backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-cu via-on" /> Built for Oakville first
              </div>
              <SplitHead lines={[["See", "what's", "inside"], [<em key="b" className="text-gradient">before</em>, <em key="y" className="text-gradient">you</em>], [<em key="t" className="text-gradient">toss</em>, <em key="i" className="text-gradient">it.</em>]]} />
              <p className="fade-in mt-6 max-w-md text-[17px] leading-relaxed text-text/60" style={{ animationDelay: "700ms" }}>
                Point your camera at any old device. Gemini identifies it and its parts, and a 3D model shows what to reuse, what to recycle and what's hazardous.
              </p>
              <div className="fade-in mt-8 flex flex-wrap items-center gap-3" style={{ animationDelay: "850ms" }}>
                <Button size="lg" href="#/app/scan" arrow>Scan a device</Button>
                <Button size="lg" variant="secondary" href="#city">Drop-off map</Button>
              </div>
              <div className="fade-in mt-14 hidden items-center gap-3 text-[13px] text-text/45 lg:flex" style={{ animationDelay: "1100ms" }}>
                <span className="relative h-8 w-5 rounded-full border border-text/25"><span className="wheel-dot absolute left-1/2 top-1.5 h-1.5 w-1 -translate-x-1/2 rounded-full bg-cu" /></span>
                Scroll to take it apart
              </div>
            </div>

            {/* stage captions along a copper trace */}
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2" style={{ opacity: 1 - intro }}>
              <div className="relative pl-10">
                <div className="absolute left-[7px] top-2 h-[calc(100%-8px)] w-px bg-text/10" />
                <div className="absolute left-[7px] top-2 w-px bg-cu shadow-[0_0_10px_rgb(217_140_95)] transition-[height] duration-300" style={{ height: `${Math.max(0, Math.min(1, (p - 0.16) / 0.74)) * 100}%` }} />
                {STAGES.map((s, i) => {
                  const on = i === stage;
                  return (
                    <div key={s.n} className="relative py-4">
                      <span className={`absolute -left-[37px] top-[26px] h-3 w-3 rounded-full border transition-all duration-500 ${i <= stage ? "border-cu bg-cu shadow-[0_0_12px_rgb(217_140_95)]" : "border-text/25 bg-shell"}`} />
                      <div className={`transition-all duration-500 ${on ? "opacity-100" : i < stage ? "opacity-35" : "opacity-20"}`}>
                        <div className="font-mono text-[12px] text-cu">{s.n}</div>
                        <div className={`font-display leading-none transition-all duration-500 ${on ? "text-[56px]" : "text-[30px]"}`}>{s.t}</div>
                        <div className={`expand`} data-open={on}><div><p className="max-w-sm pt-3 text-[15px] leading-relaxed text-text/65">{s.body}</p></div></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* right: the device */}
          <div className="relative min-h-0">
            <HeroScene progress={progress} device={device} />
            <div className="absolute bottom-8 left-1/2 z-10 -translate-x-1/2">
              <Segmented value={device} onChange={setDevice} options={[{ value: "phone", label: "Old phone" }, { value: "mouse", label: "Wired mouse" }]} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const LEGEND = [
  { color: "#9cc7a4", t: "Reuse", d: "Parts that still work as-is: screens, cameras, speakers, switches, motors, cables." },
  { color: "#d98c5f", t: "Recycle", d: "No practical reuse, but full of copper, gold and aluminium. A certified e-waste drop-off recovers them." },
  { color: "#e0b25b", t: "Hazardous", d: "Batteries and similar parts that must never go in the garbage. The Halton depot takes them." },
];

export function Landing() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 20);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* living background */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <CircuitBg />
        <div className="orb orb-a" />
        <div className="orb orb-b" />
        <div className="grain" />
      </div>

      <header className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${scrolled ? "border-b border-text/[0.06] bg-shell/70 backdrop-blur-xl" : "border-b border-transparent"}`}>
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between px-6">
          <Logo />
          <nav className="hidden items-center gap-7 text-[14px] text-text/55 md:flex">
            <a href="#how" className="hover:text-text">How it sorts</a>
            <a href="#city" className="hover:text-text">Drop-offs</a>
            <a href="#/app/scan" className="hover:text-text">Open the app</a>
          </nav>
          <Button size="sm" href="#/app/scan" arrow>Scan a device</Button>
        </div>
      </header>

      <main className="relative z-10">
        <Story />

        <section id="how" className="mx-auto max-w-[1280px] px-6 py-24">
          <Reveal>
            <h2 className="max-w-2xl font-display text-[52px] leading-[1] tracking-tight md:text-[64px]">Every part gets <em className="text-gradient">a colour.</em></h2>
          </Reveal>
          <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-text/10 bg-text/10 md:grid-cols-3">
            {LEGEND.map((l, i) => (
              <Reveal key={l.t} delay={i * 100} className="h-full">
                <div className="group h-full bg-shell/80 p-8 backdrop-blur transition-colors hover:bg-[#121215]">
                  <span className="block h-3 w-3 rounded-full transition-transform duration-300 group-hover:scale-150" style={{ background: l.color, boxShadow: `0 0 18px ${l.color}` }} />
                  <div className="mt-6 font-display text-[40px] leading-none" style={{ color: l.color }}>{l.t}</div>
                  <p className="mt-3 text-[14px] leading-relaxed text-text/55">{l.d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="city" className="py-24">
          <div className="mx-auto max-w-[1280px] px-6">
            <Reveal>
              <div className="flex flex-wrap items-end justify-between gap-6">
                <h2 className="max-w-2xl font-display text-[52px] leading-[1] tracking-tight md:text-[64px]">Whatever's left, <em className="text-gradient">drop it off right.</em></h2>
                <p className="max-w-sm text-[15px] text-text/55">Real electronics drop-offs around Oakville, from the official Recycle My Electronics finder and Halton Region. Click a pin for hours and directions.</p>
              </div>
            </Reveal>
          </div>
          <Reveal delay={150} className="mx-auto mt-10 max-w-[1280px] px-6">
            <DropoffMap />
          </Reveal>
        </section>

        <section className="relative overflow-hidden py-32">
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[520px] w-[900px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cu/[0.13] blur-[130px]" />
          <Reveal className="relative mx-auto max-w-[1280px] px-6 text-center">
            <h2 className="mx-auto max-w-3xl font-display text-[60px] leading-[0.98] tracking-tight md:text-[88px]">Got a drawer of <em className="text-gradient">old electronics?</em></h2>
            <p className="mx-auto mt-5 max-w-md text-[16px] text-text/55">Show us one. In under a minute you'll know what's inside and where every part should go.</p>
            <div className="mt-9 flex justify-center gap-3">
              <Button size="lg" href="#/app/scan" arrow>Scan a device</Button>
              <Button size="lg" variant="secondary" href="#/app/place">See drop-off locations</Button>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="relative z-10 border-t border-text/[0.06] bg-shell/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-6 py-6 text-[13px] text-text/40">
          <Logo small />
          <span>Suggested uses and sample requests are labelled as such.</span>
        </div>
      </footer>
    </div>
  );
}
