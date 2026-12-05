import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CHECKED_ON, DROP_KIND, DROPOFFS, type DropKind } from "../data";

/*
  2D map of real electronics drop-off points (see DROPOFFS in data.ts for sources).
  Click a pin or a row to see the address, hours, what it takes, directions and the source.
*/

const KINDS: DropKind[] = ["municipal", "retail", "donate"];
const TOWNS = ["All", "Oakville", "Burlington", "Milton"] as const;
const OAKVILLE: L.LatLngTuple = [43.455, -79.74];

const directions = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

export function DropoffMap({ height = 620 }: { height?: number }) {
  const [kinds, setKinds] = useState<Record<DropKind, boolean>>({ municipal: true, retail: true, donate: true });
  const [town, setTown] = useState<(typeof TOWNS)[number]>("All");
  const [sel, setSel] = useState<string | null>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<Record<string, L.Marker>>({});
  const listRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const visible = useMemo(() => DROPOFFS.filter((d) => kinds[d.kind] && (town === "All" || d.town === town)), [kinds, town]);
  const site = DROPOFFS.find((d) => d.id === sel) ?? null;

  useEffect(() => {
    const m = L.map(mapEl.current!, { center: OAKVILLE, zoom: 11, zoomSnap: 0.5, scrollWheelZoom: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19, className: "dark-tiles",
    }).addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // pins
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    Object.values(markers.current).forEach((mk) => mk.remove());
    markers.current = {};
    for (const d of visible) {
      const icon = L.divIcon({
        className: "",
        html: `<div class="drop-pin" data-on="${d.id === sel}" style="--c:${DROP_KIND[d.kind].color}"><span></span></div>`,
        iconSize: [28, 28], iconAnchor: [14, 14],
      });
      const mk = L.marker([d.lat, d.lng], { icon, title: d.name, riseOnHover: true, zIndexOffset: d.id === sel ? 1000 : 0 }).addTo(m);
      mk.on("click", () => setSel(d.id));
      markers.current[d.id] = mk;
    }
    if (!sel && visible.length) m.fitBounds(L.latLngBounds(visible.map((d) => [d.lat, d.lng] as L.LatLngTuple)), { padding: [40, 40], maxZoom: 13 });
  }, [visible, sel]);

  // fly to the selected place and keep its row in view
  useEffect(() => {
    if (!site || !map.current) return;
    map.current.flyTo([site.lat, site.lng], Math.max(map.current.getZoom(), 14), { duration: 0.7 });
    listRefs.current[site.id]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [site]);

  return (
    <div className="panel grid overflow-hidden lg:grid-cols-[minmax(0,1fr)_380px]" style={{ minHeight: height }}>
      <div className="relative min-h-[420px]">
        <div ref={mapEl} className="absolute inset-0" />
        {/* selected place card over the map */}
        {site && (
          <div key={site.id} className="rise absolute bottom-4 left-4 right-4 z-[500] max-w-md rounded-2xl bg-shell/90 p-5 shadow-[0_30px_80px_-20px_rgb(0_0_0/.9)] ring-1 ring-inset ring-text/12 backdrop-blur-xl md:right-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[11px]" style={{ color: DROP_KIND[site.kind].color }}>{DROP_KIND[site.kind].label}</div>
                <h3 className="mt-1 font-display text-[26px] leading-tight">{site.name}</h3>
              </div>
              <button type="button" onClick={() => setSel(null)} aria-label="Close" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-text/55 ring-1 ring-inset ring-text/10 hover:bg-text/10 hover:text-text"><svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
            </div>
            <p className="mt-1 text-[14px] text-text/75">{site.address}</p>
            <dl className="mt-3 space-y-1.5 text-[13px] leading-relaxed">
              <div><dt className="inline text-text/50">Hours · </dt><dd className="inline text-text/75">{site.hours}</dd></div>
              <div><dt className="inline text-text/50">Takes · </dt><dd className="inline text-text/75">{site.accepts}</dd></div>
              {site.note && <div><dt className="inline text-text/50">Note · </dt><dd className="inline text-warn/90">{site.note}</dd></div>}
              {site.phone && <div><dt className="inline text-text/50">Phone · </dt><dd className="inline font-mono text-[12px] text-text/75">{site.phone}</dd></div>}
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a href={directions(site.address)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-lg bg-ink px-4 text-[13px] font-medium text-shell hover:bg-white">Directions →</a>
              <a href={site.source} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] text-text/60 ring-1 ring-text/12 hover:text-text">Source: {site.sourceName}</a>
            </div>
          </div>
        )}
      </div>

      <aside className="flex max-h-[720px] flex-col bg-shell/30 border-t border-text/[0.07] lg:border-l lg:border-t-0">
        <div className="space-y-3 border-b border-text/[0.07] p-4">
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-text/[0.05] p-1">
            {TOWNS.map((t) => (
              <button key={t} type="button" onClick={() => { setTown(t); setSel(null); }} aria-pressed={town === t}
                className={`h-8 rounded-lg text-[12px] transition-all ${town === t ? "bg-raise font-medium text-text shadow-[0_1px_2px_rgb(0_0_0/.6)] ring-1 ring-inset ring-text/10" : "text-text/55 hover:text-text"}`}>{t}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {KINDS.map((k) => {
              const n = DROPOFFS.filter((d) => d.kind === k && (town === "All" || d.town === town)).length;
              return (
                <button key={k} type="button" aria-pressed={kinds[k]} onClick={() => { setKinds({ ...kinds, [k]: !kinds[k] }); setSel(null); }}
                  className={`flex h-8 items-center gap-2 rounded-full px-3 text-[12px] ring-1 ring-inset transition-all ${kinds[k] ? "bg-text/[0.06] text-text ring-text/15" : "text-text/45 ring-text/[0.08]"}`}>
                  <span className="h-2 w-2 rounded-full" style={{ background: DROP_KIND[k].color, opacity: kinds[k] ? 1 : 0.35 }} />
                  {DROP_KIND[k].label}
                  <span className="font-mono text-text/50">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <ul className="thin-scroll flex-1 divide-y divide-text/[0.06] overflow-y-auto">
          {visible.map((d) => {
            const on = d.id === sel;
            return (
              <li key={d.id} ref={(el) => (listRefs.current[d.id] = el)}>
                <button type="button" onClick={() => setSel(on ? null : d.id)} className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${on ? "bg-cu/[0.07] shadow-[inset_2px_0_0_#d98c5f]" : "hover:bg-text/[0.03]"}`}>
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: DROP_KIND[d.kind].color, boxShadow: on ? `0 0 10px ${DROP_KIND[d.kind].color}` : undefined }} />
                  <span className="min-w-0">
                    <span className={`block text-[14px] ${on ? "text-text" : "text-text/85"}`}>{d.name}</span>
                    <span className="mt-0.5 block truncate text-[12px] text-text/55">{d.address}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {visible.length === 0 && <li className="p-6 text-[13px] text-text/45">No drop-offs match these filters.</li>}
        </ul>
        <div className="space-y-1.5 border-t border-text/[0.07] px-4 py-3 text-[12px] leading-relaxed text-text/50">
          <p>Checked {CHECKED_ON} against Recycle My Electronics and Halton Region. Confirm hours and accepted items before you go.</p>
          <p>
            Halton also runs <a className="text-text/70 hover:text-cu" href="https://www.halton.ca/for-residents/recycling-waste/recycling-waste-events-and-resources" target="_blank" rel="noreferrer">Special Waste Drop-off Days</a> for residents. Full finder: <a className="text-text/70 hover:text-cu" href="https://recyclemyelectronics.ca/on/drop-off-locations" target="_blank" rel="noreferrer">recyclemyelectronics.ca</a>.
          </p>
        </div>
      </aside>
    </div>
  );
}
