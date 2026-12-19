import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const hex = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h);
  need(m, `"${h}" is not a 6-digit hex colour`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (r, g, b) =>
  "#" +
  [r, g, b]
    .map((x) =>
      Math.round(Math.max(0, Math.min(255, x)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase();
const rgb2hsl = ([r, g, b]) => {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx + mn) / 2,
    d = mx - mn;
  let h = 0,
    s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, l];
};
const hsl2rgb = (h, s, l) => {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2,
    [r, g, b] =
      h < 60
        ? [c, x, 0]
        : h < 120
          ? [x, c, 0]
          : h < 180
            ? [0, c, x]
            : h < 240
              ? [0, x, c]
              : h < 300
                ? [x, 0, c]
                : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
};
const rgb2cmyk = ([r, g, b]) => {
  const k = 1 - Math.max(r, g, b) / 255;
  return k === 1
    ? [0, 0, 0, 100]
    : [0, 1, 2]
        .map((i) => round(((1 - [r, g, b][i] / 255 - k) / (1 - k)) * 100, 1))
        .concat(round(k * 100, 1));
};
export default svc({
  id: "GDL-101",
  lab: "GDLAB",
  title: "Colour space converter & harmony generator (RGB, HSL, CMYK)",
  summary:
    "Converts a colour between HEX, RGB, HSL and naive CMYK, and generates complementary, analogous, triadic, split-complementary and tetradic harmonies by rotating hue, with swatch SVG.",
  fields: [
    f("color", "text", "#1E6FB8"),
    f("harmony", "text", "triadic", "complementary | analogous | triadic | split | tetradic"),
  ],
  run(i) {
    const rgb = hex(i.color),
      [h, s, l] = rgb2hsl(rgb),
      rot = {
        complementary: [180],
        analogous: [-30, 30],
        triadic: [120, 240],
        split: [150, 210],
        tetradic: [90, 180, 270],
      }[i.harmony];
    need(rot, "harmony: complementary|analogous|triadic|split|tetradic");
    const set = [rgb, ...rot.map((d) => hsl2rgb(h + d, s, l))].map((c) => toHex(...c));
    const svg = `<svg viewBox="0 0 ${set.length * 80} 70" xmlns="http://www.w3.org/2000/svg">${set.map((c, k) => `<rect x="${k * 80}" y="0" width="80" height="50" fill="${c}"/><text x="${k * 80 + 40}" y="64" text-anchor="middle" font-size="11" fill="currentColor">${c}</text>`).join("")}</svg>`;
    return {
      hex: toHex(...rgb),
      rgb,
      hsl: { h: round(h, 1), sPct: round(s * 100, 1), lPct: round(l * 100, 1) },
      cmykNaive: rgb2cmyk(rgb),
      harmony: i.harmony,
      palette: set,
      svg,
      caution:
        "CMYK here is the naive mathematical conversion: real print output depends on the ICC profile of the press and paper (see GDL-102).",
    };
  },
});
