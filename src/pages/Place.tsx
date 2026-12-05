import { DropoffMap } from "../components/DropoffMap";
import { Button, PageHead } from "../components/ui";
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
        title="Where it goes."
        sub="Every pin is a real place that takes electronics in Oakville, Burlington or Milton. Click one for hours, what it accepts and directions."
        aside={<Button variant="secondary" href="#/app/scan">{td ? "Scan another device" : "Scan a device"}</Button>}
      />

      {td ? (
        <section className="mt-8 overflow-hidden rounded-xl border border-text/10">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-text/[0.07] px-5 py-4">
            <div>
              <div className="font-mono text-[12px] text-text/40">from your scan</div>
              <div className="font-display text-[26px] leading-tight">{td.name}</div>
            </div>
            {td.safety && <p className="max-w-md text-[12px] leading-relaxed text-warn/85">{td.safety}</p>}
          </div>
          <div className="grid md:grid-cols-3">
            {fates.map((f, i) => {
              const parts = td.parts.filter((p) => p.fate === f);
              return (
                <div key={f} className={`p-5 ${i > 0 ? "border-t border-text/[0.07] md:border-l md:border-t-0" : ""}`}>
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />
                    {FATE[f].label} <span className="font-mono text-text/40">{parts.length}</span>
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-text/45">{parts.length ? WHERE[f] : "None in this device."}</p>
                  {parts.length > 0 && (
                    <ul className="mt-3 space-y-1 text-[13px] text-text/75">
                      {parts.map((p) => <li key={p.id}>{p.name}</li>)}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <p className="mt-8 rounded-xl border border-dashed border-text/15 p-5 text-[14px] text-text/55">
          Scan a device first and we'll sort its parts into reuse, recycle and hazardous here. <a href="#/app/scan" className="text-cu hover:underline">Scan a device →</a>
        </p>
      )}

      <div className="mt-4">
        <DropoffMap />
      </div>
    </div>
  );
}
