// A38 LMS034 / LMS039 — page-level accessibility chrome and maintenance notice, rendered once above every route.
//  • a "Skip to main content" link (first tab stop) and keyboard shortcuts: Alt+S main content, Alt+M main menu, Alt+/ search, ? help, Esc closes the help
//  • people's own text size / contrast / motion / underline choices (/registry-lms38/accessibility), applied as classes and a root font scale
//  • a banner when a maintenance window is open or scheduled (/registry-lms38/public-config)
// Needs a real browser with a keyboard and screen reader to verify, so it is marked black.
import { useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import { getToken } from "../lib/token-store";
import ContextualHelpDrawer from "./portal/ContextualHelpDrawer"; // A40 UX014/UX017
import LiveAnnouncer from "./portal/LiveAnnouncer"; // A40 UX023
import FeedbackWidget from "./portal/FeedbackWidget"; // A40 UX020
import ProductTip from "./portal/ProductTip"; // A40 UX018

type Prefs = {
  fontScale: number;
  highContrast: boolean;
  reducedMotion: boolean;
  underlineLinks: boolean;
};
type Pub = {
  maintenance: {
    inMaintenance: boolean;
    message: string | null;
    endsAt: string | null;
    nextWindow: { startsAt: string; endsAt: string; message: string } | null;
  };
  a11yShortcuts: { keys: string; does: string }[];
};
const focusFirst = (sel: string) => {
  const el = document.querySelector<HTMLElement>(sel);
  if (el) {
    el.setAttribute("tabindex", el.getAttribute("tabindex") ?? "-1");
    el.focus();
    el.scrollIntoView({ block: "start" });
    return true;
  }
  return false;
};
export default function PlatformChrome() {
  const [help, setHelp] = useState(false);
  const [pub, setPub] = useState<Pub | null>(null);
  useEffect(() => {
    apiFetch<Pub>("/registry-lms38/public-config")
      .then(setPub)
      .catch(() => undefined);
    const id = window.setInterval(
      () =>
        apiFetch<Pub>("/registry-lms38/public-config")
          .then(setPub)
          .catch(() => undefined),
      120_000,
    );
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    // personal choices, only when signed in
    if (!getToken()) return;
    apiFetch<Prefs>("/registry-lms38/accessibility")
      .then((p) => {
        const r = document.documentElement;
        r.classList.toggle("a11y-underline", !!p.underlineLinks);
        r.classList.toggle(
          "a11y-contrast",
          r.classList.contains("a11y-contrast") || !!p.highContrast,
        );
        r.classList.toggle(
          "a11y-reduce-motion",
          r.classList.contains("a11y-reduce-motion") || !!p.reducedMotion,
        );
        if (p.fontScale && p.fontScale !== 1 && !r.style.fontSize)
          r.style.fontSize = `${Math.round(16 * p.fontScale)}px`;
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const typing = (t: EventTarget | null) =>
      t instanceof HTMLElement &&
      (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setHelp(false);
      if (e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        focusFirst("main, [role=main], #main-content");
      } else if (e.altKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        focusFirst("nav a, nav button, [role=navigation] a");
      } else if (e.altKey && e.key === "/") {
        e.preventDefault();
        focusFirst("input[type=search], input[placeholder*=earch]");
      } else if (e.key === "?" && !typing(e.target)) setHelp((h) => !h);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const m = pub?.maintenance;
  return (
    <>
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          focusFirst("main, [role=main], #main-content");
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-sm focus:bg-navy focus:px-3 focus:py-2 focus:text-paper"
      >
        Skip to main content
      </a>
      {m?.inMaintenance && (
        <div role="alert" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          {m.message ?? "The system is under maintenance."}
          {m.endsAt
            ? ` Expected back ${new Date(m.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
            : ""}
        </div>
      )}
      {!m?.inMaintenance && m?.nextWindow && (
        <div role="status" className="bg-sky-50 px-4 py-1.5 text-center text-xs text-sky-900">
          Planned maintenance {new Date(m.nextWindow.startsAt).toLocaleString()}:{" "}
          {m.nextWindow.message}
        </div>
      )}
      <ContextualHelpDrawer open={help} onClose={() => setHelp(false)} />
      <LiveAnnouncer />
      <ProductTip />
      <FeedbackWidget />
    </>
  );
}
