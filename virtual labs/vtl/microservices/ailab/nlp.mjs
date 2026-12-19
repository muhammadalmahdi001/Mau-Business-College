// Natural-language toolkit: word / character / BPE tokenisers, count and TF-IDF vectorisers (n-grams, document
// frequency pruning, sublinear tf), BM25 retrieval, an interpolated Kneser-Ney n-gram language model, PPMI+SVD word
// embeddings with similarity and analogy queries, keyword extraction (RAKE-style), and a text classification pipeline.
import { Rng } from "./rng.mjs";
import { TruncatedSVD } from "./decomp.mjs";
import { argmax, argsort, dot, norm2, round } from "./linalg.mjs";
import { DataError } from "./dataset.mjs";

const STOP = new Set(
  "a an the and or but if then else of to in on at by for with from as is are was were be been being it its this that these those i you he she we they them his her our their my your not no so do does did have has had will would can could should may might than too very just also into about over under again more most other some such only own same up down out off".split(
    " ",
  ),
);

export const STOPWORDS = STOP;

export function tokenizeWords(text, { lower = true, keepNumbers = true, stopwords = false } = {}) {
  const t = lower ? String(text).toLowerCase() : String(text);
  const toks =
    t.match(keepNumbers ? /[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu : /[\p{L}]+(?:['’][\p{L}]+)?/gu) || [];
  return stopwords ? toks.filter((w) => !STOP.has(w.toLowerCase())) : toks;
}

export function ngrams(tokens, lo, hi) {
  const out = [];
  for (let n = lo; n <= hi; n++)
    for (let i = 0; i + n <= tokens.length; i++) out.push(tokens.slice(i, i + n).join(" "));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Byte-pair encoding over characters (with an end-of-word marker)
// ---------------------------------------------------------------------------------------------
export class BPE {
  constructor({ vocabSize = 300 } = {}) {
    this.vocabSize = vocabSize;
    this.merges = [];
    this.rank = new Map();
    this.tokens = [];
    this.index = new Map();
  }

  static splitWords(text) {
    return String(text).match(/\s*[^\s]+|\s+/g) || [];
  }

  train(text, { onMerge = null } = {}) {
    const words = new Map();
    for (const w of BPE.splitWords(text)) words.set(w, (words.get(w) || 0) + 1);
    let corpus = [...words.entries()].map(([w, c]) => ({ seq: Array.from(w), count: c }));
    const base = new Set();
    for (const { seq } of corpus) for (const ch of seq) base.add(ch);
    this.tokens = ["<unk>", ...[...base].sort()];
    this.merges = [];
    while (this.tokens.length < this.vocabSize) {
      const pairs = new Map();
      for (const { seq, count } of corpus)
        for (let i = 0; i + 1 < seq.length; i++) {
          const k = `${seq[i]}\u0001${seq[i + 1]}`;
          pairs.set(k, (pairs.get(k) || 0) + count);
        }
      let best = null;
      for (const [k, c] of pairs)
        if (!best || c > best.c || (c === best.c && k < best.k)) best = { k, c };
      if (!best || best.c < 2) break;
      const [a, b] = best.k.split("\u0001");
      const merged = a + b;
      this.merges.push([a, b]);
      this.tokens.push(merged);
      corpus = corpus.map(({ seq, count }) => {
        const out = [];
        for (let i = 0; i < seq.length; i++) {
          if (i + 1 < seq.length && seq[i] === a && seq[i + 1] === b) {
            out.push(merged);
            i++;
          } else out.push(seq[i]);
        }
        return { seq: out, count };
      });
      onMerge?.({ merges: this.merges.length, pair: [a, b], count: best.c });
    }
    this.finalize();
    return this;
  }

  finalize() {
    this.rank = new Map(this.merges.map(([a, b], i) => [`${a}\u0001${b}`, i]));
    this.index = new Map(this.tokens.map((t, i) => [t, i]));
  }

  encodeWord(word) {
    let seq = Array.from(word);
    for (;;) {
      let best = -1;
      let at = -1;
      for (let i = 0; i + 1 < seq.length; i++) {
        const r = this.rank.get(`${seq[i]}\u0001${seq[i + 1]}`);
        if (r !== undefined && (best === -1 || r < best)) {
          best = r;
          at = i;
        }
      }
      if (at === -1) break;
      seq = [...seq.slice(0, at), seq[at] + seq[at + 1], ...seq.slice(at + 2)];
    }
    return seq;
  }

  encode(text) {
    const ids = [];
    for (const w of BPE.splitWords(text))
      for (const piece of this.encodeWord(w)) ids.push(this.index.get(piece) ?? 0);
    return ids;
  }

  pieces(text) {
    return BPE.splitWords(text).flatMap((w) => this.encodeWord(w));
  }
  decode(ids) {
    return ids.map((i) => this.tokens[i] ?? "").join("");
  }
  get size() {
    return this.tokens.length;
  }

  // Characters per token: how much the vocabulary compresses this text.
  compression(text) {
    const n = this.encode(text).length;
    return n ? text.length / n : 0;
  }

  toJSON() {
    return { type: "bpe", tokens: this.tokens, merges: this.merges };
  }
  static fromJSON(j) {
    const b = new BPE({ vocabSize: j.tokens.length });
    b.tokens = j.tokens;
    b.merges = j.merges;
    b.finalize();
    return b;
  }
}

export class CharTokenizer {
  constructor() {
    this.tokens = [];
    this.index = new Map();
  }
  train(text) {
    this.tokens = ["<unk>", ...[...new Set(Array.from(text))].sort()];
    this.index = new Map(this.tokens.map((t, i) => [t, i]));
    return this;
  }
  encode(text) {
    return Array.from(text, (c) => this.index.get(c) ?? 0);
  }
  decode(ids) {
    return ids.map((i) => this.tokens[i] ?? "").join("");
  }
  get size() {
    return this.tokens.length;
  }
  toJSON() {
    return { type: "char", tokens: this.tokens };
  }
  static fromJSON(j) {
    const t = new CharTokenizer();
    t.tokens = j.tokens;
    t.index = new Map(j.tokens.map((x, i) => [x, i]));
    return t;
  }
}

export function tokenizerFromJSON(j) {
  return j.type === "bpe" ? BPE.fromJSON(j) : CharTokenizer.fromJSON(j);
}

// ---------------------------------------------------------------------------------------------
// Bag-of-words vectorisers
// ---------------------------------------------------------------------------------------------
export class TextVectorizer {
  constructor({
    mode = "tfidf",
    ngramRange = [1, 1],
    minDf = 1,
    maxDf = 1,
    maxFeatures = 2000,
    sublinear = true,
    stopwords = false,
    norm = "l2",
    binary = false,
  } = {}) {
    Object.assign(this, {
      mode,
      ngramRange,
      minDf,
      maxDf,
      maxFeatures,
      sublinear,
      stopwords,
      norm,
      binary,
    });
  }

  analyze(text) {
    return ngrams(
      tokenizeWords(text, { stopwords: this.stopwords }),
      this.ngramRange[0],
      this.ngramRange[1],
    );
  }

  fit(texts) {
    const df = new Map();
    const tf = new Map();
    for (const t of texts) {
      const terms = this.analyze(t);
      for (const w of terms) tf.set(w, (tf.get(w) || 0) + 1);
      for (const w of new Set(terms)) df.set(w, (df.get(w) || 0) + 1);
    }
    const N = texts.length;
    const minCount = this.minDf < 1 ? Math.ceil(this.minDf * N) : this.minDf;
    const maxCount = this.maxDf <= 1 ? Math.floor(this.maxDf * N) : this.maxDf;
    let vocab = [...df.entries()]
      .filter(([, c]) => c >= minCount && c <= maxCount)
      .sort((a, b) => tf.get(b[0]) - tf.get(a[0]) || a[0].localeCompare(b[0]));
    if (vocab.length > this.maxFeatures) vocab = vocab.slice(0, this.maxFeatures);
    vocab.sort((a, b) => a[0].localeCompare(b[0]));
    this.vocab = vocab.map(([w]) => w);
    this.index = new Map(this.vocab.map((w, i) => [w, i]));
    this.idf = Float64Array.from(vocab, ([, c]) => Math.log((1 + N) / (1 + c)) + 1);
    this.N = N;
    return this;
  }

  transform(texts) {
    const V = this.vocab.length;
    return texts.map((t) => {
      const row = new Float64Array(V);
      for (const w of this.analyze(t)) {
        const k = this.index.get(w);
        if (k !== undefined) row[k] += 1;
      }
      if (this.binary) for (let k = 0; k < V; k++) if (row[k]) row[k] = 1;
      if (this.mode === "tfidf") {
        for (let k = 0; k < V; k++)
          if (row[k]) row[k] = (this.sublinear ? 1 + Math.log(row[k]) : row[k]) * this.idf[k];
        if (this.norm === "l2") {
          const nr = norm2(row) || 1;
          for (let k = 0; k < V; k++) row[k] /= nr;
        }
      }
      return row;
    });
  }

  fitTransform(texts) {
    return this.fit(texts).transform(texts);
  }

  // Terms that distinguish a document: highest TF-IDF weights.
  topTerms(text, k = 8) {
    const row = this.transform([text])[0];
    return argsort(row, true)
      .slice(0, k)
      .filter((i) => row[i] > 0)
      .map((i) => ({ term: this.vocab[i], weight: row[i] }));
  }

  toJSON() {
    return {
      type: "vectorizer",
      config: {
        mode: this.mode,
        ngramRange: this.ngramRange,
        minDf: this.minDf,
        maxDf: this.maxDf,
        maxFeatures: this.maxFeatures,
        sublinear: this.sublinear,
        stopwords: this.stopwords,
        norm: this.norm,
        binary: this.binary,
      },
      vocab: this.vocab,
      idf: Array.from(this.idf),
      N: this.N,
    };
  }

  static fromJSON(j) {
    const v = new TextVectorizer(j.config);
    v.vocab = j.vocab;
    v.index = new Map(j.vocab.map((w, i) => [w, i]));
    v.idf = Float64Array.from(j.idf);
    v.N = j.N;
    return v;
  }
}

export const cosine = (a, b) => {
  const d = dot(a, b);
  const n = norm2(a) * norm2(b);
  return n ? d / n : 0;
};

// ---------------------------------------------------------------------------------------------
// BM25 retrieval
// ---------------------------------------------------------------------------------------------
export class BM25 {
  constructor({ k1 = 1.5, b = 0.75 } = {}) {
    Object.assign(this, { k1, b });
    this.docs = [];
  }

  fit(texts, ids = null) {
    this.ids = ids || texts.map((_, i) => i);
    this.texts = texts;
    this.docs = texts.map((t) => {
      const f = new Map();
      const toks = tokenizeWords(t, { stopwords: true });
      for (const w of toks) f.set(w, (f.get(w) || 0) + 1);
      return { f, len: toks.length };
    });
    this.avgLen = this.docs.reduce((s, d) => s + d.len, 0) / (this.docs.length || 1);
    this.df = new Map();
    for (const d of this.docs)
      for (const w of d.f.keys()) this.df.set(w, (this.df.get(w) || 0) + 1);
    return this;
  }

  idf(w) {
    const n = this.df.get(w) || 0;
    return Math.log(1 + (this.docs.length - n + 0.5) / (n + 0.5));
  }

  score(query, docIdx) {
    const d = this.docs[docIdx];
    let s = 0;
    for (const w of tokenizeWords(query, { stopwords: true })) {
      const f = d.f.get(w);
      if (!f) continue;
      s +=
        this.idf(w) *
        ((f * (this.k1 + 1)) /
          (f + this.k1 * (1 - this.b + (this.b * d.len) / (this.avgLen || 1))));
    }
    return s;
  }

  search(query, k = 5) {
    const q = new Set(tokenizeWords(query, { stopwords: true }));
    const scored = this.docs
      .map((_, i) => ({ id: this.ids[i], index: i, score: this.score(query, i) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    return scored.map((r) => ({ ...r, snippet: snippet(this.texts[r.index], q) }));
  }
}

function snippet(text, queryTerms, width = 140) {
  const lower = text.toLowerCase();
  let at = -1;
  for (const t of queryTerms) {
    const i = lower.indexOf(t);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return text.slice(0, width);
  const start = Math.max(0, at - 40);
  return (
    (start > 0 ? "…" : "") +
    text.slice(start, start + width) +
    (start + width < text.length ? "…" : "")
  );
}

// ---------------------------------------------------------------------------------------------
// Interpolated Kneser-Ney n-gram language model
// ---------------------------------------------------------------------------------------------
export class NgramLM {
  constructor({ order = 3, discount = 0.75 } = {}) {
    Object.assign(this, { order, discount });
    this.type = "ngram";
  }

  fit(sentences) {
    const N = this.order;
    this.counts = Array.from({ length: N + 1 }, () => new Map());
    this.contCounts = Array.from({ length: N + 1 }, () => new Map());
    this.vocab = new Set(["</s>"]);
    for (const s of sentences) {
      const toks = [...Array(N - 1).fill("<s>"), ...s, "</s>"];
      s.forEach((w) => this.vocab.add(w));
      for (let i = N - 1; i < toks.length; i++) {
        for (let n = 1; n <= N; n++) {
          const g = toks.slice(i - n + 1, i + 1).join("\u0001");
          this.counts[n].set(g, (this.counts[n].get(g) || 0) + 1);
        }
      }
    }
    // Continuation counts: number of distinct left contexts a n-gram suffix follows.
    const seenLeft = Array.from({ length: N + 1 }, () => new Map());
    for (let n = 2; n <= N; n++) {
      for (const g of this.counts[n].keys()) {
        const parts = g.split("\u0001");
        const suffix = parts.slice(1).join("\u0001");
        if (!seenLeft[n - 1].has(suffix)) seenLeft[n - 1].set(suffix, new Set());
        seenLeft[n - 1].get(suffix).add(parts[0]);
      }
    }
    for (let n = 1; n < N; n++)
      for (const [g, set] of seenLeft[n]) this.contCounts[n].set(g, set.size);
    this.ctxTotals = Array.from({ length: N + 1 }, () => new Map());
    this.ctxTypes = Array.from({ length: N + 1 }, () => new Map());
    for (let n = 1; n <= N; n++) {
      const src = n === N ? this.counts[n] : this.contCounts[n];
      for (const [g, c] of src) {
        const parts = g.split("\u0001");
        const ctx = parts.slice(0, -1).join("\u0001");
        this.ctxTotals[n].set(ctx, (this.ctxTotals[n].get(ctx) || 0) + c);
        this.ctxTypes[n].set(ctx, (this.ctxTypes[n].get(ctx) || 0) + 1);
      }
    }
    this.V = this.vocab.size + 1;
    return this;
  }

  prob(word, context) {
    const N = this.order;
    const ctx = context.slice(-(N - 1));
    while (ctx.length < N - 1) ctx.unshift("<s>");
    const rec = (n) => {
      if (n === 0) return 1 / this.V;
      const c = ctx.slice(ctx.length - (n - 1));
      const ctxKey = c.join("\u0001");
      const key = [...c, word].join("\u0001");
      const total = this.ctxTotals[n].get(ctxKey) || 0;
      const lower = rec(n - 1);
      if (!total) return lower;
      const count = n === N ? this.counts[n].get(key) || 0 : this.contCounts[n].get(key) || 0;
      const types = this.ctxTypes[n].get(ctxKey) || 0;
      return Math.max(count - this.discount, 0) / total + ((this.discount * types) / total) * lower;
    };
    return rec(N);
  }

  logProb(sentence) {
    const ctx = Array(this.order - 1).fill("<s>");
    let lp = 0;
    for (const w of [...sentence, "</s>"]) {
      lp += Math.log(this.prob(w, ctx));
      ctx.push(w);
    }
    return lp;
  }

  perplexity(sentences) {
    let lp = 0;
    let n = 0;
    for (const s of sentences) {
      lp += this.logProb(s);
      n += s.length + 1;
    }
    return Math.exp(-lp / Math.max(1, n));
  }

  generate(rng, { prefix = [], maxLen = 30, temperature = 1 } = {}) {
    const words = [...this.vocab];
    const out = [...prefix];
    const ctx = [...Array(this.order - 1).fill("<s>"), ...prefix];
    for (let i = 0; i < maxLen; i++) {
      const probs = words.map((w) => this.prob(w, ctx) ** (1 / temperature));
      const w = words[rng.weighted(probs)];
      if (w === "</s>") break;
      out.push(w);
      ctx.push(w);
    }
    return out;
  }

  // Next-word distribution after a context: used for autocomplete in the lab.
  nextWords(context, k = 8) {
    const ctx = [...Array(this.order - 1).fill("<s>"), ...context];
    return [...this.vocab]
      .map((w) => ({ word: w, p: this.prob(w, ctx) }))
      .sort((a, b) => b.p - a.p)
      .slice(0, k);
  }
}

// ---------------------------------------------------------------------------------------------
// Word embeddings: PPMI co-occurrence matrix factorised with SVD
// ---------------------------------------------------------------------------------------------
export class WordEmbeddings {
  constructor({ dim = 32, window = 4, minCount = 2, maxVocab = 1500, seed = "emb" } = {}) {
    Object.assign(this, { dim, window, minCount, maxVocab });
    this.rng = new Rng(seed);
  }

  fit(sentences) {
    const freq = new Map();
    for (const s of sentences) for (const w of s) freq.set(w, (freq.get(w) || 0) + 1);
    const vocab = [...freq.entries()]
      .filter(([, c]) => c >= this.minCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, this.maxVocab)
      .map(([w]) => w);
    if (vocab.length < 5)
      throw new DataError("Not enough repeated words to learn embeddings; provide more text.");
    this.vocab = vocab;
    this.index = new Map(vocab.map((w, i) => [w, i]));
    const V = vocab.length;
    const co = Array.from({ length: V }, () => new Float64Array(V));
    for (const s of sentences) {
      const ids = s.map((w) => this.index.get(w) ?? -1);
      for (let i = 0; i < ids.length; i++) {
        if (ids[i] < 0) continue;
        for (
          let j = Math.max(0, i - this.window);
          j <= Math.min(ids.length - 1, i + this.window);
          j++
        )
          if (j !== i && ids[j] >= 0) co[ids[i]][ids[j]] += 1 / Math.abs(i - j);
      }
    }
    const rowSum = co.map((r) => r.reduce((s, v) => s + v, 0));
    const colSum = Float64Array.from({ length: V }, (_, j) => co.reduce((s, r) => s + r[j], 0));
    const total = rowSum.reduce((s, v) => s + v, 0) || 1;
    const alpha = 0.75;
    const ctxNorm = colSum.reduce((s, v) => s + v ** alpha, 0);
    const ppmi = co.map((r, i) =>
      Float64Array.from(r, (v, j) =>
        v > 0
          ? Math.max(
              0,
              Math.log(v / total / ((rowSum[i] / total) * (colSum[j] ** alpha / ctxNorm))),
            )
          : 0,
      ),
    );
    const k = Math.min(this.dim, V - 1);
    const svd = new TruncatedSVD({ nComponents: k, seed: "emb-svd" }).fit(ppmi);
    this.vectors = ppmi.map((row) =>
      Float64Array.from(svd.Vt, (v, c) => {
        let s = 0;
        for (let j = 0; j < V; j++) s += row[j] * v[j];
        return s;
      }),
    );
    this.vectors = this.vectors.map((v) => {
      const nr = norm2(v) || 1;
      return v.map((x) => x / nr);
    });
    return this;
  }

  vector(word) {
    const i = this.index.get(word);
    return i === undefined ? null : this.vectors[i];
  }

  similar(word, k = 8) {
    const v = this.vector(word);
    if (!v) throw new DataError(`"${word}" is not in the embedding vocabulary`);
    return this.vocab
      .map((w, i) => ({ word: w, similarity: dot(v, this.vectors[i]) }))
      .filter((r) => r.word !== word)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, k);
  }

  // a is to b as c is to ?  (vector arithmetic b - a + c, nearest by cosine).
  analogy(a, b, c, k = 5) {
    const [va, vb, vc] = [a, b, c].map((w) => {
      const v = this.vector(w);
      if (!v) throw new DataError(`"${w}" is not in the embedding vocabulary`);
      return v;
    });
    const target = Float64Array.from(va, (_, i) => vb[i] - va[i] + vc[i]);
    const nr = norm2(target) || 1;
    return this.vocab
      .map((w, i) => ({ word: w, similarity: dot(target, this.vectors[i]) / nr }))
      .filter((r) => ![a, b, c].includes(r.word))
      .sort((a2, b2) => b2.similarity - a2.similarity)
      .slice(0, k);
  }

  documentVector(tokens) {
    const out = new Float64Array(this.vectors[0].length);
    let n = 0;
    for (const t of tokens) {
      const v = this.vector(t);
      if (v) {
        for (let i = 0; i < out.length; i++) out[i] += v[i];
        n++;
      }
    }
    if (n) for (let i = 0; i < out.length; i++) out[i] /= n;
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
// Keywords and text classification
// ---------------------------------------------------------------------------------------------
// RAKE-style key phrase extraction: candidate phrases between stopwords scored by word degree / frequency.
export function extractKeyphrases(text, k = 8) {
  const phrases = [];
  let cur = [];
  for (const w of String(text)
    .toLowerCase()
    .split(/([^\p{L}\p{N}'’]+)/u)) {
    if (!w) continue;
    if (/^[^\p{L}\p{N}]+$/u.test(w)) {
      if (/[.,;:!?()\n]/.test(w) && cur.length) {
        phrases.push(cur);
        cur = [];
      }
      continue;
    }
    if (STOP.has(w)) {
      if (cur.length) {
        phrases.push(cur);
        cur = [];
      }
    } else cur.push(w);
  }
  if (cur.length) phrases.push(cur);
  const freq = new Map();
  const deg = new Map();
  for (const p of phrases)
    for (const w of p) {
      freq.set(w, (freq.get(w) || 0) + 1);
      deg.set(w, (deg.get(w) || 0) + p.length);
    }
  const scored = new Map();
  for (const p of phrases) {
    const key = p.join(" ");
    scored.set(
      key,
      p.reduce((s, w) => s + deg.get(w) / freq.get(w), 0),
    );
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([phrase, score]) => ({ phrase, score: round(score, 3) }));
}

export function splitSentences(text) {
  return String(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export { argmax, Rng };
