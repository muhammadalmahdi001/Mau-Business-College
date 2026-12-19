// Applies theme, density and motion preferences to <html>. "system" follows the OS live.
let pref = {
  theme: "system",
  density: "comfortable",
  reducedMotion: false,
  fontScale: 100,
  contrast: "normal",
  font: "system",
};
let mq = null;
let bound = false;

function resolve() {
  const shared = window.MAU ? window.MAU.isDark() : null; // the portal's light/dark choice (kvbdtc_theme) wins while the learner pref is "system"
  const dark =
    pref.theme === "dark" ||
    (pref.theme === "system" && (shared !== null ? shared : !!mq && mq.matches));
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
  root.dataset.density = pref.density === "compact" ? "compact" : "comfortable";
  root.style.setProperty("--font-scale", String((pref.fontScale || 100) / 100));
  if (pref.contrast === "high") root.dataset.contrast = "high";
  else delete root.dataset.contrast;
  if (pref.font === "readable") root.dataset.font = "readable";
  else delete root.dataset.font;
  if (pref.reducedMotion) root.dataset.motion = "reduce";
  else delete root.dataset.motion;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#121619" : "#1B3A4B");
}

export function applyPrefs(p = {}) {
  pref = { ...pref, ...p };
  if (!bound && typeof window.matchMedia === "function") {
    mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener?.("change", resolve);
    bound = true;
  }
  resolve();
  return pref;
}

export const currentTheme = () => document.documentElement.dataset.theme || "light";
export const prefs = () => ({ ...pref });
