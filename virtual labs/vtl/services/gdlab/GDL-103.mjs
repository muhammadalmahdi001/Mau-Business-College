import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "GDL-103",
  lab: "GDLAB",
  title: "Modular type scale & vertical rhythm generator",
  summary:
    "Generates a modular type scale from a base size and ratio (or named musical ratio), snaps line-heights to a baseline grid, returns CSS custom properties and a specimen SVG.",
  fields: [
    f("basePx", "number", 16),
    f(
      "ratio",
      "text",
      "major third",
      "minor second | major second | minor third | major third | perfect fourth | perfect fifth | golden | or a number",
    ),
    f("stepsUp", "number", 5),
    f("stepsDown", "number", 2),
    f("baselinePx", "number", 4),
    f("lineHeight", "number", 1.5),
  ],
  run(i) {
    const R = {
        "minor second": 1.067,
        "major second": 1.125,
        "minor third": 1.2,
        "major third": 1.25,
        "perfect fourth": 1.333,
        "perfect fifth": 1.5,
        golden: 1.618,
      },
      r = R[i.ratio] ?? Number(i.ratio);
    need(
      r > 1 && r < 3 && i.basePx > 0 && i.stepsUp <= 10 && i.stepsDown <= 5,
      "ratio 1-3, steps within limits",
    );
    const rows = [];
    for (let s = -i.stepsDown; s <= i.stepsUp; s++) {
      const px = i.basePx * r ** s,
        lh = Math.max(i.baselinePx, Math.round((px * i.lineHeight) / i.baselinePx) * i.baselinePx);
      rows.push({
        step: s,
        name: s === 0 ? "base" : s > 0 ? `+${s}` : `${s}`,
        px: round(px, 2),
        rem: round(px / 16, 3),
        lineHeightPx: lh,
        lineHeightRatio: round(lh / px, 2),
      });
    }
    const y = [];
    let acc = 10;
    const svg = `<svg viewBox="0 0 460 ${rows.reduce((a, x) => a + x.px * 1.3 + 4, 20)}" xmlns="http://www.w3.org/2000/svg">${[
      ...rows,
    ]
      .reverse()
      .map((x) => {
        acc += x.px * 1.2 + 4;
        return `<text x="6" y="${acc}" font-size="${x.px}" fill="currentColor">Aa ${x.name} ${x.px}px</text>`;
      })
      .join("")}</svg>`;
    return {
      ratio: r,
      scale: rows,
      css:
        ":root{" +
        rows
          .map((x) => `--step-${x.name.replace("+", "p").replace("-", "m")}:${x.rem}rem;`)
          .join("") +
        "}",
      svg,
      tip: "Smaller ratios suit dense UI, larger ones suit editorial headings; every line-height is a multiple of the baseline so text on adjacent columns aligns.",
    };
  },
});
