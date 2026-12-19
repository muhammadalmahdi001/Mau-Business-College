import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { chi2sf } from "../../core/stats.mjs";
const LEVELS = [16, 40, 64, 88, 112, 136, 160, 184, 208, 232];
const cover = (n, seed) => {
  const r = rng(seed);
  return Uint8Array.from(
    { length: n },
    () => LEVELS[Math.min(9, Math.floor(Math.abs(r.norm()) * 3.2))] + (r() < 0.04 ? 2 : 0),
  );
};
const pov = (b) => {
  const h = new Array(256).fill(0);
  for (const x of b) h[x]++;
  let s = 0,
    k = 0;
  for (let v = 0; v < 256; v += 2) {
    const e = (h[v] + h[v + 1]) / 2;
    if (e >= 4) {
      s += (h[v] - e) ** 2 / e;
      k++;
    }
  }
  return { stat: s, df: k - 1, pEmbedded: k > 1 ? chi2sf(s, k - 1) : null };
};
export default svc({
  id: "CYB-205",
  lab: "CYBLAB",
  title: "LSB steganography forensics: capacity, embed/extract, distortion & chi-square detection",
  summary:
    "Hides a short message in the least-significant bits of synthetic cover data (a defensive, forensic exercise: no real images are altered), extracts it back, measures capacity, changed samples and PSNR, then applies the Westfeld-Pfitzmann chi-square pairs-of-values test to show why heavy LSB embedding is statistically detectable.",
  fields: [
    f("message", "text", "meet at lab 3 after class"),
    f("coverSamples", "number", 4000),
    f("seed", "text", "cover-1"),
    f("fillRemainingWithRandomBits", "text", "yes", "pad to full capacity", ["yes", "no"]),
  ],
  run(i) {
    need(
      i.coverSamples >= 256 && i.coverSamples <= 200000 && i.message.length > 0,
      "cover 256-200000 samples, non-empty message",
    );
    const msg = Buffer.from(i.message, "utf8"),
      cap = i.coverSamples - 32;
    need(msg.length * 8 <= cap, `message needs ${msg.length * 8} bits but capacity is ${cap} bits`);
    const C = cover(i.coverSamples, i.seed),
      S = Uint8Array.from(C),
      bits = [];
    for (let k = 31; k >= 0; k--) bits.push((msg.length >> k) & 1);
    for (const b of msg) for (let k = 7; k >= 0; k--) bits.push((b >> k) & 1);
    const r = rng(i.seed + "-pad");
    if (i.fillRemainingWithRandomBits === "yes")
      while (bits.length < i.coverSamples) bits.push(r() < 0.5 ? 1 : 0);
    let changed = 0;
    bits.forEach((b, k) => {
      const n = (S[k] & 0xfe) | b;
      if (n !== S[k]) changed++;
      S[k] = n;
    });
    let len = 0;
    for (let k = 0; k < 32; k++) len = (len << 1) | (S[k] & 1);
    len >>>= 0;
    const out = [];
    for (let p = 0; p < len; p++) {
      let b = 0;
      for (let k = 0; k < 8; k++) b = (b << 1) | (S[32 + p * 8 + k] & 1);
      out.push(b);
    }
    const mse = changed / i.coverSamples,
      a = pov(C),
      b = pov(S);
    return {
      capacityBits: cap,
      capacityChars: Math.floor(cap / 8),
      messageBits: msg.length * 8,
      embeddedRatioPct: round(
        ((i.fillRemainingWithRandomBits === "yes" ? i.coverSamples : msg.length * 8 + 32) /
          i.coverSamples) *
          100,
        1,
      ),
      samplesChanged: changed,
      psnrDb: mse ? round(10 * Math.log10(255 ** 2 / mse), 2) : null,
      extracted: Buffer.from(out).toString("utf8"),
      extractionCorrect: Buffer.from(out).toString("utf8") === i.message,
      chiSquareTest: {
        cover: {
          statistic: round(a.stat, 1),
          df: a.df,
          probabilityEmbedded: a.pEmbedded === null ? null : round(a.pEmbedded, 4),
        },
        stego: {
          statistic: round(b.stat, 1),
          df: b.df,
          probabilityEmbedded: b.pEmbedded === null ? null : round(b.pEmbedded, 4),
        },
      },
      reading:
        "A high probability means the pair counts (2k, 2k+1) have been equalised, which natural data rarely shows: the signature of full-capacity LSB embedding. Short messages are far harder to detect with this test.",
    };
  },
});
