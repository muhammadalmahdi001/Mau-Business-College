import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const h32 = (s) => {
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let x = h;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  x >>>= 0;
  return (BigInt(h) << 32n) | BigInt(x);
};
const sim = (text, n) => {
  const w =
      String(text)
        .toLowerCase()
        .match(/[a-z0-9]+/g) || [],
    sh = [];
  for (let k = 0; k + n <= w.length; k++) sh.push(w.slice(k, k + n).join(" "));
  const v = Array(64).fill(0);
  for (const s of sh) {
    const h = h32(s);
    for (let b = 0; b < 64; b++) v[b] += (h >> BigInt(b)) & 1n ? 1 : -1;
  }
  let fp = 0n;
  v.forEach((x, b) => {
    if (x > 0) fp |= 1n << BigInt(b);
  });
  return { fp, set: new Set(sh), n: sh.length };
};
const ham = (a, b) => {
  let x = a ^ b,
    c = 0;
  while (x) {
    c += Number(x & 1n);
    x >>= 1n;
  }
  return c;
};
export default svc({
  id: "RM-205",
  lab: "RMLAB",
  title:
    "Duplicate & near-duplicate document detection: 64-bit SimHash, Hamming distance & shingle Jaccard",
  summary:
    "Fingerprints each document with a 64-bit SimHash over word shingles, flags pairs with a small Hamming distance as near-duplicates, confirms them with exact shingle Jaccard similarity and classifies each pair as an exact copy, near-duplicate (revision or reformat) or distinct, with a recommended records action.",
  fields: [
    f("documents", "json", {
      "MEMO-2024-v1":
        "The principal approves the purchase of twelve laptops for the ICT laboratory subject to budget availability and three competitive quotations.",
      "MEMO-2024-final":
        "The principal approves the purchase of twelve laptops for the ICT laboratory, subject to budget availability and three competitive quotations from registered suppliers.",
      "MEMO-copy":
        "The principal approves the purchase of twelve laptops for the ICT laboratory subject to budget availability and three competitive quotations.",
      "LIB-MIN":
        "Minutes of the library committee: shelving plan agreed, new reading room to open in January, volunteers needed for the stock check.",
    }),
    f("shingleWords", "number", 3),
    f("maxHamming", "number", 12),
  ],
  run(i) {
    const ids = Object.keys(i.documents);
    need(
      ids.length >= 2 &&
        ids.length <= 200 &&
        i.shingleWords >= 1 &&
        i.shingleWords <= 6 &&
        i.maxHamming >= 0 &&
        i.maxHamming <= 32,
      "2-200 documents, shingle 1-6 words",
    );
    const F = Object.fromEntries(ids.map((k) => [k, sim(i.documents[k], i.shingleWords)]));
    for (const k of ids)
      need(F[k].n >= 3, `${k}: too short to fingerprint (need >= ${i.shingleWords + 2} words)`);
    const pairs = [];
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        const A = F[ids[a]],
          B = F[ids[b]],
          d = ham(A.fp, B.fp),
          inter = [...A.set].filter((x) => B.set.has(x)).length,
          jac = inter / (A.set.size + B.set.size - inter),
          exact =
            i.documents[ids[a]].replace(/\s+/g, " ").trim() ===
            i.documents[ids[b]].replace(/\s+/g, " ").trim();
        pairs.push({
          a: ids[a],
          b: ids[b],
          hamming: d,
          jaccardPct: round(jac * 100, 1),
          verdict: exact
            ? "EXACT COPY"
            : d <= i.maxHamming && jac >= 0.5
              ? "NEAR-DUPLICATE"
              : d <= i.maxHamming
                ? "possible (SimHash close, Jaccard low: review)"
                : "distinct",
          action: exact
            ? "keep one master, link or delete the copy under the retention schedule"
            : d <= i.maxHamming && jac >= 0.5
              ? "identify the authoritative version, mark others superseded"
              : "none",
        });
      }
    return {
      documents: ids.length,
      fingerprints: Object.fromEntries(ids.map((k) => [k, F[k].fp.toString(16).padStart(16, "0")])),
      pairs: pairs.sort((a, b) => a.hamming - b.hamming),
      duplicateGroupsFound: pairs.filter(
        (p) => p.verdict === "EXACT COPY" || p.verdict === "NEAR-DUPLICATE",
      ).length,
      note: "SimHash finds candidates cheaply at scale (compare fingerprints, not texts); Jaccard on shingles confirms. Different versions of a record can all be records: never delete a superseded version that has a retention requirement.",
    };
  },
});
