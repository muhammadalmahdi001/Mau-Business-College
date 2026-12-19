import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AIL-205",
  lab: "AILAB",
  title: "Byte-pair-encoding tokenizer: learn merges, encode text & compression ratio",
  summary:
    "Learns BPE merge rules from a training corpus by repeatedly merging the most frequent adjacent symbol pair (ties broken alphabetically for reproducibility), then encodes new text with the learned rules in training order, reporting tokens, token IDs, vocabulary growth and how compression improves with each merge.",
  fields: [
    f(
      "corpus",
      "area",
      "low low low low low lower lower newest newest newest newest newest newest widest widest widest",
    ),
    f("merges", "number", 10),
    f("encodeText", "text", "lowest newer"),
  ],
  run(i) {
    need(
      i.merges >= 1 && i.merges <= 200 && i.corpus.trim().length >= 5,
      "merges 1-200 and a corpus of some words",
    );
    const freq = new Map();
    for (const w of i.corpus.toLowerCase().split(/\s+/).filter(Boolean))
      freq.set(w, (freq.get(w) || 0) + 1);
    let words = [...freq].map(([w, c]) => ({ sym: [...w, "</w>"], c }));
    const rules = [],
      hist = [],
      size0 = words.reduce((s, w) => s + w.sym.length * w.c, 0);
    const vocab = new Set(words.flatMap((w) => w.sym));
    for (let m = 0; m < i.merges; m++) {
      const pc = new Map();
      for (const w of words)
        for (let k = 0; k + 1 < w.sym.length; k++) {
          const key = `${w.sym[k]}\u0000${w.sym[k + 1]}`;
          pc.set(key, (pc.get(key) || 0) + w.c);
        }
      if (!pc.size) break;
      const [key, cnt] = [...pc].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (cnt < 2) break;
      const [a, b] = key.split("\u0000"),
        nw = a + b;
      rules.push([a, b]);
      vocab.add(nw);
      for (const w of words) {
        const o = [];
        for (let k = 0; k < w.sym.length; k++) {
          if (k + 1 < w.sym.length && w.sym[k] === a && w.sym[k + 1] === b) {
            o.push(nw);
            k++;
          } else o.push(w.sym[k]);
        }
        w.sym = o;
      }
      hist.push({
        merge: m + 1,
        pair: `${a} + ${b}`,
        newToken: nw,
        pairFrequency: cnt,
        corpusTokens: words.reduce((s, w) => s + w.sym.length * w.c, 0),
      });
    }
    const ids = new Map([...vocab].sort().map((t, k) => [t, k])),
      enc = (w) => {
        let s = [...w, "</w>"];
        for (const [a, b] of rules) {
          const o = [];
          for (let k = 0; k < s.length; k++) {
            if (k + 1 < s.length && s[k] === a && s[k + 1] === b) {
              o.push(a + b);
              k++;
            } else o.push(s[k]);
          }
          s = o;
        }
        return s;
      };
    const out = i.encodeText
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => {
          const t = enc(w);
          return {
            word: w,
            tokens: t,
            ids: t.map((x) => (ids.has(x) ? ids.get(x) : -1)),
            unknownTokens: t.filter((x) => !ids.has(x)),
          };
        }),
      nTok = out.reduce((s, w) => s + w.tokens.length, 0),
      nChar = out.reduce((s, w) => s + w.word.length + 1, 0);
    return {
      distinctWords: freq.size,
      startingSymbols: size0,
      mergesLearned: rules.length,
      vocabularySize: vocab.size,
      mergeHistory: hist,
      corpusCompressionPct: round((1 - (hist.at(-1)?.corpusTokens ?? size0) / size0) * 100, 1),
      encoded: out,
      encodeCharsPerToken: nTok ? round(nChar / nTok, 2) : null,
      note: "Unknown pieces map to id -1: with byte-level BPE no input is ever unknown. More merges shorten sequences but enlarge the vocabulary: that trade-off sets model cost.",
    };
  },
});
