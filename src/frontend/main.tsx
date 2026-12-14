/// <reference types="vite/client" />
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./reader/base.css";
import { Reader } from "./reader/Reader";

const root = document.getElementById("root");
if (!root) throw Error("Missing root element");
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Reader />
    </BrowserRouter>
  </StrictMode>,
);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
