/// <reference types="vite/client" />
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";
import { DemoModeProvider, useDemoMode } from "./hooks/useDemoMode";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./styles/tokens.css";
import { Reader } from "./reader/Reader";

const Work = lazy(() => import("./App").then(({ App }) => ({ default: App })));
function Shell() {
  const { isDemoMode } = useDemoMode();
  const { pathname } = useLocation();
  return !isDemoMode && /^\/(world|ask|trails|review|saved|read\/[a-z0-9-]+)?\/?$/.test(pathname) ? (
    <Reader />
  ) : (
    <Suspense fallback={<main role="status">Opening Work…</main>}>
      <Work />
    </Suspense>
  );
}

// The standalone local demo uses its own origin. Set the flag before the
// first render so even initial data loads go through the fixture resolver.
if (import.meta.env.DEV && import.meta.env.MODE === "demo") {
  localStorage.setItem("primer:demo-mode", "1");
}

const root = document.getElementById("root");
if (!root) throw Error("Missing root element");
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <DemoModeProvider>
        <Shell />
      </DemoModeProvider>
    </BrowserRouter>
  </StrictMode>,
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
