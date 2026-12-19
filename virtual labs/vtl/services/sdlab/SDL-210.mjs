import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const KW = new Set(
  "function return if else for while const let var class new import export from async await try catch throw switch case break continue def lambda in not and or is None True False print".split(
    " ",
  ),
);
const toks = (src) => {
  const out = [];
  String(src)
    .split("\n")
    .forEach((ln, k) => {
      const re =
        /\/\/.*|#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\d+\.?\d*|[A-Za-z_$][\w$]*|[^\s\w]/g;
      let m;
      while ((m = re.exec(ln))) {
        const t = m[0];
        if (t.startsWith("//") || t.startsWith("#")) continue;
        out.push({
          t: /^["']/.test(t)
            ? "STR"
            : /^\d/.test(t)
              ? "NUM"
              : /^[A-Za-z_$]/.test(t) && !KW.has(t)
                ? "ID"
                : t,
          line: k + 1,
        });
      }
    });
  return out;
};
export default svc({
  id: "SDL-210",
  lab: "SDLAB",
  title: "Code clone detector: normalised token k-grams, rolling hash and duplicated line ranges",
  summary:
    "Normalises identifiers, numbers and strings so renamed copy-paste still matches, hashes every window of k tokens with a Rabin-Karp rolling hash, merges overlapping matches into clone fragments across files and reports line ranges, similarity percentage and a refactoring hint.",
  fields: [
    f("k", "number", 12, "window length in tokens"),
    f("files", "json", {
      "a.js":
        'function total(items) {\n  let sum = 0;\n  for (const it of items) {\n    if (it.price > 0) { sum += it.price * it.qty; }\n  }\n  return sum;\n}\nfunction hello() { return "hi"; }',
      "b.js":
        "function cost(rows) {\n  let acc = 0;\n  for (const r of rows) {\n    if (r.amount > 0) { acc += r.amount * r.count; }\n  }\n  return acc;\n}\nfunction other(x) { return x + 1; }",
    }),
  ],
  run(i) {
    need(
      i.k >= 4 && i.k <= 100 && i.files && typeof i.files === "object",
      "k 4-100 and files {name: source}",
    );
    const names = Object.keys(i.files);
    need(names.length >= 2 && names.length <= 20, "2-20 files");
    const MOD = 1000000007n,
      B = 257n,
      T = Object.fromEntries(names.map((n) => [n, toks(i.files[n])])),
      idx = new Map(),
      sym = new Map();
    const code = (t) => {
      if (!sym.has(t)) sym.set(t, BigInt(sym.size + 1));
      return sym.get(t);
    };
    let pow = 1n;
    for (let k = 1; k < i.k; k++) pow = (pow * B) % MOD;
    const hashes = {};
    for (const n of names) {
      const a = T[n].map((x) => code(x.t)),
        H = [];
      if (a.length >= i.k) {
        let h = 0n;
        for (let k = 0; k < i.k; k++) h = (h * B + a[k]) % MOD;
        H.push(h);
        for (let k = i.k; k < a.length; k++) {
          h = ((((h - a[k - i.k] * pow) % MOD) + MOD) * B + a[k]) % MOD;
          H.push(h);
        }
      }
      hashes[n] = H;
      H.forEach((h, p) => {
        const key = h.toString();
        (idx.get(key) || idx.set(key, []).get(key)).push([n, p]);
      });
    }
    const pairs = {};
    for (const hits of idx.values())
      for (let a = 0; a < hits.length; a++)
        for (let b = a + 1; b < hits.length; b++) {
          const [fa, pa] = hits[a],
            [fb, pb] = hits[b];
          if (fa === fb) continue;
          const same = T[fa].slice(pa, pa + i.k).every((x, q) => x.t === T[fb][pb + q].t);
          if (!same) continue;
          const key = `${fa}|${fb}`;
          (pairs[key] ||= []).push([pa, pb]);
        }
    const out = Object.entries(pairs)
      .map(([key, m]) => {
        const [fa, fb] = key.split("|");
        m.sort((x, y) => x[0] - y[0]);
        const runs = [];
        for (const [pa, pb] of m) {
          const r = runs.at(-1);
          if (r && pa <= r.ea + 1 && pb - pa === r.sb - r.sa) {
            r.ea = pa + i.k - 1;
            r.eb = pb + i.k - 1;
          } else runs.push({ sa: pa, ea: pa + i.k - 1, sb: pb, eb: pb + i.k - 1 });
        }
        const cov = runs.reduce((s, r) => s + r.ea - r.sa + 1, 0),
          small = Math.min(T[fa].length, T[fb].length);
        return {
          fileA: fa,
          fileB: fb,
          similarityPct: round((cov / small) * 100, 1),
          clonedTokens: cov,
          fragments: runs.map((r) => ({
            [fa]: `lines ${T[fa][r.sa].line}-${T[fa][r.ea].line}`,
            [fb]: `lines ${T[fb][r.sb].line}-${T[fb][r.eb].line}`,
            tokens: r.ea - r.sa + 1,
          })),
        };
      })
      .sort((a, b) => b.similarityPct - a.similarityPct);
    return {
      files: names.length,
      tokensPerFile: Object.fromEntries(names.map((n) => [n, T[n].length])),
      windowTokens: i.k,
      clonePairs: out,
      verdict: out.length
        ? out[0].similarityPct > 60
          ? "heavy duplication: extract a shared function or, in coursework, investigate copying"
          : "some duplicated fragments: consider extracting them"
        : "no clones at this window size",
      note: "Type-2 clones (renamed identifiers, changed literals) are detected because names and values are normalised to ID/NUM/STR.",
    };
  },
});
