import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const lum = ([r, g, b]) => {
  const c = [r, g, b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const hex = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  need(m, `"${h}" is not a 6-digit hex`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
// Machado et al. 2009 severity-1.0 matrices (linear RGB)
const SIM = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const lin = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  },
  gam = (v) => {
    v = Math.max(0, Math.min(1, v));
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  };
const ratio = (a, b) => {
  const A = lum(a),
    B = lum(b);
  return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05);
};
export default svc({
  id: "GDL-107",
  lab: "GDLAB",
  title: "Accessible colour check: WCAG contrast & colour-blindness simulation",
  summary:
    "Computes WCAG contrast ratios for text/background pairs against AA and AAA, simulates protanopia, deuteranopia and tritanopia, and warns when two palette colours become indistinguishable for colour-blind viewers.",
  fields: [
    f("pairs", "json", [
      { fg: "#767676", bg: "#FFFFFF", label: "Grey body text" },
      { fg: "#1E6FB8", bg: "#FFFFFF", label: "Link" },
      { fg: "#FFFFFF", bg: "#F9A825", label: "White on amber" },
    ]),
    f("palette", "json", ["#D32F2F", "#388E3C", "#1E6FB8", "#F9A825"]),
  ],
  run(i) {
    const rows = i.pairs.map((p) => {
        const r = ratio(hex(p.fg), hex(p.bg));
        return {
          label: p.label,
          fg: p.fg,
          bg: p.bg,
          ratio: round(r, 2),
          normalTextAA: r >= 4.5,
          normalTextAAA: r >= 7,
          largeTextAA: r >= 3,
          uiComponentsAA: r >= 3,
          verdict: r >= 7 ? "AAA" : r >= 4.5 ? "AA" : r >= 3 ? "large text / UI only" : "FAIL",
        };
      }),
      sim = (c, m) => {
        const l = hex(c).map(lin);
        return m.map((row) => gam(row[0] * l[0] + row[1] * l[1] + row[2] * l[2]));
      },
      dE = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
      conflicts = [];
    for (const [name, m] of Object.entries(SIM)) {
      const s = i.palette.map((c) => sim(c, m));
      for (let a = 0; a < s.length; a++)
        for (let b = a + 1; b < s.length; b++) {
          const d = dE(s[a], s[b]);
          if (d < 60)
            conflicts.push({
              vision: name,
              colours: [i.palette[a], i.palette[b]],
              distance: round(d, 1),
              problem: "look nearly identical: add a second cue (shape, label, pattern)",
            });
        }
    }
    return {
      contrast: rows,
      simulations: Object.fromEntries(
        Object.keys(SIM).map((k) => [
          k,
          i.palette.map(
            (c) =>
              "#" +
              sim(c, SIM[k])
                .map((x) => x.toString(16).padStart(2, "0"))
                .join("")
                .toUpperCase(),
          ),
        ]),
      ),
      colourBlindConflicts: conflicts,
      advice: conflicts.length
        ? "Never rely on colour alone to carry meaning."
        : "Palette stays distinguishable under the simulated deficiencies.",
      reference:
        "Contrast formula per WCAG 2.x relative luminance; simulation uses Machado et al. (2009) matrices at full severity.",
    };
  },
});
