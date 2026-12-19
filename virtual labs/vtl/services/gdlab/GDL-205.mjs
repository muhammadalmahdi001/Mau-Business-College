import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const hex2 = (h) => {
    need(/^#[0-9a-fA-F]{6}$/.test(h), `colour "${h}" must be #rrggbb`);
    return [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  },
  lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  },
  gam = (c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(255 * Math.min(1, Math.max(0, v)));
  },
  hx = (c) => "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");
const toOk = ([r, g, b]) => {
  const R = lin(r),
    G = lin(g),
    B = lin(b),
    l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B),
    m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B),
    s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const fromOk = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export default svc({
  id: "GDL-205",
  lab: "GDLAB",
  title:
    "Colour gradient generator: sRGB vs OKLab interpolation, perceptual smoothness & CSS output",
  summary:
    "Interpolates between colour stops in gamma-encoded sRGB, linear light and the perceptual OKLab space, shows why sRGB blends go muddy or dark in the middle, measures the lightness smoothness of each ramp and outputs ready-to-use CSS linear-gradient code and an SVG strip comparing the three.",
  fields: [f("stops", "json", ["#0057b8", "#ffd100"]), f("steps", "number", 9)],
  run(i) {
    need(
      Array.isArray(i.stops) &&
        i.stops.length >= 2 &&
        i.stops.length <= 6 &&
        Number.isInteger(i.steps) &&
        i.steps >= 3 &&
        i.steps <= 33,
      "2-6 stops (#rrggbb), steps 3-33",
    );
    const C = i.stops.map(hex2),
      at = (mode, t) => {
        const seg = (C.length - 1) * t,
          k = Math.min(C.length - 2, Math.floor(seg)),
          u = seg - k,
          a = C[k],
          b = C[k + 1];
        if (mode === "srgb") return a.map((x, j) => Math.round(x + (b[j] - x) * u));
        if (mode === "linear") return a.map((x, j) => gam(lin(x) + (lin(b[j]) - lin(x)) * u));
        const A = toOk(a),
          B = toOk(b);
        return fromOk(A.map((x, j) => x + (B[j] - x) * u));
      },
      modes = ["srgb", "linear", "oklab"],
      ramps = Object.fromEntries(
        modes.map((m) => [m, Array.from({ length: i.steps }, (_, s) => at(m, s / (i.steps - 1)))]),
      ),
      rough = (r) => {
        const L = r.map((c) => toOk(c)[0]),
          d = L.slice(1).map((x, k) => x - L[k]),
          mean = d.reduce((a, b) => a + b, 0) / d.length;
        return Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
      },
      mid = (m) => at(m, 0.5);
    const out = modes.map((m) => ({
        space: {
          srgb: "sRGB (gamma-encoded, what CSS does by default)",
          linear: "linear light (physically correct mixing)",
          oklab: "OKLab (perceptually uniform)",
        }[m],
        colours: ramps[m].map(hx),
        midpoint: hx(mid(m)),
        midpointLuminance: round(lum(mid(m)), 3),
        lightnessUnevenness: round(rough(ramps[m]) * 100, 3),
      })),
      best = [...out].sort((a, b) => a.lightnessUnevenness - b.lightnessUnevenness)[0],
      w = 360,
      h = 24;
    return {
      stops: i.stops,
      results: out,
      smoothest: best.space,
      cssSrgb: `linear-gradient(90deg, ${i.stops.join(", ")})`,
      cssOklab: `linear-gradient(in oklab 90deg, ${i.stops.join(", ")})`,
      cssExplicitStops: `linear-gradient(90deg, ${ramps.oklab.map((c, k) => `${hx(c)} ${Math.round((k / (i.steps - 1)) * 100)}%`).join(", ")})`,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h * 3 + 8}" width="100%">${modes.map((m, r) => ramps[m].map((c, k) => `<rect x="${(k * w) / i.steps}" y="${r * (h + 4)}" width="${w / i.steps + 0.5}" height="${h}" fill="${hx(c)}"/>`).join("")).join("")}</svg>`,
      note: 'Blue to yellow in sRGB passes through a dull grey; OKLab keeps chroma and lightness changing evenly. Row order in the SVG: sRGB, linear, OKLab. Modern CSS supports "in oklab" interpolation directly.',
    };
  },
});
