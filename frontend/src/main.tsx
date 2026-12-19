import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./styles/index.css";
import { applyTheme } from "./lib/theme";
import A43Banners from "./components/A43Banners";
import { restoreSession } from "./lib/token-store";
import { startA43Client } from "./lib/a43-client"; // A43 MOB: offline queue, sync, install prompt, update check

applyTheme(); // before first paint of the app, so there is no light flash for dark-mode users

// LMS026 — PWA: register the runtime-caching service worker (public/sw.js).
// Best-effort — an unsupported browser or a blocked registration just means
// no offline app-shell caching, not a broken app.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

startA43Client();

void restoreSession().finally(() =>
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
        <A43Banners />
      </BrowserRouter>
    </React.StrictMode>,
  ),
);
