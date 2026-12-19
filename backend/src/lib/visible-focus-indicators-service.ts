// A42 ACC006 — visible focus indicators: any place the focus outline is removed with no replacement, plus whether the global :focus-visible rule and the high-contrast focus ring exist.
import {
  sourceAudit,
  sourceFile,
  sourceAvailable,
  mustViewA11y,
  type Actor,
  type SourceOpts,
} from "./a42-kit.js";
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  const css = sourceAvailable() ? (sourceFile("styles/index.css") ?? "") : "";
  return {
    ...sourceAudit("focus", o, [".tsx", ".css"]),
    global: sourceAvailable()
      ? {
          focusVisibleRule: /:focus-visible/.test(css),
          highContrastRing: /a11y-contrast[^}]*focus-visible/.test(css),
        }
      : null,
  };
}
