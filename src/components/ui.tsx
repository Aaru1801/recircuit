import { Fragment, type ReactNode } from "react";

/* Buttons, adapted from Conduit: solid near-white primary with an inner highlight and one shine sweep,
   hairline secondary, text-only ghost. */
type Variant = "primary" | "secondary" | "ghost";
const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-lg font-medium transition-all duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";
const SIZES = { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-[14px]", lg: "h-12 px-5 text-[15px]" };
const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-ink text-shell shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_1px_2px_rgb(0_0_0/0.4)] hover:bg-white hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_8px_30px_-8px_rgb(217_140_95/0.5)]",
  secondary: "bg-raise text-text ring-1 ring-inset ring-text/12 hover:bg-[#1a1a1d] hover:ring-text/20",
  ghost: "text-text/70 hover:bg-text/[0.06] hover:text-text",
};

export function Arrow() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
    </svg>
  );
}

export function Button({
  variant = "primary", size = "md", href, onClick, children, arrow, className = "", disabled, download,
}: {
  variant?: Variant; size?: keyof typeof SIZES; href?: string; onClick?: () => void; children: ReactNode;
  arrow?: boolean; className?: string; disabled?: boolean; download?: string;
}) {
  const cls = `${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${className}`;
  const inner = (
    <>
      {variant === "primary" && (
        <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/50 opacity-0 blur-md transition-all duration-700 group-hover:left-[120%] group-hover:opacity-100" />
      )}
      <span className="relative inline-flex items-center gap-2">
        {children}
        {arrow && <Arrow />}
      </span>
    </>
  );
  if (href && !disabled) return <a href={href} className={cls} onClick={onClick} download={download}>{inner}</a>;
  return <button type="button" className={cls} onClick={onClick} disabled={disabled}>{inner}</button>;
}

/** The logo: a single trace with a bend, ending in a copper via. */
export function Logo({ small }: { small?: boolean }) {
  return (
    <a href="#/" className="inline-flex items-center gap-2">
      <svg viewBox="0 0 24 24" className={small ? "h-5 w-5" : "h-6 w-6"} fill="none">
        <circle cx="3.5" cy="17" r="2.2" stroke="currentColor" strokeWidth="1.6" className="text-text/70" />
        <path d="M5.7 17H10l5-10h3.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="text-text/70" />
        <circle cx="20.5" cy="7" r="2.4" className="fill-cu" />
      </svg>
      <span className="text-[16px] font-semibold tracking-tight">ReCircuit</span>
    </a>
  );
}

/** The quirk: the flow is a copper trace. Each step is a via; finished trace turns copper. */
export const FLOW = [
  { id: "scan", label: "Scan & identify" },
  { id: "place", label: "Drop off" },
];

export function Trace({ active }: { active: string }) {
  const idx = FLOW.findIndex((f) => f.id === active);
  return (
    <nav className="flex items-center gap-1 rounded-full bg-text/[0.05] p-1 ring-1 ring-inset ring-text/[0.08]" aria-label="Steps">
      {FLOW.map((f, i) => {
        const on = i === idx, done = i < idx;
        return (
          <Fragment key={f.id}>
            {i > 0 && <span className={`hidden h-px w-4 sm:block ${i <= idx ? "bg-cu/70" : "bg-text/15"}`} />}
            <a href={`#/app/${f.id}`} aria-current={on ? "step" : undefined}
              className={`flex h-8 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-[13px] transition-all duration-300 ${on ? "bg-raise text-text shadow-[0_1px_2px_rgb(0_0_0/.6),inset_0_1px_0_rgb(255_255_255/.06)] ring-1 ring-inset ring-text/10" : "text-text/60 hover:text-text"}`}>
              <span className={`grid h-5 w-5 place-items-center rounded-full font-mono text-[10px] transition-colors ${on ? "bg-cu text-shell" : done ? "bg-cu/20 text-cu" : "bg-text/10 text-text/60"}`}>
                {done ? <Icon name="check" className="h-3 w-3" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{f.label}</span>
            </a>
          </Fragment>
        );
      })}
    </nav>
  );
}

const ICONS = {
  camera: "M2.5 5.5h2.2l1.2-1.8h4.2l1.2 1.8h2.2v7.3h-11zM8 11.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z",
  upload: "M8 10.5V3m0 0L5 6m3-3 3 3M3 10v2.5h10V10",
  check: "M3.5 8.5 6.5 11.5 12.5 4.5",
  chevron: "M6 4l4 4-4 4",
  phone: "M5 1.8h6v12.4H5zM7.2 12.2h1.6",
  mouse: "M8 1.8a4 4 0 0 1 4 4v4.4a4 4 0 0 1-8 0V5.8a4 4 0 0 1 4-4zM8 1.8v3.6",
  pin: "M8 14.2s4.5-4.1 4.5-7.4a4.5 4.5 0 0 0-9 0c0 3.3 4.5 7.4 4.5 7.4zM8 8.3a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  scan: "M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3M5 8h6",
  close: "M4 4l8 8M12 4l-8 8",
  info: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.2v3.6M8 5.2v.1",
  warn: "M8 2.2 14.3 13H1.7zM8 6.5v3M8 11.3v.1",
} as const;

export function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="relative grid rounded-lg bg-text/[0.06] p-[3px]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span
        className="absolute bottom-[3px] left-[3px] top-[3px] rounded-md bg-raise shadow-[0_1px_2px_rgb(0_0_0/0.6),inset_0_1px_0_rgb(255_255_255/0.05)] transition-transform duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${idx * 100}%)` }}
      />
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`relative z-10 whitespace-nowrap px-3 py-1.5 text-[13px] transition-colors ${o.value === value ? "font-medium text-text" : "text-text/50 hover:text-text"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="group flex items-center gap-3 text-left">
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-300 ${on ? "bg-cu" : "bg-text/15"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ink shadow transition-transform duration-300 ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </span>
      <span>
        <span className="block text-[14px]">{label}</span>
        {hint && <span className="block text-[12px] text-text/45">{hint}</span>}
      </span>
    </button>
  );
}

export function Dots({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span className="inline-flex gap-1" title={`${n} of ${of}`}>
      {Array.from({ length: of }).map((_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < n ? "bg-text" : "bg-text/15"}`} />)}
    </span>
  );
}

/** Page header: eyebrow, one serif line, one plain sentence. */
export function PageHead({ eyebrow, title, sub, aside }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-6">
      <div>
        {eyebrow && (
          <div className="mb-3 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-cu">
            <span className="h-px w-6 bg-cu/60" />{eyebrow}
          </div>
        )}
        <h1 className="max-w-3xl font-display text-[40px] leading-[1.02] tracking-tight md:text-[54px]">{title}</h1>
        {sub && <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-text/65">{sub}</p>}
      </div>
      {aside}
    </div>
  );
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[12px] text-text/45 ${className}`}>{children}</span>;
}
