/// <reference types="vite/client" />
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { DemoModeProvider } from "./hooks/useDemoMode";
import "./styles/tokens.css";

// The standalone local demo uses its own origin. Set the flag before the
// first render so even initial data loads go through the fixture resolver.
if (import.meta.env.DEV && import.meta.env.MODE === "demo") {
  localStorage.setItem("primer:demo-mode", "1");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <DemoModeProvider>
        <App />
      </DemoModeProvider>
    </BrowserRouter>
  </StrictMode>,
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
