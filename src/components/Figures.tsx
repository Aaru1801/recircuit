import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Phone } from "@lucasmarkes/hairline/react";

/* Isometric line figures that answer the pointer. ExplodedFigure is a Hairline figure; the other two are
   drawn here in the same manner. Contract (pages import these): three components,
   each takes { className } and fills its container's width at a fixed 5:4 ratio; strokes use
   currentColor, the one accent is --color-cu. Plates are filled so they hide what is behind them:
   on a surface other than the page background, set --figure-plate to that surface's colour. */
type P = { className?: string };
type Pt = [number, number];

const PLATE = "var(--figure-plate, var(--color-shell, #171717))";
const ACCENT = "var(--color-cu, #f0743e)";
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** How near the pointer is (near: 0 away, 1 on the figure) and where from (dx, dy: -1..1), eased. */
function useAnswer() {
  const ref = useRef<SVGSVGElement>(null);
  const [s, setS] = useState({ near: 0, dx: 0, dy: 0 });
  useEffect(() => {
    const el = ref.current;
    // Reduced motion: the figure stays in its rest pose and listens to nothing.
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cur = { near: 0, dx: 0, dy: 0 };
    const to = { near: 0, dx: 0, dy: 0 };
    let raf = 0;
    const tick = () => {
      raf = 0;
      let moving = false;
      for (const k of ["near", "dx", "dy"] as const) {
        const d = to[k] - cur[k];
        if (Math.abs(d) > 0.002) { cur[k] += d * 0.14; moving = true; } else cur[k] = to[k];
      }
      setS({ ...cur });
      if (moving) raf = requestAnimationFrame(tick);
    };
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const x = (e.clientX - (r.left + r.width / 2)) / r.width;
      const y = (e.clientY - (r.top + r.height / 2)) / r.width;
      to.near = clamp((1.3 - Math.hypot(x, y)) / 0.9);
      to.dx = clamp(x * 2, -1, 1);
      to.dy = clamp(y * 2, -1, 1);
      wake();
    };
    const leave = () => { to.near = 0; to.dx = 0; to.dy = 0; wake(); };
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(raf);
    };
  }, []);
  return [ref, s] as const;
}

// World (x right-down, y left-down, z up) to the page, around (ox, oy).
const iso = (ox: number, oy: number) => (x: number, y: number, z: number): Pt => [ox + (x - y) * 0.866, oy + (x + y) * 0.5 - z];
const path = (pts: Pt[], close = true) => "M" + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("L") + (close ? "Z" : "");

/** A box seen from above: its silhouette (a plate) and the three creases that meet at the near top corner. */
function box(pr: (x: number, y: number, z: number) => Pt, x0: number, y0: number, x1: number, y1: number, h: number, z: (x: number, y: number) => number) {
  const t = (x: number, y: number) => pr(x, y, z(x, y) + h);
  const b = (x: number, y: number) => pr(x, y, z(x, y));
  return {
    sil: path([t(x0, y0), t(x1, y0), b(x1, y0), b(x1, y1), b(x0, y1), t(x0, y1)]),
    crease: path([t(x1, y0), t(x1, y1), t(x0, y1)], false) + path([t(x1, y1), b(x1, y1)], false),
  };
}

function Frame({ className = "", svgRef, children }: P & { svgRef: React.Ref<SVGSVGElement>; children: ReactNode }) {
  return (
    <svg ref={svgRef} viewBox="0 0 250 200" className={`block aspect-[5/4] h-auto w-full ${className}`} fill="none" stroke="currentColor" strokeWidth={1} strokeLinejoin="round" strokeLinecap="round" aria-hidden focusable="false">
      {/* Strokes keep one width at any size, as Hairline's do. */}
      <g className="[&_*]:[vector-effect:non-scaling-stroke]">{children}</g>
    </svg>
  );
}

/** A phone lying flat that lifts off its shadow and tips its face toward the pointer. */
export function DeviceFigure({ className }: P) {
  const [ref, { near, dx, dy }] = useAnswer();
  const pr = iso(125, 108);
  // The pointer's direction on the page, turned into the ground plane; the near side dips.
  const tip = (x: number, y: number) => 5 + near * 16 - (x * (dx + dy) + y * (dy - dx)) * 0.05 * near;
  const body = box(pr, -34, -64, 34, 64, 7, tip);
  const top = (x: number, y: number) => pr(x, y, tip(x, y) + 7);
  return (
    <Frame className={className} svgRef={ref}>
      <path d={path([pr(-34, -64, 0), pr(34, -64, 0), pr(34, 64, 0), pr(-34, 64, 0)])} strokeOpacity={0.35} strokeDasharray="2 4" />
      <path d={body.sil} fill={PLATE} strokeOpacity={0.75} />
      <path d={body.crease} />
      <path d={path([top(-28, -58), top(28, -58), top(28, 58), top(-28, 58)])} strokeOpacity={0.4} />
      <path d={path([top(-9, -52), top(9, -52)], false)} strokeOpacity={0.4} />
      {/* The one accent: a plus on the screen, where the photo goes. */}
      <path d={path([top(-11, 0), top(11, 0)], false) + path([top(0, -11), top(0, 11)], false)} stroke={ACCENT} strokeWidth={1.4} />
    </Frame>
  );
}

// Hairline's plates are filled, so its plate colour must be the surface the figure sits on.
const HAIRLINE = { "--hairline-plate": PLATE, "--hairline-hi": "var(--color-text, #ececec)", "--hairline-edge": "var(--color-muted, #a1a1aa)" } as CSSProperties;

/** Hairline's own phone in layers (glass, board, battery, shell): moving across it opens the gap, moving down picks a layer. */
export function ExplodedFigure({ className }: P) {
  return <Phone className={className} style={HAIRLINE} theme="dark" intensity={0.7} play label="A phone opened into its layers" />;
}

/** A collection crate; the device above it drops in as the pointer comes near. */
export function DropoffFigure({ className }: P) {
  const [ref, { near }] = useAnswer();
  const pr = iso(125, 128);
  const a = 46, h = 52;
  const drop = 80 - near * 46;
  const device = box(pr, -15, -27, 15, 27, 5, () => drop);
  const slot = (x0: number, y0: number, x1: number, y1: number) => path([pr(x0, y0, 36), pr(x1, y1, 36), pr(x1, y1, 41), pr(x0, y0, 41)]);
  return (
    <Frame className={className} svgRef={ref}>
      {/* Inside of the crate: floor and the two far walls. */}
      <path d={path([pr(-a, -a, h), pr(a, -a, h), pr(a, a, h), pr(-a, a, h)])} fill={PLATE} strokeOpacity={0.75} />
      <path d={path([pr(-a, a, 0), pr(-a, -a, 0), pr(a, -a, 0)], false) + path([pr(-a, -a, 0), pr(-a, -a, h)], false)} strokeOpacity={0.4} />
      <path d={device.sil} fill={PLATE} stroke={ACCENT} />
      <path d={device.crease} stroke={ACCENT} />
      {/* The two near walls go on last, so the device sinks behind them. */}
      <path d={path([pr(a, -a, h), pr(a, a, h), pr(a, a, 0), pr(a, -a, 0)])} fill={PLATE} strokeOpacity={0.75} />
      <path d={path([pr(-a, a, h), pr(a, a, h), pr(a, a, 0), pr(-a, a, 0)])} fill={PLATE} strokeOpacity={0.75} />
      <path d={path([pr(a, -a, h), pr(a, a, h), pr(-a, a, h)], false) + path([pr(a, a, h), pr(a, a, 0)], false)} />
      <path d={slot(a, -13, a, 13) + slot(-13, a, 13, a)} strokeOpacity={0.4} />
    </Frame>
  );
}
