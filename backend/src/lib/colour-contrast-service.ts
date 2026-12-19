// A42 ACC007 — colour-contrast checks. A pure WCAG ratio checker for any two colours, and an audit of the design tokens and of the translucent text classes (text-ink/60 …) against the paper background.
import {
  checkPairs,
  contrastRatio,
  contrastLevel,
  tailwindColours,
  cssColourTokens,
  blend,
  type Pair,
} from "./a42-acc-rules.js";
import { sourceFile, sourceAvailable, mustViewA11y, fail, type Actor } from "./a42-kit.js";
import { walk, read } from "./ui-source-kit.js";
export function check(fg: string, bg: string, large = false) {
  const r = contrastRatio(fg, bg);
  if (r == null) return fail(400, "Use colours like #1a2b3c, #fff or rgb(10, 20, 30).");
  return {
    fg,
    bg,
    ratio: r,
    level: contrastLevel(r, large),
    passesAA: r >= (large ? 3 : 4.5),
    needs: large ? 3 : 4.5,
  };
}
const tokens = (selector = ":root") =>
  cssColourTokens(sourceFile("styles/index.css") ?? "", selector);
void tailwindColours;
export function opacityClasses() {
  if (!sourceAvailable()) return null;
  const colours = tokens();
  const ink = colours.ink ?? "#14181b",
    paper = colours.paper ?? "#ffffff";
  const use = new Map<number, number>();
  for (const f of walk("", [".tsx"]))
    for (const m of (read(f) ?? "").matchAll(/text-ink\/(\d{2})\b/g))
      use.set(Number(m[1]), (use.get(Number(m[1])) ?? 0) + 1);
  const css = sourceFile("styles/index.css") ?? "";
  const floorMatch = /\.text-ink\\\/55[^{]*\{[^}]*rgb\(var\(--c-ink\) \/ ([0-9.]+)\)/.exec(css);
  const floor = floorMatch ? Number(floorMatch[1]) : null;
  const rows = [...use]
    .sort((a, b) => a[0] - b[0])
    .map(([pctOpacity, uses]) => {
      const eff =
        floor != null && pctOpacity <= 55 ? Math.max(pctOpacity / 100, floor) : pctOpacity / 100;
      const fg = blend(ink, paper, eff)!;
      const ratio = contrastRatio(fg, paper)!;
      return {
        class: `text-ink/${pctOpacity}`,
        uses,
        ratio,
        floorApplied: floor != null && pctOpacity <= 55,
        passesAA: ratio >= 4.5,
      };
    });
  return {
    ink,
    paper,
    rows,
    failingUses: rows.filter((r) => !r.passesAA).reduce((s, r) => s + r.uses, 0),
  };
}
export function audit(actor: Actor) {
  mustViewA11y(actor);
  const c = sourceAvailable() ? tokens() : {};
  const bg = c.paper ?? "#ffffff";
  const pairs: Pair[] = Object.entries(c)
    .filter(([k]) => ["ink", "navy"].includes(k))
    .map(([name, fg]) => ({ name: `${name} text on paper`, fg, bg }));
  const dark = sourceAvailable() ? tokens(".dark") : {};
  if (dark.paper)
    for (const [name, fg] of Object.entries(dark))
      if (["ink", "navy"].includes(name))
        pairs.push({ name: `dark ${name} text on paper`, fg, bg: dark.paper });
  return {
    available: sourceAvailable(),
    tokens: checkPairs(pairs),
    textOpacity: opacityClasses(),
    note: "Computed from the design tokens with the WCAG relative-luminance formula; it covers text on the paper background, not every combination on screen.",
  };
}
