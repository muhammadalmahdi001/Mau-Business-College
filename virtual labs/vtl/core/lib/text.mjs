// Text utilities: edit distance, shingling, TF-IDF, tokenising.
export const levenshtein = (a, b) => {
  a = [...String(a)];
  b = [...String(b)];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
};
export const words = (s) =>
  String(s)
    .toLowerCase()
    .match(/[a-z0-9']+/g) || [];
export const shingles = (s, k = 3) => {
  const w = words(s),
    out = new Set();
  for (let i = 0; i + k <= w.length; i++) out.add(w.slice(i, i + k).join(" "));
  if (!out.size && w.length) out.add(w.join(" "));
  return out;
};
export const jaccard = (A, B) => {
  if (!A.size && !B.size) return 1;
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return i / (A.size + B.size - i);
};
export const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or that the to was were will with this these those not but if then so we our you your i he she they them their".split(
    " ",
  ),
);
export const tfidf = (docs) => {
  const toks = docs.map((d) => words(d).filter((w) => !STOP.has(w))),
    df = new Map();
  toks.forEach((t) => new Set(t).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
  const N = docs.length;
  const vec = toks.map((t) => {
    const tf = new Map();
    t.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1));
    const v = new Map();
    for (const [w, c] of tf) v.set(w, (c / t.length) * (Math.log((1 + N) / (1 + df.get(w))) + 1));
    return v;
  });
  return { vec, df, N };
};
export const cosine = (a, b) => {
  let d = 0,
    na = 0,
    nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    if (b.has(k)) d += v * b.get(k);
  }
  for (const v of b.values()) nb += v * v;
  return na && nb ? d / Math.sqrt(na * nb) : 0;
};
// Guard for user-supplied regular expressions: refuses constructs that enable catastrophic backtracking or are unreasonably large.
export const safeRegex = (src, flags = "") => {
  src = String(src);
  if (src.length > 120)
    throw Object.assign(new Error("regex too long (max 120 chars)"), { status: 422 });
  const bare = src.replace(/\\./g, "_").replace(/\[(?:[^\]\\]|\\.)*\]/g, "_");
  if (/\)[+*{]/.test(bare) || /\\[1-9]/.test(src) || /\(\?<?[=!]/.test(bare))
    throw Object.assign(
      new Error(
        `regex "${src}" uses a quantified group, back-reference or look-around: refused (ReDoS protection)`,
      ),
      { status: 422 },
    );
  try {
    return new RegExp(src, flags);
  } catch (e) {
    throw Object.assign(new Error(`invalid regex "${src}": ${e.message}`), { status: 422 });
  }
};
