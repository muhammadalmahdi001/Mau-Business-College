import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  },
  gam = (c) =>
    Math.round(
      255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)),
    );
const toLab = ([r, g, b]) => {
  const R = lin(r),
    G = lin(g),
    B = lin(b),
    X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047,
    Y = 0.2126 * R + 0.7152 * G + 0.0722 * B,
    Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883,
    h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
};
const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]),
  hex = (c) => "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");
export default svc({
  id: "GDL-202",
  lab: "GDLAB",
  title:
    "Brand palette extraction: k-means in CIE Lab, dominant colours & WCAG contrast of text pairs",
  summary:
    "Clusters pixel colours with k-means in perceptual CIE Lab space (so clusters match what the eye separates), returns the dominant colours with their share, picks the best readable text colour for each by WCAG contrast ratio and reports which colour pairs pass AA and AAA, as a designer checks a logo or poster palette.",
  fields: [f("pixels", "json", []), f("k", "number", 4), f("seed", "text", "pal-1")],
  run(i) {
    let px = i.pixels;
    if (!Array.isArray(px) || !px.length) {
      const r = rng(i.seed),
        base = [
          [17, 64, 109],
          [243, 156, 18],
          [236, 240, 241],
          [192, 57, 43],
          [20, 20, 24],
        ],
        wt = [0.35, 0.15, 0.3, 0.1, 0.1];
      px = Array.from({ length: 1500 }, () => {
        let u = r(),
          k = 0;
        while (k < 4 && u > wt[k]) {
          u -= wt[k];
          k++;
        }
        return base[k].map((c) => Math.min(255, Math.max(0, Math.round(c + 8 * r.norm()))));
      });
    }
    need(
      px.length >= 20 &&
        px.length <= 100000 &&
        px.every(
          (p) => p.length === 3 && p.every((c) => Number.isInteger(c) && c >= 0 && c <= 255),
        ) &&
        Number.isInteger(i.k) &&
        i.k >= 2 &&
        i.k <= 12,
      "pixels as [r,g,b] 0-255 (>= 20); k 2-12",
    );
    const L = px.map(toLab),
      r = rng(i.seed + "k"),
      idx = [r.int(0, L.length - 1)];
    while (idx.length < i.k) {
      let best = -1,
        bd = -1;
      L.forEach((p, q) => {
        const d = Math.min(
          ...idx.map((c) => (p[0] - L[c][0]) ** 2 + (p[1] - L[c][1]) ** 2 + (p[2] - L[c][2]) ** 2),
        );
        if (d > bd) {
          bd = d;
          best = q;
        }
      });
      idx.push(best);
    }
    let C = idx.map((q) => [...L[q]]),
      lab = Array(L.length).fill(0),
      it = 0;
    for (; it < 50; it++) {
      let moved = 0;
      L.forEach((p, q) => {
        let b = 0,
          bd = Infinity;
        C.forEach((c, z) => {
          const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
          if (d < bd) {
            bd = d;
            b = z;
          }
        });
        if (lab[q] !== b) {
          lab[q] = b;
          moved++;
        }
      });
      C = C.map((c, z) => {
        const m = L.filter((_, q) => lab[q] === z);
        return m.length ? [0, 1, 2].map((j) => m.reduce((s, p) => s + p[j], 0) / m.length) : c;
      });
      if (!moved) break;
    }
    const pal = C.map((_, z) => {
        const m = px.filter((_, q) => lab[q] === z);
        if (!m.length) return null;
        const rgb = [0, 1, 2].map((j) => Math.round(m.reduce((s, p) => s + p[j], 0) / m.length));
        return {
          hex: hex(rgb),
          rgb,
          sharePct: round((m.length / px.length) * 100, 1),
          luminance: round(lum(rgb), 3),
        };
      })
        .filter(Boolean)
        .sort((a, b) => b.sharePct - a.sharePct),
      cr = (a, b) => {
        const x = Math.max(a, b),
          y = Math.min(a, b);
        return (x + 0.05) / (y + 0.05);
      };
    for (const p of pal) {
      const w = cr(p.luminance, 1),
        bk = cr(p.luminance, 0);
      p.bestTextColour = w >= bk ? "#ffffff" : "#000000";
      p.contrastWithBest = round(Math.max(w, bk), 2);
      p.wcag =
        p.contrastWithBest >= 7
          ? "AAA"
          : p.contrastWithBest >= 4.5
            ? "AA"
            : p.contrastWithBest >= 3
              ? "AA large text only"
              : "FAIL";
    }
    const pairs = [];
    for (let a = 0; a < pal.length; a++)
      for (let b = a + 1; b < pal.length; b++) {
        const c = cr(pal[a].luminance, pal[b].luminance);
        pairs.push({
          pair: `${pal[a].hex} on ${pal[b].hex}`,
          contrast: round(c, 2),
          level: c >= 7 ? "AAA" : c >= 4.5 ? "AA" : c >= 3 ? "large text only" : "FAIL",
        });
      }
    return {
      pixels: px.length,
      iterations: it + 1,
      palette: pal,
      textPairs: pairs.sort((a, b) => b.contrast - a.contrast),
      usablePairsForBodyText: pairs.filter((p) => p.contrast >= 4.5).length,
      note: "Lab distance approximates perceived difference far better than RGB. WCAG 2.x requires 4.5:1 for body text (3:1 for large text); never rely on colour alone to convey meaning.",
    };
  },
});
