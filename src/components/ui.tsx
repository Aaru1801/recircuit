import { useId } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

/* Buttons, from Plume (Donna): pill-shaped. Primary is the one copper thing on a screen,
   secondary a hairline pill, ghost bare text. A primary button with an arrow carries it in a round dark badge.
   Focus ring comes from the global :focus-visible rule. */
type Variant = "primary" | "secondary" | "ghost";
const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[.98] disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40";
const SIZES = { sm: "h-9 px-4 text-[13px] max-md:h-11", md: "h-11 px-5 text-[15px]", lg: "h-12 px-[22px] text-[15px]" };
const VARIANTS: Record<Variant, string> = {
  primary: "bg-cu text-shell hover:bg-[#f58a5c] active:bg-[#e2632d]",
  secondary: "border border-line bg-raise text-text hover:border-[#474747] hover:bg-[#2e2e2e] active:bg-line",
  ghost: "text-text/80 hover:bg-raise hover:text-text active:bg-line",
};

export function Arrow({ badge }: { badge?: boolean }) {
  const svg = (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 transition-transform duration-200 ease-out group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
    </svg>
  );
  return badge ? <span className="-mr-[14px] grid h-8 w-8 place-items-center rounded-full bg-shell text-text">{svg}</span> : svg;
}

export function Button({
  variant = "primary", size = "md", href, onClick, children, arrow, className = "", disabled, download,
  loading, type = "button", title, "aria-label": ariaLabel,
}: {
  variant?: Variant; size?: keyof typeof SIZES; href?: string; onClick?: () => void; children: ReactNode;
  arrow?: boolean; className?: string; disabled?: boolean; download?: string;
  /** shows a spinner and blocks clicks; the label stays so the width does not jump, and the button keeps keyboard focus */
  loading?: boolean; type?: "button" | "submit"; title?: string; "aria-label"?: string;
}) {
  const badge = arrow && variant === "primary" && size !== "sm";
  const cls = `${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${badge ? "gap-3" : ""} ${className}`;
  const inner = (
    <>
      {loading && <Spinner />}
      {children}
      {arrow && !loading && <Arrow badge={badge} />}
    </>
  );
  if (href && !disabled && !loading) return <a href={href} className={cls} onClick={onClick} download={download} title={title} aria-label={ariaLabel}>{inner}</a>;
  // loading is aria-disabled, not disabled: a disabled button drops keyboard focus in the middle of the action
  const block = (e: MouseEvent) => e.preventDefault();
  return <button type={type} className={cls} onClick={loading ? block : onClick} disabled={disabled} aria-disabled={loading || undefined} aria-busy={loading || undefined} title={title} aria-label={ariaLabel}>{inner}</button>;
}

function Spinner() {
  return (
    <svg viewBox="0 0 16 16" className="spin h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden>
      <path d="M8 2a6 6 0 1 1-6 6" />
    </svg>
  );
}

/** The logo: a single trace with a bend, ending in a copper via. */
export function Logo({ small }: { small?: boolean }) {
  return (
    <a href="#/" aria-label="ReCircuit home" className="inline-flex items-center gap-2 rounded-control">
      <svg viewBox="0 0 24 24" className={small ? "h-5 w-5" : "h-6 w-6"} fill="none" aria-hidden>
        <circle cx="3.5" cy="17" r="2.2" stroke="currentColor" strokeWidth="1.6" className="text-text/70" />
        <path d="M5.7 17H10l5-10h3.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="text-text/70" />
        <circle cx="20.5" cy="7" r="2.4" className="fill-cu" />
      </svg>
      <span className="text-[16px] font-semibold tracking-[-0.01em]">ReCircuit</span>
    </a>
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
  map: "M1.8 4 6 2.2l4 1.8 4.2-1.8V12L10 13.8 6 12l-4.2 1.8zM6 2.2V12M10 4v9.8",
  sidebar: "M2.5 3h11v10h-11zM6 3v10",
  home: "M2.5 7 8 2.5 13.5 7v6.5h-11zM6.5 13.5V9.5h3v4",
  layers: "M8 2 14 5 8 8 2 5zM2 8l6 3 6-3M2 11l6 3 6-3",
  cube: "M8 1.8 13.5 4.8v6.4L8 14.2l-5.5-3V4.8zM2.5 4.8 8 7.8l5.5-3M8 7.8v6.4",
  eye: "M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  refresh: "M13 8a5 5 0 1 1-1.5-3.5M13 2.5V5h-2.5",
  ruler: "M2 10.5 10.5 2 14 5.5 5.5 14zM5 9.5l1.2 1.2M7 7.5l1.2 1.2M9 5.5l1.2 1.2",
  bolt: "M9 1.8 3.5 9H8l-1 5.2L12.5 7H8z",
  photo: "M2 3h12v10H2zM2 10.5 5.5 7l3 3 2-2 3.5 3.5M10.5 6v.1",
  share: "M8 10V2.5m0 0L5.5 5M8 2.5 10.5 5M3 8.5V13h10V8.5",
  download: "M8 2.5V10m0 0L5.5 7.5M8 10l2.5-2.5M3 12.5h10",
  stop: "M4.5 4.5h7v7h-7z",
  search: "M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.8 10.8 14 14",
  locate: "M8 13A5 5 0 1 0 8 3a5 5 0 0 0 0 10zM8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15",
  external: "M6.5 3H3v10h10V9.5M9 2.5h4.5V7M13.5 2.5l-6 6",
  clock: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.8V8l2.2 1.6",
  plus: "M8 3v10M3 8h10",
  minus: "M3 8h10",
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11",
  battery: "M2 5h10.5v6H2zM14 7v2M4.5 7v2",
  chip: "M5 5h6v6H5zM7 2.5V5M9 2.5V5M7 11v2.5M9 11v2.5M2.5 7H5M2.5 9H5M11 7h2.5M11 9h2.5",
  back: "M13 8H4M7.5 4.5 4 8l3.5 3.5",
  expand: "M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9",
  play: "M5 3.5v9l7-4.5z",
  pause: "M5 3.5v9M11 3.5v9",
} as const;

export function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A radio group: one tab stop, arrow keys move the choice (roving tabindex). */
export function Segmented<T extends string>({ options, value, onChange, label, className = "" }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label?: string; className?: string }) {
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : step ? (i + step + options.length) % options.length : -1;
    if (to < 0) return;
    e.preventDefault();
    onChange(options[to].value);
    (e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex items-center gap-1 rounded-full border border-line bg-well p-1 ${className}`}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)} onKeyDown={(e) => onKey(e, i)}
            className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-colors duration-150 ease-out max-md:h-11 ${on ? "bg-raise text-text shadow-[inset_0_0_0_1px_var(--color-line)]" : "text-muted hover:text-text active:bg-raise"}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <button type="button" role="switch" aria-checked={on} aria-labelledby={`${id}l`} aria-describedby={hint ? `${id}h` : undefined} disabled={disabled} onClick={() => onChange(!on)}
      className="group flex min-h-9 max-md:min-h-11 items-center gap-3 rounded-control text-left disabled:pointer-events-none disabled:opacity-40">
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ease-out ${on ? "bg-cu" : "bg-line group-hover:bg-[#474747]"}`}>
        <span className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-ink transition-transform duration-150 ease-out ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </span>
      <span>
        <span id={`${id}l`} className="block text-[14px] leading-5">{label}</span>
        {hint && <span id={`${id}h`} className="block text-[12px] leading-4 text-muted">{hint}</span>}
      </span>
    </button>
  );
}

export function Dots({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span className="inline-flex gap-1" role="img" aria-label={`${n} of ${of}`} title={`${n} of ${of}`}>
      {Array.from({ length: of }).map((_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < n ? "bg-text" : "bg-line"}`} />)}
    </span>
  );
}

/** Plume's brand mark (four dots, the last one hot), next to the ReCircuit trace. */
export function DotOrb({ big }: { big?: boolean }) {
  return <span className={`dot-orb ${big ? "big" : ""}`} aria-hidden><i /><i /><i /><i /></span>;
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`num text-[12px] text-muted ${className}`}>{children}</span>;
}

/* ── Shared kit. Names and props are a contract: pages import these. ── */
type Tone = "neutral" | "ok" | "warn" | "cu";
const TONES: Record<Tone, string> = {
  neutral: "bg-raise text-text/85 shadow-[inset_0_0_0_1px_var(--color-line)]",
  ok: "bg-ok/12 text-ok", warn: "bg-warn/12 text-warn", cu: "bg-cu/14 text-cu",
};

export function Chip({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`chip ${TONES[tone]} ${className}`}>{children}</span>;
}

export function Stat({ label, value, unit, hint }: { label: string; value: ReactNode; unit?: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className="num mt-2 text-[22px] font-medium leading-none text-text">
        {value}
        {unit && <span className="ml-1 text-[13px] text-muted">{unit}</span>}
      </div>
      {hint && <div className="mt-2 text-[12px] leading-4 text-muted">{hint}</div>}
    </div>
  );
}

/** value 0..1; leave it out for an indeterminate bar. */
export function Progress({ value, label }: { value?: number; label?: string }) {
  const pct = value == null ? undefined : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="progress" role="progressbar" aria-label={label ?? (pct == null ? "Loading" : "Progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-busy={pct == null || undefined} data-indeterminate={pct == null ? "" : undefined}>
      <i style={pct == null ? undefined : { transform: `translateX(${pct - 100}%)` }} />
    </div>
  );
}

export function IconButton({ icon, label, onClick, active, disabled, className = "" }: { icon: keyof typeof ICONS; label: string; onClick?: () => void; active?: boolean; disabled?: boolean; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} onClick={onClick} disabled={disabled} className={`icon-btn ${active ? "is-active" : ""} ${className}`}>
      <Icon name={icon} />
    </button>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <span className={`skeleton block ${className}`} aria-hidden />;
}
