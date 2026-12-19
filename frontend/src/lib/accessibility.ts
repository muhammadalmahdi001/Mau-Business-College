// A10 (STU039/STU041/STU042) — apply the student's saved accessibility preferences to the whole app.
// They were stored and shown on the settings page but nothing read them, so a student who chose larger text or high
// contrast saw no change anywhere. The last known values are also kept in this browser so the page is right before the
// network answers (and offline). Storage may be blocked, so every access is guarded.
import { loadTextPresentation } from "./textPresentation"; // A42 ACC012
import { apiFetch } from "./api";

export type A11yPrefs = {
  fontSize: number;
  lineHeight: number;
  contrastMode: string;
  dyslexiaFriendlyFont: boolean;
  reducedMotion: boolean;
  screenReaderOptimized: boolean;
  lowBandwidthMode: boolean;
};
const KEY = "kvbdtc_a11y";
export const A11Y_EVENT = "kvbdtc:a11y";

/** Pure: the class names and CSS values a preference set maps to. */
export function a11yClasses(p: Partial<A11yPrefs>): string[] {
  return [
    p.contrastMode === "high" ? "a11y-contrast" : "",
    p.dyslexiaFriendlyFont ? "a11y-dyslexia" : "",
    p.reducedMotion ? "a11y-reduce-motion" : "",
    p.screenReaderOptimized ? "a11y-sr" : "",
    p.lowBandwidthMode ? "a11y-lowbw" : "",
  ].filter(Boolean);
}
const ALL = ["a11y-contrast", "a11y-dyslexia", "a11y-reduce-motion", "a11y-sr", "a11y-lowbw"];

export function applyAccessibility(p: Partial<A11yPrefs>) {
  const root = document.documentElement;
  root.classList.remove(...ALL);
  root.classList.add(...a11yClasses(p));
  const size = [14, 16, 18, 20].includes(Number(p.fontSize)) ? Number(p.fontSize) : 16;
  root.style.fontSize = size === 16 ? "" : `${size}px`;
  const lh = [1.5, 1.8, 2].includes(Number(p.lineHeight)) ? Number(p.lineHeight) : 1.5;
  root.style.setProperty("--a11y-line-height", String(lh));
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(A11Y_EVENT, { detail: p }));
}

export function storedAccessibility(): Partial<A11yPrefs> | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Partial<A11yPrefs>) : null;
  } catch {
    return null;
  }
}

/** Apply what this browser last knew straight away, then refresh from the account. Signed-out visitors keep the defaults. */
export async function loadAndApplyAccessibility() {
  const known = storedAccessibility();
  if (known) applyAccessibility(known);
  try {
    applyAccessibility(await apiFetch<A11yPrefs>("/accessibility/preferences"));
  } catch {
    /* signed out or offline: keep what we have */
  }
  void loadTextPresentation(); // A42 ACC012
}

export function clearAccessibility() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  applyAccessibility({});
}
