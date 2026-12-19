import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Huffman coding (deterministic tie-breaks) + entropy bound, and raw media size calculators.
export default svc({
  id: "ICTL-109",
  lab: "ICTL",
  title: "Data compression: Huffman coding, entropy & media size calculator",
  summary:
    "Builds a Huffman code for your text, encodes and decodes it to prove losslessness, compares the result with fixed-length coding and the Shannon entropy bound, and computes uncompressed image, audio and video sizes and transfer times.",
  fields: [
    f("text", "area", "ABRACADABRA ARABIA ABBA"),
    f("image", "json", { width: 1920, height: 1080, bitsPerPixel: 24 }),
    f("audio", "json", { sampleRateHz: 44100, bitsPerSample: 16, channels: 2, seconds: 180 }),
    f("video", "json", { bitrateMbps: 5, seconds: 600 }),
    f("linkMbps", "number", 20),
  ],
  run(i) {
    const T = i.text;
    need(T.length >= 2 && T.length <= 20000, "text 2-20000 characters");
    const fr = new Map();
    for (const ch of T) fr.set(ch, (fr.get(ch) || 0) + 1);
    need(fr.size >= 2, "need at least 2 distinct symbols");
    let nodes = [...fr]
      .map(([s, w]) => ({ s, w, id: s.codePointAt(0) }))
      .sort((a, b) => a.w - b.w || a.id - b.id);
    let nid = 1e7;
    while (nodes.length > 1) {
      const [a, b] = nodes.splice(0, 2);
      nodes.push({ w: a.w + b.w, l: a, r: b, id: nid++ });
      nodes.sort((x, y) => x.w - y.w || x.id - y.id);
    }
    const code = {};
    const walk = (n, p) => {
      if (n.s !== undefined) code[n.s] = p;
      else {
        walk(n.l, p + "0");
        walk(n.r, p + "1");
      }
    };
    walk(nodes[0], "");
    const enc = [...T].map((c) => code[c]).join(""),
      inv = Object.fromEntries(Object.entries(code).map(([k, v]) => [v, k]));
    let cur = "",
      dec = "";
    for (const b of enc) {
      cur += b;
      if (inv[cur] !== undefined) {
        dec += inv[cur];
        cur = "";
      }
    }
    const n = [...T].length,
      H = -[...fr.values()].reduce((s, c) => s + (c / n) * Math.log2(c / n), 0),
      fixed = Math.ceil(Math.log2(fr.size)),
      img = i.image,
      aud = i.audio,
      vid = i.video;
    need(
      img.width > 0 &&
        img.height > 0 &&
        img.bitsPerPixel > 0 &&
        aud.sampleRateHz > 0 &&
        vid.bitrateMbps > 0 &&
        i.linkMbps > 0,
      "media parameters must be positive",
    );
    const imgB = (img.width * img.height * img.bitsPerPixel) / 8,
      audB = (aud.sampleRateHz * aud.bitsPerSample * aud.channels * aud.seconds) / 8,
      vidB = (vid.bitrateMbps * 1e6 * vid.seconds) / 8,
      tt = (b) => round((b * 8) / (i.linkMbps * 1e6), 1);
    return {
      codeTable: Object.entries(code)
        .map(([s, c]) => ({
          symbol: s === " " ? "(space)" : s === "\n" ? "(newline)" : s,
          count: fr.get(s),
          code: c,
          bits: c.length,
        }))
        .sort((a, b) => a.bits - b.bits || b.count - a.count),
      originalBits8: n * 8,
      fixedLengthBits: n * fixed,
      huffmanBits: enc.length,
      savingVs8bitPct: round((1 - enc.length / (n * 8)) * 100, 1),
      averageBitsPerSymbol: round(enc.length / n, 3),
      entropyBitsPerSymbol: round(H, 3),
      withinOneBitOfEntropy: enc.length / n < H + 1,
      losslessRoundTrip: dec === T,
      media: {
        imageMB: round(imgB / 1e6, 2),
        audioMB: round(audB / 1e6, 2),
        videoMB: round(vidB / 1e6, 2),
        transferSeconds: { image: tt(imgB), audio: tt(audB), video: tt(vidB) },
      },
      note: "Table size is not counted in huffmanBits: for tiny inputs the dictionary can cost more than it saves.",
    };
  },
});
