import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Teardown } from "./teardown";

/* App state: just the last device Gemini (or a sample) took apart, remembered between visits. */

export interface State {
  teardown: Teardown | null;
}

const INITIAL: State = { teardown: null };
const KEY = "recircuit.v3"; // v3: teardowns carry real sizes, layers and the photo

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...INITIAL, ...JSON.parse(raw) } : INITIAL;
  } catch {
    return INITIAL;
  }
}

interface Store {
  s: State;
  setTeardown: (t: Teardown | null) => void;
}

const Ctx = createContext<Store | null>(null);

/** Without the photo and skin (the heavy part), for when localStorage is full. */
const light = (s: State): State => ({ ...s, teardown: s.teardown && { ...s.teardown, photo: null, skin: null } });

export function StoreProvider({ children, initial }: { children: ReactNode; initial?: Teardown | null }) {
  const [s, set] = useState<State>(() => (initial ? { teardown: initial } : load()));
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch {
      try { localStorage.setItem(KEY, JSON.stringify(light(s))); } catch { /* storage unavailable: fine */ }
    }
  }, [s]);
  return <Ctx.Provider value={{ s, setTeardown: (t) => set({ teardown: t }) }}>{children}</Ctx.Provider>;
}

export function useStore() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useStore outside provider");
  return c;
}
