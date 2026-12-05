import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../pages/place.css";
import { CHECKED_ON, DROP_KIND, DROPOFFS, type Dropoff } from "../data";
import { Chip, Icon } from "./ui";
import { DropoffFigure } from "./Figures";

/*
  2D map of real electronics drop-off points (see DROPOFFS in data.ts for sources) next to a list of the
  same places. Picking a pin opens its row and picking a row flies to its pin.
*/

/** What a place can take off your hands. Read from each place's own `kind` and `accepts` text in data.ts. */
export type Take = "recycle" | "hazard" | "reuse";
export const TAKES: Record<Take, { label: string; short: string }> = {
  recycle: { label: "Electronics recycling", short: "Recycling" },
  hazard: { label: "Batteries and hazardous waste", short: "Batteries, hazardous" },
  reuse: { label: "Working devices for reuse", short: "Reuse" },
};
const TAKE_IDS: Take[] = ["recycle", "hazard", "reuse"];

const takes = (d: Dropoff): Take[] => [
  ...(d.kind !== "donate" ? (["recycle"] as const) : []),
  ...(/hazardous/i.test(d.accepts) ? (["hazard"] as const) : []),
  ...(d.kind === "donate" || /reuse/i.test(d.accepts) ? (["reuse"] as const) : []),
];
const smallOnly = (d: Dropoff) => /^small electronics only/i.test(d.accepts);

const TOWNS = ["All", "Oakville", "Burlington", "Milton"] as const;
const OAKVILLE: L.LatLngTuple = [43.455, -79.74];

const directions = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

/** Straight-line distance in km. */
function km(a: L.LatLngTuple, b: L.LatLngTuple) {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

type Geo = { state: "idle" | "asking" | "denied" | "failed" } | { state: "on"; at: L.LatLngTuple };

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cu";

/*
  `full`: a full-height map stage with the list docked on the right (under the map on phones).
  `needs`: what the scanned device has to get rid of; places that take all of it are flagged and listed first.
  `intro`: shown at the top of the list panel.
*/
export function DropoffMap({ height = 620, full, needs, intro }: { height?: number; full?: boolean; needs?: Take[]; intro?: ReactNode }) {
  const [want, setWant] = useState<Take[]>([]);
  const [town, setTown] = useState<(typeof TOWNS)[number]>("All");
  const [sel, setSel] = useState<string | null>(null);
  const [geo, setGeo] = useState<Geo>({ state: "idle" });
  const [tiles, setTiles] = useState<"loading" | "ok" | "error">("loading");
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<Record<string, L.Marker>>({});
  const me = useRef<L.Marker | null>(null);
  const listRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const here = geo.state === "on" ? geo.at : null;
  // the caller builds `needs` afresh on every render; key on its content so the pins are not rebuilt (and the map not refitted) each time
  const needKey = (needs ?? []).join(",");

  const visible = useMemo(() => {
    const need = needKey ? (needKey.split(",") as Take[]) : [];
    const all = (d: Dropoff) => need.length > 0 && need.every((n) => takes(d).includes(n));
    // the flag only helps when it singles places out; if most places qualify it is noise
    const rare = DROPOFFS.filter(all).length * 2 < DROPOFFS.length;
    const fits = (d: Dropoff) => rare && all(d);
    const rows = DROPOFFS.filter((d) => (town === "All" || d.town === town) && want.every((w) => takes(d).includes(w)))
      .map((d) => ({ d, fit: fits(d), dist: here ? km(here, [d.lat, d.lng]) : null }));
    // places that take the whole device first, then nearest first once we know where you are
    return rows.sort((a, b) => Number(b.fit) - Number(a.fit) || (a.dist ?? 0) - (b.dist ?? 0));
  }, [want, town, here, needKey]);
  const site = DROPOFFS.find((d) => d.id === sel) ?? null;
  const filtered = town !== "All" || want.length > 0;

  useEffect(() => {
    const m = L.map(mapEl.current!, { center: OAKVILLE, zoom: 11, zoomSnap: 0.5, scrollWheelZoom: true, zoomControl: false });
    L.control.zoom({ position: full ? "bottomleft" : "topleft" }).addTo(m);
    const layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19, className: "dark-tiles",
    }).addTo(m);
    // one good tile means the map works; an error only counts while nothing has loaded
    layer.on("tileload", () => setTiles("ok"));
    layer.on("tileerror", () => setTiles((t) => (t === "ok" ? t : "error")));
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // pins
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    Object.values(markers.current).forEach((mk) => mk.remove());
    markers.current = {};
    for (const { d, fit } of visible) {
      const icon = L.divIcon({
        className: "",
        html: `<div class="rc-pin" data-on="${d.id === sel}" data-fit="${fit}" style="--c:${DROP_KIND[d.kind].color}"><span></span></div>`,
        iconSize: [44, 44], iconAnchor: [22, 22],
      });
      const mk = L.marker([d.lat, d.lng], { icon, title: d.name, alt: d.name, riseOnHover: true, zIndexOffset: d.id === sel ? 1000 : 0 }).addTo(m);
      mk.on("click", () => setSel(d.id));
      markers.current[d.id] = mk;
    }
    if (!sel && visible.length) {
      const pts = visible.map(({ d }) => [d.lat, d.lng] as L.LatLngTuple);
      m.fitBounds(L.latLngBounds(here ? [...pts, here] : pts), { padding: [40, 40], maxZoom: 13 });
    }
  }, [visible, sel]);

  // where you are
  useEffect(() => {
    me.current?.remove();
    me.current = null;
    if (!here || !map.current) return;
    me.current = L.marker(here, { icon: L.divIcon({ className: "", html: '<div class="rc-me"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), title: "Your location", interactive: false }).addTo(map.current);
  }, [here]);

  // fly to the selected place and keep its row in view
  useEffect(() => {
    if (!site || !map.current) return;
    map.current.flyTo([site.lat, site.lng], Math.max(map.current.getZoom(), 14), { duration: 0.6 });
    listRefs.current[site.id]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [site]);

  // leaflet measures its box once; tell it when the layout around it changes size
  useEffect(() => {
    const m = map.current, el = mapEl.current;
    if (!m || !el) return;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const locate = () => {
    if (geo.state === "on") return setGeo({ state: "idle" });
    if (!navigator.geolocation) return setGeo({ state: "failed" });
    setGeo({ state: "asking" });
    navigator.geolocation.getCurrentPosition(
      (p) => { setSel(null); setGeo({ state: "on", at: [p.coords.latitude, p.coords.longitude] }); },
      (e) => setGeo({ state: e.code === e.PERMISSION_DENIED ? "denied" : "failed" }),
      { timeout: 10000, maximumAge: 300000 },
    );
  };
  const reset = () => { setTown("All"); setWant([]); setSel(null); };

  return (
    <div className={`rc-place ${full ? "rc-place-full" : "overflow-hidden rounded-[20px] border border-line bg-shell"}`} style={full ? undefined : { minHeight: height }}>
      <div className="rc-map">
        <div ref={mapEl} className="absolute inset-0" role="application" aria-label="Map of drop-off places" />
        {tiles === "loading" && <div className="skeleton pointer-events-none absolute inset-0 z-[400] !rounded-none" aria-hidden />}
        {tiles === "error" && (
          <p role="status" className="absolute left-4 right-4 top-4 z-[500] flex items-start gap-2 rounded-[14px] border border-line bg-shell px-4 py-3 text-[13px] text-[#d4d4d8] md:right-auto md:max-w-sm">
            <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            The map background didn't load. The pins and the list still work.
          </p>
        )}
      </div>

      <aside className="rc-list" aria-label="Drop-off places">
        <div className="thin-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        {intro}
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold">Drop-off places <span className="num ml-1 text-[13px] font-normal text-muted">{visible.length} of {DROPOFFS.length}</span></h2>
            <button type="button" onClick={locate} disabled={geo.state === "asking"} aria-pressed={geo.state === "on"}
              className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[13px] font-medium transition-colors disabled:opacity-60 max-md:h-11 ${FOCUS} ${geo.state === "on" ? "border-cu bg-cu-soft text-text" : "border-line text-[#d4d4d8] hover:bg-raise hover:text-text active:bg-line"}`}>
              <Icon name="locate" className={`h-4 w-4 ${geo.state === "on" ? "text-cu" : ""}`} />
              {geo.state === "asking" ? "Finding you" : geo.state === "on" ? "Nearest first" : "Use my location"}
            </button>
          </div>
          {(geo.state === "denied" || geo.state === "failed") && (
            <p role="status" className="rounded-lg bg-raise px-3 py-2 text-[12.5px] leading-snug text-[#d4d4d8]">
              {geo.state === "denied"
                ? "Location is blocked for this site, so places aren't sorted by distance. Allow it in your browser's site settings, or pick your town below."
                : "Couldn't get your location. Pick your town below instead."}
            </p>
          )}
          <div role="group" aria-label="Town" className="flex w-full items-center gap-1 rounded-full bg-raise p-1">
            {TOWNS.map((t) => (
              <button key={t} type="button" onClick={() => { setTown(t); setSel(null); }} aria-pressed={town === t}
                className={`h-8 flex-1 rounded-full text-[13px] font-medium transition-colors duration-150 ease-out max-md:h-9 ${FOCUS} ${town === t ? "bg-shell text-text" : "text-muted hover:text-text active:bg-line"}`}>{t}</button>
            ))}
          </div>
          <div role="group" aria-label="Filter by what a place accepts" className="flex gap-2">
            {TAKE_IDS.map((k) => {
              const on = want.includes(k);
              return (
                <button key={k} type="button" aria-pressed={on} aria-label={TAKES[k].label} title={TAKES[k].label} onClick={() => { setWant(on ? want.filter((w) => w !== k) : [...want, k]); setSel(null); }}
                  className={`inline-flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150 ease-out max-md:h-11 ${FOCUS} ${on ? "border-ink bg-ink text-shell" : "border-line text-[#d4d4d8] hover:bg-raise hover:text-text active:bg-line"}`}>
                  {on && <Icon name="check" className="h-4 w-4 shrink-0" />}
                  <span className="truncate">{TAKES[k].short}</span>
                </button>
              );
            })}
          </div>
        </div>

        <ul className="flex flex-col gap-1 p-2">
          {visible.map(({ d, fit, dist }) => {
            const on = d.id === sel;
            return (
              <li key={d.id} ref={(el) => { listRefs.current[d.id] = el; }} className={`rounded-[14px] border transition-colors ${on ? "border-line bg-well" : "border-transparent"}`}>
                <button type="button" onClick={() => setSel(on ? null : d.id)} aria-expanded={on}
                  className={`flex min-h-14 w-full items-start gap-3 rounded-[14px] p-3 text-left transition-colors ${FOCUS} ${on ? "" : "hover:bg-raise active:bg-line"}`}>
                  <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ background: DROP_KIND[d.kind].color }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`text-[14px] ${on ? "font-medium" : "truncate"}`}>{d.name}</span>
                      <span className="num shrink-0 text-[12px] text-muted">{dist != null ? `${dist < 10 ? dist.toFixed(1) : Math.round(dist)} km` : d.town}</span>
                    </span>
                    <span className={`mt-0.5 block text-[12.5px] text-muted ${on ? "" : "truncate"}`}>{d.address}</span>
                    <span className="mt-2 flex flex-wrap gap-1.5">
                      {fit && <Chip tone="cu">Takes all of this device</Chip>}
                      <Chip>{DROP_KIND[d.kind].label}</Chip>
                      {smallOnly(d) && <Chip tone="warn">Small items only</Chip>}
                    </span>
                  </span>
                  <Icon name="chevron" className={`mt-1 h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${on ? "rotate-90" : ""}`} />
                </button>
                {on && (
                  <div className="fade-up flex flex-col gap-3 px-3 pb-3 pl-8">
                    <dl className="flex flex-col gap-2 text-[13px] leading-snug">
                      <div><dt className="label">Accepts</dt><dd className="text-[#d4d4d8]">{d.accepts}</dd></div>
                      <div><dt className="label">Hours</dt><dd className="text-[#d4d4d8]">{d.hours}</dd></div>
                      {d.phone && <div><dt className="label">Phone</dt><dd className="num text-[12.5px] text-[#d4d4d8]">{d.phone}</dd></div>}
                      {d.note && <div><dt className="label">Before you go</dt><dd className="text-[#d4d4d8]">{d.note}</dd></div>}
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      <a href={directions(d.address)} target="_blank" rel="noreferrer"
                        className={`inline-flex h-10 items-center gap-2 rounded-full bg-cu px-4 text-[14px] font-medium text-shell transition-colors hover:bg-[#f58a5b] active:bg-cu-deep max-md:h-11 ${FOCUS}`}>
                        <Icon name="pin" className="h-4 w-4" />Directions<span className="sr-only"> to {d.name}, opens Google Maps in a new tab</span>
                      </a>
                      <a href={d.source} target="_blank" rel="noreferrer"
                        className={`inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-[13px] text-[#d4d4d8] transition-colors hover:bg-raise hover:text-text active:bg-line max-md:h-11 ${FOCUS}`}>
                        Source: {d.sourceName}<Icon name="external" className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
          {visible.length === 0 && (
            <li className="flex flex-col items-center gap-3 px-6 py-8 text-center">
              <DropoffFigure className="w-40 max-w-full text-muted" />
              <p className="text-[14px] font-medium">No place takes all of that{town !== "All" ? ` in ${town}` : ""}</p>
              <p className="text-[13px] text-muted">Try another town or fewer filters</p>
              {filtered && (
                <button type="button" onClick={reset} className={`inline-flex h-10 items-center rounded-full border border-line px-4 text-[13px] font-medium transition-colors hover:bg-raise active:bg-line max-md:h-11 ${FOCUS}`}>Clear filters</button>
              )}
            </li>
          )}
        </ul>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line px-4 py-3 text-[12px] leading-relaxed text-muted">
          <p>Checked {CHECKED_ON} against Recycle My Electronics and Halton Region. Confirm hours and accepted items before you go.{here ? " Distances are straight lines, not driving routes." : ""}</p>
          <p>
            Halton also runs <a className={`text-[#d4d4d8] underline decoration-line underline-offset-2 hover:text-text ${FOCUS}`} href="https://www.halton.ca/for-residents/recycling-waste/recycling-waste-events-and-resources" target="_blank" rel="noreferrer">Special Waste Drop-off Days</a>. Full finder: <a className={`text-[#d4d4d8] underline decoration-line underline-offset-2 hover:text-text ${FOCUS}`} href="https://recyclemyelectronics.ca/on/drop-off-locations" target="_blank" rel="noreferrer">recyclemyelectronics.ca</a>.
          </p>
        </div>
      </aside>
    </div>
  );
}
