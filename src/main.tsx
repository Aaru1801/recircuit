import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { deepLinkTeardown } from "./deeplink";
import { StoreProvider } from "./store";
import "./index.css";

// a link can ask for a sample (or, in dev, a saved scan) to be open from the first frame;
// the cap means a loader that hangs can delay the app but never blank it
const capped = Promise.race([deepLinkTeardown().catch(() => null), new Promise<null>((res) => setTimeout(() => res(null), 4000))]);
capped.then((initial) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <StoreProvider initial={initial}>
        <App />
      </StoreProvider>
    </StrictMode>,
  );
});
