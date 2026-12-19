import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import {
  parseProfile,
  matrixTrc,
  rgbToXyz,
  xyzToRgb,
  xyzToLab,
  labToXyz,
  deltaE2000,
  Device,
  bpcXyz,
  buildSrgbProfile,
  buildCmykProfile,
  D50,
} from "../../core/lib/icc.mjs";
const load = (b64, dflt, kind) => {
  if (!b64.trim()) return { p: parseProfile(dflt()), synthetic: true };
  let buf;
  try {
    buf = Buffer.from(b64.trim(), "base64");
  } catch {
    throw new Error("profile is not valid base64");
  }
  need(
    buf.length >= 132 && buf.length <= 12e6,
    `${kind} profile must be a base64 ICC file of at most 12 MB`,
  );
  return { p: parseProfile(buf), synthetic: false };
};
const hex = (v) =>
  typeof v === "string"
    ? /^#?[0-9a-f]{6}$/i.test(v)
      ? [1, 3, 5].map((k) => parseInt(v.replace("#", "").slice(k - 1, k + 1), 16))
      : null
    : v;
const summary = (p) => ({
  description: p.description || null,
  iccVersion: p.version,
  deviceClass: p.cls,
  colourSpace: p.space,
  pcs: p.pcs,
  tags: Object.keys(p.tags),
  hasMatrixTrc: !!matrixTrc(p),
  lutTags: ["A2B0", "A2B1", "A2B2", "B2A0", "B2A1", "B2A2"]
    .filter((t) => p.tags[t])
    .map((t) => `${t}:${p.tags[t].type}`),
});
function printer(p, intent) {
  const d = new Device(p, intent === "perceptual" ? 0 : 1),
    white = labToXyz(d.toLab(new Array(d.n).fill(0)));
  if (intent !== "perceptual") {
    const raw = d.toLab.bind(d);
    d.toLab = (v) => xyzToLab(labToXyz(raw(v)).map((x, k) => (x * D50[k]) / white[k]));
  }
  d.paperWhiteXyz = white;
  return d;
}
export default svc({
  id: "GDL-301",
  lab: "GDLAB",
  title:
    "Colour-managed CMYK proofing with ICC profiles: soft proof, gamut warnings and ink limits",
  summary:
    "Reads real ICC profiles (header, tag table, matrix/TRC RGB profiles, lut8/lut16 printer tables with multilinear CLUT interpolation) and uses them to answer the question every designer has before sending a job to press: what will this colour actually print as? Each RGB colour is converted to CMYK by inverting the printer profile's own table under a total-ink limit, with relative-colorimetric or perceptual intent and optional black-point compensation; the service reports the CMYK percentages, the Lab the press will produce, the CIEDE2000 error, an in-gamut/out-of-gamut verdict, the soft-proof colour as it will look on paper and the share of the sRGB gamut the press can reproduce. Use your printer's profile (base64 of the .icc file) or the built-in synthetic teaching profiles.",
  stateful: false,
  untested:
    "no real press ICC profile (e.g. FOGRA39 / SWOP / GRACoL) and no calibrated proofing hardware were available: the engine is verified on synthetic sRGB and CMYK profiles built to the ICC format, against published CIEDE2000 test values and an analytic press model; version-4 lutAToB (mAB) tables, named-colour and device-link profiles are not supported, and on-screen soft-proof accuracy depends on a calibrated display.",
  fields: [
    f("action", "text", "demo", "demo | inspect | convert | gamut", [
      "demo",
      "inspect",
      "convert",
      "gamut",
    ]),
    f("sourceProfile", "area", "", "base64 ICC of the RGB colour space (empty = built-in sRGB)"),
    f(
      "printerProfile",
      "area",
      "",
      "base64 ICC of the press/paper (empty = built-in synthetic CMYK)",
    ),
    f(
      "colors",
      "json",
      [
        [255, 255, 255],
        [0, 0, 0],
        [128, 128, 128],
        [200, 30, 40],
        [30, 160, 70],
        [20, 40, 220],
        "#f58220",
        [224, 172, 150],
      ],
      "RGB 0-255 triples or #rrggbb",
    ),
    f("intent", "text", "relative", "relative | perceptual", ["relative", "perceptual"]),
    f("bpc", "text", "yes", "black-point compensation", ["yes", "no"]),
    f("maxInkPercent", "number", 300, "total ink limit (TAC) 150-400"),
    f("gamutSteps", "number", 3, "gamut: grid points per RGB axis, 2-6"),
  ],
  run(i) {
    const src = load(i.sourceProfile, buildSrgbProfile, "source"),
      prn = load(i.printerProfile, buildCmykProfile, "printer");
    need(
      i.maxInkPercent >= 150 && i.maxInkPercent <= 400 && i.gamutSteps >= 2 && i.gamutSteps <= 6,
      "maxInkPercent 150-400, gamutSteps 2-6",
    );
    if (i.action === "inspect")
      return {
        source: { ...summary(src.p), synthetic: src.synthetic },
        printer: { ...summary(prn.p), synthetic: prn.synthetic },
      };
    const mt = matrixTrc(src.p);
    need(
      mt,
      "the source profile must be a matrix/TRC RGB profile (rXYZ, gXYZ, bXYZ, rTRC, gTRC, bTRC)",
    );
    need(src.p.space === "RGB", "source profile must be RGB");
    need(prn.p.space === "CMYK", "printer profile must be CMYK");
    const dev = printer(prn.p, i.intent),
      maxInk = i.maxInkPercent / 100,
      x = (maxInk - 1) / 3,
      blackXyz = labToXyz(dev.toLab([Math.min(1, x), Math.min(1, x), Math.min(1, x), 1])),
      usingBpc = i.bpc === "yes" && i.intent === "relative";
    const proof = (rgb) => {
      let xyz = rgbToXyz(
        mt,
        rgb.map((v) => v / 255),
      );
      if (usingBpc) xyz = bpcXyz(xyz, [0, 0, 0], blackXyz);
      const target = xyzToLab(xyz),
        r = dev.fromLab(target, { maxInk }),
        paper = xyzToRgb(mt, labToXyz(r.achievedLab));
      return { target, r, paper };
    };
    const row = (c) => {
      const rgb = hex(c);
      need(
        Array.isArray(rgb) &&
          rgb.length === 3 &&
          rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255),
        `colour ${JSON.stringify(c)} must be [r,g,b] 0-255 or #rrggbb`,
      );
      const { target, r, paper } = proof(rgb),
        ink = r.ink * 100;
      return {
        rgb,
        target: target.map((v) => round(v, 1)),
        cmykPercent: r.dev.map((v) => Math.round(v * 100)),
        totalInkPercent: Math.round(ink),
        pressLab: r.achievedLab.map((v) => round(v, 1)),
        deltaE2000: round(r.dE, 2),
        verdict:
          r.dE <= 1
            ? "matches"
            : r.dE <= 3
              ? "close"
              : "OUT OF GAMUT: the press cannot print this colour",
        softProofRgb: paper.rgb.map((v) => Math.round(v * 255)),
        warnings: [
          ink > i.maxInkPercent + 1 ? "over the ink limit" : null,
          r.dev[3] > 0.9 && r.dev[0] + r.dev[1] + r.dev[2] < 0.3
            ? "near-pure black: for small text use 100% K only to avoid registration blur"
            : null,
          r.dE > 3
            ? "the press will print a duller colour: consider a spot ink or accept the shift"
            : null,
        ].filter(Boolean),
      };
    };
    const gamut = () => {
      const n = i.gamutSteps;
      let ok = 0,
        close = 0,
        total = 0,
        worst = null;
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++)
          for (let c = 0; c < n; c++) {
            const rgb = [a, b, c].map((v) => Math.round((v / (n - 1)) * 255)),
              { r } = proof(rgb);
            total++;
            if (r.dE <= 3) ok++;
            if (r.dE <= 1) close++;
            if (!worst || r.dE > worst.dE) worst = { rgb, dE: round(r.dE, 1) };
          }
      return {
        grid: `${n}x${n}x${n} = ${total} colours`,
        reproducible: `${round((ok / total) * 100, 0)}%`,
        matchedWithin1dE: `${round((close / total) * 100, 0)}%`,
        hardestColour: worst,
      };
    };
    if (i.action === "gamut")
      return {
        printer: prn.p.description || "printer",
        intent: i.intent,
        bpc: usingBpc,
        ...gamut(),
      };
    const colors = Array.isArray(i.colors) ? i.colors : [];
    need(colors.length >= 1 && colors.length <= 60, "colors: 1-60");
    const rows = colors.map(row);
    const out = {
      source: src.p.description || "RGB",
      printer: prn.p.description || "printer",
      intent: i.intent,
      blackPointCompensation: usingBpc,
      inkLimitPercent: i.maxInkPercent,
      colours: rows,
      outOfGamut: rows.filter((r) => r.deltaE2000 > 3).length,
      note: "Soft-proof colours are only trustworthy on a calibrated display. Always confirm with a contract proof from the printer before a large run.",
    };
    if (i.action === "convert") return out;
    return {
      engineSelfCheck: {
        ciede2000_published_pairs: [
          [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
          [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
          [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
        ].map(([a, b, e]) => ({ computed: round(deltaE2000(a, b), 4), published: e })),
        sRGBwhiteLab: xyzToLab(rgbToXyz(mt, [1, 1, 1])).map((v) => round(v, 2)),
      },
      profiles: {
        source: { ...summary(src.p), synthetic: src.synthetic },
        printer: { ...summary(prn.p), synthetic: prn.synthetic },
      },
      ...out,
      gamutCoverage: gamut(),
      howToUseYourOwn:
        "Paste the base64 of your printer's .icc file into printerProfile (e.g. `base64 -w0 PSOcoated_v3.icc`).",
    };
  },
});
