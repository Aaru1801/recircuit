import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Icon, Logo, Skeleton } from "./components/ui";
import { DROPOFFS } from "./data";
import { useStore } from "./store";
import { FATE, type Fate } from "./teardown";

// each page is its own chunk, so three.js loads only for the scan page and Leaflet only where a map is shown
const Landing = lazy(() => import("./pages/Landing").then((m) => ({ default: m.Landing })));
const Scan = lazy(() => import("./pages/Scan").then((m) => ({ default: m.Scan })));
const Place = lazy(() => import("./pages/Place").then((m) => ({ default: m.Place })));

function useHash() {
  // the route is the part before any ?query (deep links carry ?sample= and friends)
  const get = () => (window.location.hash.replace(/^#/, "") || "/").split("?")[0];
  const [h, setH] = useState(get);
  useEffect(() => {
    const on = () => { setH(get()); window.scrollTo({ top: 0 }); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return h;
}

const NAV = [
  { id: "scan", label: "Scan", long: "Scan and identify", icon: "scan", title: "Scan a device" },
  { id: "place", label: "Drop-off", long: "Drop-off map", icon: "map", title: "Drop-off map" },
] as const;
type Page = (typeof NAV)[number]["id"];
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];
const TOWNS = new Set(DROPOFFS.map((d) => d.town)).size;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cu";
const ROW = "flex min-h-8 items-center gap-2.5 px-2.5 text-[13px] text-[#d4d4d8]";
const HEAD = "px-2.5 pb-1 pt-2 text-[12px] font-medium text-muted";

/* The rail: full-height on desktop, icons only on narrow desktops or when collapsed. Phones get TabBar instead. */
function Rail({ page }: { page: Page }) {
  const { s } = useStore();
  const td = s.teardown;
  const [collapsed, setCollapsed] = useState(false);
  const wide = collapsed ? "hidden" : "hidden lg:block"; // things that only fit the wide rail
  return (
    <nav aria-label="ReCircuit"
      className={`sticky top-0 z-[900] hidden h-screen shrink-0 flex-col gap-1 border-r border-line bg-well px-2 pb-3 pt-3 md:flex md:w-[60px] ${collapsed ? "" : "lg:w-[248px]"}`}>
      <div className={`flex min-h-10 flex-col items-center justify-between gap-2 pb-2 ${collapsed ? "" : "lg:flex-row lg:pl-2"}`}>
        <span className={collapsed ? "[&_a>span]:hidden" : "[&_a>span]:hidden lg:[&_a>span]:inline"}><Logo /></span>
        <button type="button" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`hidden h-9 w-9 place-items-center rounded-lg text-muted transition-colors hover:bg-raise hover:text-text active:bg-line lg:grid ${FOCUS}`}>
          <Icon name="sidebar" className="h-[18px] w-[18px]" />
        </button>
      </div>

      <ul className="flex flex-col gap-1">
        {NAV.map((n) => {
          const on = n.id === page;
          return (
            <li key={n.id}>
              <a href={`#/app/${n.id}`} aria-current={on ? "page" : undefined} title={n.long}
                className={`group relative flex h-10 items-center justify-center gap-3 rounded-lg text-[14px] transition-colors active:bg-line ${FOCUS} ${collapsed ? "" : "lg:justify-start lg:px-3"} ${on ? "bg-raise font-medium text-text" : "text-[#d4d4d8] hover:bg-raise hover:text-text"}`}>
                {/* the one copper mark in the rail says where you are */}
                {on && <span aria-hidden className="absolute -left-2 top-2 h-6 w-[3px] rounded-r-full bg-cu" />}
                <Icon name={n.icon} className={`h-[18px] w-[18px] shrink-0 ${on ? "text-cu" : "text-muted group-hover:text-text"}`} />
                <span className={wide}>{n.long}</span>
                {n.id === "place" && <span className={`num ml-auto font-mono text-[12px] text-muted ${wide}`}>{DROPOFFS.length}</span>}
              </a>
            </li>
          );
        })}
      </ul>

      <div className={`thin-scroll -mx-2 mt-2 min-h-0 flex-1 flex-col gap-2 overflow-y-auto border-t border-line px-2 pt-2 ${collapsed ? "hidden" : "hidden lg:flex"}`}>
        <section className="flex flex-col">
          <h2 className={HEAD}>{td ? "Your scan" : "No scan yet"}</h2>
          {td ? (
            <>
              <a href="#/app/scan" className={`${ROW} rounded-lg transition-colors hover:bg-raise hover:text-text ${FOCUS}`}>
                <span className="truncate">{td.name}</span>
                <span className="num ml-auto shrink-0 font-mono text-[12px] text-muted">{td.parts.length} parts</span>
              </a>
              {FATES.map((f) => (
                <div key={f} className={ROW}>
                  <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />
                  <span>{FATE[f].label}</span>
                  <span className="num ml-auto font-mono text-[12px]" style={{ color: FATE[f].color }}>{td.parts.filter((p) => p.fate === f).length}</span>
                </div>
              ))}
            </>
          ) : (
            <p className="px-2.5 text-[13px] leading-snug text-muted">Scan a device or open a sample to see its parts here.</p>
          )}
        </section>
        <section className="flex flex-col">
          <h2 className={HEAD}>Drop-offs</h2>
          <div className={ROW}><span>Places listed</span><span className="num ml-auto font-mono text-[12px] text-muted">{DROPOFFS.length}</span></div>
          <div className={ROW}><span>Towns covered</span><span className="num ml-auto font-mono text-[12px] text-muted">{TOWNS}</span></div>
        </section>
        <section className="flex flex-col">
          <h2 className={HEAD}>Data</h2>
          <p className="px-2.5 text-[13px] leading-snug text-muted">Parts from Gemini, estimated from one photo. Drop-offs from Recycle My Electronics and Halton Region.</p>
        </section>
      </div>

      <p className={`mt-auto border-t border-line px-2.5 pt-3 text-[12px] leading-snug text-muted ${wide}`}>
        <span className="block text-[13px] font-medium text-[#d4d4d8]">Hack the Ridge 2026</span>
        Built for Oakville first
      </p>
    </nav>
  );
}

/* Phones: the rail becomes a bottom tab bar, clear of the home indicator. */
function TabBar({ page }: { page: Page }) {
  const tab = (on: boolean) =>
    `flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11.5px] transition-colors active:bg-raise ${FOCUS} focus-visible:-outline-offset-2 ${on ? "font-medium text-text" : "text-muted"}`;
  return (
    <nav aria-label="ReCircuit" className="fixed inset-x-0 bottom-0 z-[900] flex border-t border-line bg-well pb-[env(safe-area-inset-bottom)] md:hidden">
      <a href="#/" className={tab(false)}><Icon name="home" className="h-5 w-5" />Home</a>
      {NAV.map((n) => {
        const on = n.id === page;
        return (
          <a key={n.id} href={`#/app/${n.id}`} aria-current={on ? "page" : undefined} className={tab(on)}>
            <Icon name={n.icon} className={`h-5 w-5 ${on ? "text-cu" : ""}`} />
            {n.label}
          </a>
        );
      })}
    </nav>
  );
}

/* Quiet placeholder while a page's chunk loads. */
function PageSkeleton() {
  return (
    <div className="flex min-h-[60vh] flex-col gap-4 p-6" role="status" aria-label="Loading page">
      <Skeleton className="h-6 w-48 rounded-lg" />
      <Skeleton className="h-4 w-72 max-w-full rounded-lg" />
      <Skeleton className="min-h-[320px] w-full flex-1 rounded-[14px]" />
    </div>
  );
}

export function App() {
  const route = useHash();
  const inApp = route.startsWith("/app");
  const page: Page = route.split("/")[2] === "place" ? "place" : "scan";
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    document.title = inApp ? `${NAV.find((n) => n.id === page)!.title} · ReCircuit` : "ReCircuit · What's inside your old electronics";
  }, [inApp, page]);

  if (!inApp) return <Suspense fallback={<PageSkeleton />}><Landing /></Suspense>;
  return (
    <div className="md:flex md:min-h-screen">
      {/* a button, not a #main link: the hash is the router */}
      <button type="button" onClick={() => main.current?.focus()}
        className={`fixed left-3 top-3 z-[1000] -translate-y-20 rounded-lg bg-ink px-4 py-2 text-[14px] font-medium text-shell focus-visible:translate-y-0 ${FOCUS}`}>
        Skip to content
      </button>
      <Rail page={page} />
      <main ref={main} tabIndex={-1} key={page} className="min-w-0 flex-1 pb-[calc(57px+env(safe-area-inset-bottom))] outline-none md:pb-0">
        <Suspense fallback={<PageSkeleton />}>
          {page === "scan" ? <Scan /> : <Place />}
        </Suspense>
      </main>
      <TabBar page={page} />
    </div>
  );
}
