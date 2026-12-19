import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const lev = (a, b) => {
  const D = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) D[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      D[i][j] = Math.min(
        D[i - 1][j] + 1,
        D[i][j - 1] + 1,
        D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
  return D[a.length][b.length];
};
export default svc({
  id: "RM-106",
  lab: "RMLAB",
  title: "Digitisation quality: OCR character & word error rate and scan-spec check",
  summary:
    "Compares OCR output with a ground-truth transcription to compute character error rate (CER) and word error rate (WER), lists the commonest confusions, and checks scan resolution, bit depth and format against an archival specification.",
  fields: [
    f(
      "groundTruth",
      "area",
      "The Registrar certifies that Wanjiru Kamau completed the Diploma in 2025.",
    ),
    f("ocr", "area", "The Registrar certifles that Wanjiru Kamau compieted the Dipl0ma in 2O25."),
    f("scan", "json", {
      dpi: 300,
      bitDepth: 8,
      colour: "grey",
      format: "JPEG",
      compression: "lossy",
    }),
    f("spec", "json", { minDpi: 400, minBitDepth: 8, formats: ["TIFF", "PDF/A"], lossless: true }),
    f("maxCerPct", "number", 2),
    f("maxWerPct", "number", 5),
  ],
  run(i) {
    need(i.groundTruth.length > 0, "ground truth required");
    const g = i.groundTruth,
      o = i.ocr,
      cer = (lev(g, o) / g.length) * 100,
      gw = g.split(/\s+/),
      ow = o.split(/\s+/),
      wer = (lev(gw, ow) / gw.length) * 100,
      conf = {};
    const wr = Math.min(gw.length, ow.length);
    for (let k = 0; k < wr; k++)
      if (gw[k] !== ow[k] && gw[k].length === ow[k].length)
        for (let c = 0; c < gw[k].length; c++)
          if (gw[k][c] !== ow[k][c]) {
            const key = `${gw[k][c]}→${ow[k][c]}`;
            conf[key] = (conf[key] || 0) + 1;
          }
    const sp = [],
      s = i.scan,
      S = i.spec;
    if (s.dpi < S.minDpi) sp.push(`resolution ${s.dpi} dpi below ${S.minDpi}`);
    if (s.bitDepth < S.minBitDepth) sp.push(`bit depth ${s.bitDepth} below ${S.minBitDepth}`);
    if (!S.formats.includes(s.format))
      sp.push(`format ${s.format} not archival (${S.formats.join("/")})`);
    if (S.lossless && s.compression !== "lossless")
      sp.push("lossy compression is not allowed for archival masters");
    return {
      characterErrorRatePct: round(cer, 2),
      wordErrorRatePct: round(wer, 2),
      ocrAcceptable: cer <= i.maxCerPct && wer <= i.maxWerPct,
      wrongWords: gw
        .map((w, k) => [w, ow[k]])
        .filter(([a, b]) => a !== b)
        .map(([a, b]) => ({ expected: a, got: b })),
      commonestConfusions: Object.entries(conf).sort((a, b) => b[1] - a[1]),
      scanSpecCompliant: !sp.length,
      scanProblems: sp,
      advice: sp.length
        ? "Rescan to the archival specification: OCR accuracy and long-term preservation both depend on the master image."
        : "Scan meets specification.",
    };
  },
});
