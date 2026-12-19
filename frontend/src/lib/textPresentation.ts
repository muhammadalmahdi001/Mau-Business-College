// A42 ACC012 — applies the learner's saved text spacing, line length and font as CSS variables on <html>. The rules in styles/index.css (html.a11y-text …) read these variables.
import { apiFetch } from "./api";
export type TextPresentation = {
  letterSpacing: number;
  wordSpacing: number;
  paragraphSpacing: number;
  lineHeight: number;
  maxLineChars: number;
  fontFamily: string;
  textAlign: string;
};
type Resp = {
  settings: TextPresentation;
  cssVars: Record<string, string>;
  customised: boolean;
  meetsWcagTextSpacing: boolean;
};
const NAMES = [
  "--a11y-letter-spacing",
  "--a11y-word-spacing",
  "--a11y-paragraph-spacing",
  "--a11y-line-height",
  "--a11y-text-align",
  "--a11y-max-line",
  "--a11y-font",
];
export function applyTextPresentation(r: Pick<Resp, "cssVars" | "customised">) {
  const el = document.documentElement;
  for (const n of NAMES) el.style.removeProperty(n);
  if (!r.customised) {
    el.classList.remove("a11y-text");
    return;
  }
  for (const [k, v] of Object.entries(r.cssVars)) el.style.setProperty(k, v);
  el.classList.add("a11y-text");
}
export async function loadTextPresentation(): Promise<Resp | null> {
  try {
    const r = await apiFetch<Resp>("/registry-acc42/text-presentation");
    applyTextPresentation(r);
    return r;
  } catch {
    return null;
  }
}
