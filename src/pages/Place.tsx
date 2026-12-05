import { DropoffMap } from "../components/DropoffMap";
import type { CSSProperties } from "react";
import { Button, Icon, PageHead } from "../components/ui";
import { useStore } from "../store";
import { FATE, type Fate } from "../teardown";

const WHERE: Record<Fate, string> = {
  reuse: "Keep these, give them to a maker, or donate the working device (green pins).",
  recycle: "Any store drop-off or the Halton depot takes these (white and copper pins).",
  hazardous: "Take these to the Halton Waste Management Site (copper pin). Don't put batteries in the garbage.",
};

export function Place() {
  const { s } = useStore();
  const td = s.teardown;
  const fates: Fate[] = ["hazardous", "recycle", "reuse"];

  return (
    <div className="page-in">
      <PageHead
        eyebrow="Step 2 · Drop off"
        title={<>Where it <em className="text-gradient">goes.</em></>}
        sub="Every pin is a real place that takes electronics in Oakville, Burlington or Milton. Click one for hours, what it accepts and directions."
        aside={<Button variant="secondary" href="#/app/scan"><Icon name="scan" />{td ? "Scan another device" : "Scan a device"}</Button>}
      />

      {td ? (
        <section className="panel mt-10 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-text/[0.07] px-6 py-5">
            <div className="flex items-center gap-4">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-cu/10 text-cu ring-1 ring-inset ring-cu/25"><Icon name="scan" className="h-5 w-5" /></span>
              <div>
                <div className="text-[12px] text-text/55">From your scan</div>
                <div className="font-display text-[28px] leading-tight">{td.name}</div>
              </div>
            </div>
            {td.safety && (
              <p className="flex max-w-md gap-2.5 rounded-xl bg-warn/[0.07] px-3.5 py-2.5 text-[12px] leading-relaxed text-warn ring-1 ring-inset ring-warn/25">
                <Icon name="warn" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{td.safety}
              </p>
            )}
          </div>
          <div className="grid gap-3 p-4 md:grid-cols-3">
            {fates.map((f) => {
              const parts = td.parts.filter((p) => p.fate === f);
              return (
                <div key={f} className="fate-tile rounded-2xl p-5" style={{ "--c": FATE[f].color } as CSSProperties}>
                  <div className="flex items-baseline justify-between">
                    <span className="flex items-center gap-2 text-[14px] font-medium" style={{ color: FATE[f].color }}>
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: FATE[f].color, boxShadow: `0 0 12px ${FATE[f].color}` }} />
                      {FATE[f].label}
                    </span>
                    <span className="font-display text-[34px] leading-none" style={{ color: FATE[f].color }}>{parts.length}</span>
                  </div>
                  <p className="mt-2 text-[13px] leading-relaxed text-text/60">{parts.length ? WHERE[f] : "None in this device."}</p>
                  {parts.length > 0 && (
                    <ul className="mt-4 flex flex-wrap gap-1.5">
                      {parts.map((p) => <li key={p.id} className="rounded-full bg-shell/60 px-2.5 py-1 text-[12px] text-text/80 ring-1 ring-inset ring-text/10">{p.name}</li>)}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <a href="#/app/scan" className="panel group mt-10 flex items-center gap-4 p-5 transition-colors hover:bg-text/[0.02]">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cu/10 text-cu ring-1 ring-inset ring-cu/25"><Icon name="scan" className="h-5 w-5" /></span>
          <span className="flex-1">
            <span className="block text-[15px] font-medium">Scan a device first</span>
            <span className="block text-[13px] text-text/60">We'll sort its parts into reuse, recycle and hazardous here, then show where each goes.</span>
          </span>
          <Icon name="chevron" className="h-4 w-4 text-text/50 transition-transform group-hover:translate-x-1 group-hover:text-cu" />
        </a>
      )}

      <div className="mt-5">
        <DropoffMap />
      </div>
    </div>
  );
}
