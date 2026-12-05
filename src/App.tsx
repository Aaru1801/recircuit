import { useEffect, useState } from "react";
import { Button, Logo, Trace } from "./components/ui";
import { Landing } from "./pages/Landing";
import { Place } from "./pages/Place";
import { Scan } from "./pages/Scan";

function useHash() {
  const get = () => window.location.hash.replace(/^#/, "") || "/";
  const [h, setH] = useState(get);
  useEffect(() => {
    const on = () => { setH(get()); window.scrollTo({ top: 0 }); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return h;
}

export function App() {
  const route = useHash();
  if (!route.startsWith("/app")) return <Landing />;
  const page = route.split("/")[2] === "place" ? "place" : "scan";
  return (
    <div className="relative min-h-screen">
      <div className="app-glow" />
      <header className="sticky top-0 z-[900] border-b border-text/[0.07] bg-shell/70 backdrop-blur-xl">
        <div className="mx-auto grid h-16 max-w-[1320px] grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 sm:px-6">
          <Logo />
          <Trace active={page} />
          <div className="flex justify-end">
            <Button size="sm" variant={page === "scan" ? "secondary" : "primary"} href={page === "scan" ? "#/app/place" : "#/app/scan"} arrow>
              <span className="hidden sm:inline">{page === "scan" ? "Drop-off map" : "Scan a device"}</span>
              <span className="sm:hidden">{page === "scan" ? "Map" : "Scan"}</span>
            </Button>
          </div>
        </div>
      </header>
      <main key={page} className="relative z-10 mx-auto max-w-[1320px] px-4 pb-16 pt-10 sm:px-6 md:pt-14">
        {page === "scan" ? <Scan /> : <Place />}
      </main>
    </div>
  );
}
