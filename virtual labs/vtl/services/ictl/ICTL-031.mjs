import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
const lin = (h) => {
    const [r, g, b] = [1, 3, 5]
      .map((k) => parseInt(h.slice(k, k + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  },
  cr = (a, b) => {
    const [x, y] = [lin(a), lin(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  },
  hex = (s) => {
    need(/^#[0-9a-fA-F]{6}$/.test(s), `Colour must be #RRGGBB, got ${s}`);
    return s.toLowerCase();
  };
export default svc({
  id: "ICTL-031",
  lab: "ICTL",
  title: "Accessibility contrast checker (WCAG 2.x)",
  summary:
    "Computes contrast ratio for text/background pairs, grades AA/AAA for normal and large text and UI components, and suggests the closest passing foreground shade.",
  fields: [
    f("pairs", "json", [
      { label: "Body text", fg: "#777777", bg: "#ffffff" },
      { label: "Button", fg: "#ffffff", bg: "#2a6fdb" },
      { label: "Placeholder", fg: "#aaaaaa", bg: "#ffffff" },
    ]),
    f("target", "text", "AA"),
  ],
  run(i) {
    need(["AA", "AAA"].includes(i.target), "target AA or AAA");
    const need4 = i.target === "AA" ? 4.5 : 7;
    const results = i.pairs.map((p) => {
      const fg = hex(p.fg),
        bg = hex(p.bg),
        r = cr(fg, bg);
      let sug = null;
      if (r < need4) {
        const dir = lin(bg) > 0.4 ? -1 : 1;
        for (let s = 1; s <= 255 && !sug; s++) {
          const c = [1, 3, 5].map((k) =>
            Math.max(0, Math.min(255, parseInt(fg.slice(k, k + 2), 16) + dir * s)),
          );
          const h = "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");
          if (cr(h, bg) >= need4) sug = h;
        }
      }
      return {
        label: p.label,
        ratio: round(r, 2),
        normalTextAA: r >= 4.5,
        normalTextAAA: r >= 7,
        largeTextAA: r >= 3,
        largeTextAAA: r >= 4.5,
        uiComponentAA: r >= 3,
        passesTarget: r >= need4,
        suggestedForeground: sug,
      };
    });
    return {
      summary: {
        target: i.target,
        requiredRatio: need4,
        pairsChecked: results.length,
        failing: results.filter((r) => !r.passesTarget).map((r) => r.label),
      },
      results,
    };
  },
});
