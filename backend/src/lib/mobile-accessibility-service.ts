// A42 ACC024 — mobile accessibility from the source: viewport meta (and no blocked pinch zoom), 44px touch targets on coarse pointers, no fixed pixel widths that force sideways scrolling, text that scales.
import {
  sourceAudit,
  sourceFile,
  sourceAvailable,
  mustViewA11y,
  type Actor,
  type SourceOpts,
} from "./a42-kit.js";
import { AUDITS } from "./a42-acc-rules.js";
export function audit(actor: Actor, o: SourceOpts = {}) {
  mustViewA11y(actor);
  const a = sourceAudit("mobile", o, [".tsx", ".css"]);
  if (!sourceAvailable()) return a;
  const html = AUDITS.mobile("index.html", sourceFile("../index.html") ?? "");
  const css = sourceFile("styles/index.css") ?? "";
  return {
    ...a,
    findings: [...html, ...a.findings],
    checks: [
      {
        check: "Viewport meta present",
        ok: /name=["']viewport["']/.test(sourceFile("../index.html") ?? ""),
      },
      {
        check: "44px touch targets for coarse pointers",
        ok: /pointer:\s*coarse[\s\S]*min-height:\s*44px/.test(css),
      },
      { check: "Low-bandwidth / data-saver mode exists", ok: !!sourceFile("lib/lowBandwidth.tsx") },
      {
        check: "Text scales with the root font size",
        ok: /a11y-font|fontSize|html\s*\{[^}]*font-size/.test(
          css + (sourceFile("lib/accessibility.ts") ?? ""),
        ),
      },
    ],
  };
}
