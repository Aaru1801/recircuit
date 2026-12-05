import type { CSSProperties } from "react";
import { DropoffMap, type Take } from "../components/DropoffMap";
import { Icon } from "../components/ui";
import { useStore } from "../store";
import { FATE, type Fate } from "../teardown";
import "./place.css";

const FATES: Fate[] = ["hazardous", "recycle", "reuse"];
const WHERE: Record<Fate, string> = {
  hazardous: "Needs a place that takes batteries and hazardous waste. Never the garbage.",
  recycle: "Any electronics recycling drop-off takes these.",
  reuse: "Keep these, pass them to a maker, or donate the device if it still works.",
};
// reusable parts stay with you, so only these two decide which places can take the device
const NEED: Partial<Record<Fate, Take>> = { hazardous: "hazard", recycle: "recycle" };

export function Place() {
  const { s } = useStore();
  const td = s.teardown;
  const groups = td ? FATES.map((f) => ({ f, parts: td.parts.filter((p) => p.fate === f) })).filter((g) => g.parts.length) : [];
  const needs = groups.flatMap((g) => NEED[g.f] ?? []);

  const intro = td ? (
    <section className="rc-needs" aria-label="What your scanned device needs">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="min-w-0 truncate text-[15px] font-semibold">Where your {td.name} goes</h1>
        <a href="#/app/scan" className="shrink-0 text-[13px] text-muted underline decoration-line underline-offset-2 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cu">View scan</a>
      </div>
      <ul className="flex flex-col gap-3">
        {groups.map(({ f, parts }) => {
          const materials = [...new Set(parts.map((p) => p.material).filter(Boolean))];
          return (
            <li key={f} className="rc-needs-row" style={{ "--c": FATE[f].color } as CSSProperties}>
              <i aria-hidden />
              <span className="font-medium" style={{ color: FATE[f].color }}>{FATE[f].label}</span>
              <span className="num text-[12px] text-muted">{parts.length} {parts.length === 1 ? "part" : "parts"}</span>
              <span className="col-start-2 col-end-4 text-[#d4d4d8]">{WHERE[f]}</span>
              <span className="col-start-2 col-end-4 text-[12.5px] text-muted">
                {parts.map((p) => p.name).join(", ")}
                {f === "hazardous" && materials.length > 0 && ` (${materials.join(", ")})`}
              </span>
            </li>
          );
        })}
      </ul>
      {needs.includes("hazard") && <p className="text-[12.5px] leading-snug text-muted">Places that take the hazardous parts too are listed first and ringed in copper on the map.</p>}
    </section>
  ) : (
    <section className="rc-needs" aria-label="No device scanned">
      <h1 className="text-[15px] font-semibold">Where old electronics go</h1>
      <p className="text-[13px] leading-snug text-muted">Scan a device and this page will tell you which of these places can take it, hazardous parts included.</p>
      <a href="#/app/scan" className="inline-flex h-10 items-center gap-2 self-start rounded-full bg-cu px-4 text-[14px] font-medium text-shell transition-colors hover:bg-[#f58a5b] active:bg-cu-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cu max-md:h-11">
        <Icon name="scan" className="h-4 w-4" />Scan a device
      </a>
    </section>
  );

  return <DropoffMap full needs={needs} intro={intro} />;
}
