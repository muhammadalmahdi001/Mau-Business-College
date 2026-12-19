// A43 MOB023 — installable PWA: serves the web-app manifest (name, icons, shortcuts), the service worker that precaches the shell and caches pages for offline, and an install checklist. The "Add to Home screen" prompt itself needs a real browser.
import { webManifest, manifestProblems, serviceWorkerSource } from "./a43-mob-rules.js";
export const BRAND = {
  name: process.env.PWA_NAME ?? "MAU Business College",
  shortName: process.env.PWA_SHORT_NAME ?? "MAU BC",
  themeColor: process.env.PWA_THEME ?? "#0b3d91",
  backgroundColor: "#ffffff",
};
export const ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];
export const manifest = () => webManifest({ ...BRAND, icons: ICONS });
export const serviceWorker = (version = process.env.APP_VERSION ?? "1.0.0") =>
  serviceWorkerSource(version, ["/", "/offline.html", "/manifest.webmanifest"]);
export const offlinePage = () =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><style>body{font:16px system-ui;margin:0;display:grid;place-items:center;min-height:100vh;background:#f5f7fb;color:#1a1a1a;text-align:center;padding:1rem}h1{font-size:1.4rem}button{padding:.7rem 1.2rem;border:0;border-radius:.5rem;background:${BRAND.themeColor};color:#fff;font-size:1rem}</style></head><body><main><h1>You are offline</h1><p>Lessons you downloaded are still available.</p><button onclick="location.reload()">Try again</button></main></body></html>`;
export function checklist(env: {
  https: boolean;
  hasServiceWorker: boolean;
  manifestLinked: boolean;
}) {
  const m = manifestProblems(manifest());
  const items = [
    { ok: env.https, text: "Served over HTTPS" },
    { ok: env.hasServiceWorker, text: "Service worker registered" },
    { ok: env.manifestLinked, text: "Manifest linked in the page" },
    { ok: m.length === 0, text: m.length ? m.join(" ") : "Manifest is complete" },
  ];
  return { installable: items.every((i) => i.ok), items };
}
