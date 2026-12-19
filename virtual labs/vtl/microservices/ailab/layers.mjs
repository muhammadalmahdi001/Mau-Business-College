// Neural-network building blocks on top of the autograd engine: Module base class, Linear, Embedding,
// LayerNorm, BatchNorm, Dropout, activations, multi-head self-attention, transformer blocks, a GRU,
// and a GPT-style language model with sampling. Everything can be exported to and restored from JSON.
import { Rng } from "./rng.mjs";
import { f64ToB64, b64ToF64 } from "./codec.mjs";
import * as T from "./tensor.mjs";
import { Tensor } from "./tensor.mjs";

export class Module {
  constructor() {
    this.training = true;
  }

  *namedParameters(prefix = "") {
    for (const [key, v] of Object.entries(this)) {
      if (v instanceof Tensor && v.requiresGrad) yield [prefix + key, v];
      else if (v instanceof Module) yield* v.namedParameters(`${prefix}${key}.`);
      else if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) {
          if (v[i] instanceof Module) yield* v[i].namedParameters(`${prefix}${key}.${i}.`);
          else if (v[i] instanceof Tensor && v[i].requiresGrad)
            yield [`${prefix}${key}.${i}`, v[i]];
        }
      }
    }
  }

  // Non-trainable state (running statistics) that still belongs in a checkpoint.
  *namedBuffers(prefix = "") {
    for (const [key, v] of Object.entries(this)) {
      if (key.startsWith("buf_") && v instanceof Float64Array) yield [prefix + key, v];
      else if (v instanceof Module) yield* v.namedBuffers(`${prefix}${key}.`);
      else if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++)
          if (v[i] instanceof Module) yield* v[i].namedBuffers(`${prefix}${key}.${i}.`);
      }
    }
  }

  parameters() {
    return [...this.namedParameters()].map(([, p]) => p);
  }
  paramCount() {
    return this.parameters().reduce((s, p) => s + p.size, 0);
  }
  zeroGrad() {
    for (const p of this.parameters()) p.zeroGrad();
  }

  train(flag = true) {
    this.training = flag;
    for (const v of Object.values(this)) {
      if (v instanceof Module) v.train(flag);
      else if (Array.isArray(v))
        v.forEach((m) => {
          if (m instanceof Module) m.train(flag);
        });
    }
    return this;
  }

  eval() {
    return this.train(false);
  }

  stateDict() {
    const state = { params: {}, buffers: {} };
    for (const [name, p] of this.namedParameters())
      state.params[name] = { shape: p.shape, data: f64ToB64(p.data) };
    for (const [name, b] of this.namedBuffers()) state.buffers[name] = f64ToB64(b);
    return state;
  }

  loadStateDict(state, { strict = true } = {}) {
    const mine = new Map(this.namedParameters());
    for (const [name, entry] of Object.entries(state.params || {})) {
      const p = mine.get(name);
      if (!p) {
        if (strict) throw new Error(`Unexpected parameter ${name} in checkpoint`);
        continue;
      }
      if (entry.shape.join(",") !== p.shape.join(","))
        throw new Error(
          `Shape mismatch for ${name}: checkpoint [${entry.shape}] vs model [${p.shape}]`,
        );
      p.data.set(b64ToF64(entry.data));
    }
    if (strict)
      for (const name of mine.keys())
        if (!(name in (state.params || {})))
          throw new Error(`Checkpoint is missing parameter ${name}`);
    const buffers = new Map(this.namedBuffers());
    for (const [name, data] of Object.entries(state.buffers || {}))
      buffers.get(name)?.set(b64ToF64(data));
    return this;
  }
}

// ---------------------------------------------------------------------------------------------
// Initialisers
// ---------------------------------------------------------------------------------------------
export function initWeight(shape, kind, rng) {
  const [fanIn, fanOut] = shape.length === 2 ? shape : [shape[0], shape[0]];
  if (kind === "he") return T.randn(shape, rng, Math.sqrt(2 / fanIn), true);
  if (kind === "normal") return T.randn(shape, rng, 0.02, true);
  if (kind === "zeros") return T.zerosT(shape, true);
  const limit = Math.sqrt(6 / (fanIn + fanOut));
  return T.uniformT(shape, -limit, limit, rng, true);
}

// ---------------------------------------------------------------------------------------------
// Core layers
// ---------------------------------------------------------------------------------------------
export class Linear extends Module {
  constructor(inDim, outDim, { bias = true, init = "xavier", rng = new Rng("linear") } = {}) {
    super();
    this.inDim = inDim;
    this.outDim = outDim;
    this.weight = initWeight([inDim, outDim], init, rng);
    this.bias = bias ? T.zerosT([outDim], true) : null;
  }

  forward(x) {
    const lead = x.shape.slice(0, -1);
    const flat = x.ndim === 2 ? x : T.reshape(x, [-1, this.inDim]);
    let y = T.matmul(flat, this.weight);
    if (this.bias) y = T.add(y, this.bias);
    return x.ndim === 2 ? y : T.reshape(y, [...lead, this.outDim]);
  }
}

export class Embedding extends Module {
  constructor(vocab, dim, { rng = new Rng("embedding") } = {}) {
    super();
    this.vocab = vocab;
    this.dim = dim;
    this.weight = T.randn([vocab, dim], rng, 0.02, true);
  }

  forward(indices) {
    return T.embedding(this.weight, indices);
  }
}

export class LayerNorm extends Module {
  constructor(dim, eps = 1e-5) {
    super();
    this.dim = dim;
    this.eps = eps;
    this.gamma = T.onesT([dim], true);
    this.beta = T.zerosT([dim], true);
  }

  forward(x) {
    return T.layerNorm(x, this.gamma, this.beta, this.eps);
  }
}

// Batch normalisation for (N, D) activations, built from differentiable primitives.
export class BatchNorm extends Module {
  constructor(dim, { momentum = 0.1, eps = 1e-5 } = {}) {
    super();
    this.dim = dim;
    this.momentum = momentum;
    this.eps = eps;
    this.gamma = T.onesT([dim], true);
    this.beta = T.zerosT([dim], true);
    this.buf_mean = new Float64Array(dim);
    this.buf_var = new Float64Array(dim).fill(1);
  }

  forward(x) {
    if (this.training && x.shape[0] > 1) {
      const mu = T.mean(x, 0, true);
      const centered = T.sub(x, mu);
      const variance = T.mean(T.square(centered), 0, true);
      const n = x.shape[0];
      for (let j = 0; j < this.dim; j++) {
        this.buf_mean[j] = (1 - this.momentum) * this.buf_mean[j] + this.momentum * mu.data[j];
        this.buf_var[j] =
          (1 - this.momentum) * this.buf_var[j] + this.momentum * variance.data[j] * (n / (n - 1));
      }
      const normed = T.div(centered, T.sqrt(T.addScalar(variance, this.eps)));
      return T.add(T.mul(normed, this.gamma), this.beta);
    }
    const mu = new Tensor(this.buf_mean, [1, this.dim]);
    const sd = new Tensor(
      Float64Array.from(this.buf_var, (v) => Math.sqrt(v + this.eps)),
      [1, this.dim],
    );
    return T.add(T.mul(T.div(T.sub(x, mu), sd), this.gamma), this.beta);
  }
}

export class Dropout extends Module {
  constructor(p = 0.1, rng = new Rng("dropout")) {
    super();
    this.p = p;
    this.rng = rng;
  }

  forward(x) {
    return T.dropout(x, this.p, this.rng, this.training);
  }
}

const ACTIVATIONS = {
  relu: T.relu,
  tanh: T.tanh,
  sigmoid: T.sigmoid,
  gelu: T.gelu,
  silu: T.silu,
  elu: (x) => T.elu(x),
  leaky_relu: (x) => T.leakyRelu(x, 0.01),
  softplus: T.softplus,
  identity: (x) => x,
};

export const activationNames = () => Object.keys(ACTIVATIONS);

export class Activation extends Module {
  constructor(name = "relu") {
    super();
    if (!ACTIVATIONS[name])
      throw new Error(
        `Unknown activation "${name}". Choose one of: ${activationNames().join(", ")}`,
      );
    this.name = name;
  }

  forward(x) {
    return ACTIVATIONS[this.name](x);
  }
}

export class Sequential extends Module {
  constructor(...layers) {
    super();
    this.layers = layers;
  }

  forward(x) {
    let h = x;
    for (const l of this.layers) h = l.forward(h);
    return h;
  }
}

// Multi-layer perceptron: Linear -> (BatchNorm | LayerNorm) -> activation -> Dropout, repeated.
export function mlp(
  sizes,
  {
    activation = "relu",
    dropout = 0,
    norm = "none",
    rng = new Rng("mlp"),
    outActivation = "identity",
  } = {},
) {
  const layers = [];
  for (let i = 0; i < sizes.length - 1; i++) {
    const last = i === sizes.length - 2;
    layers.push(
      new Linear(sizes[i], sizes[i + 1], {
        init: activation === "relu" || activation === "gelu" ? "he" : "xavier",
        rng: rng.fork(`lin${i}`),
      }),
    );
    if (!last) {
      if (norm === "batch") layers.push(new BatchNorm(sizes[i + 1]));
      else if (norm === "layer") layers.push(new LayerNorm(sizes[i + 1]));
      layers.push(new Activation(activation));
      if (dropout > 0) layers.push(new Dropout(dropout, rng.fork(`drop${i}`)));
    } else if (outActivation !== "identity") {
      layers.push(new Activation(outActivation));
    }
  }
  return new Sequential(...layers);
}

// ---------------------------------------------------------------------------------------------
// Transformer
// ---------------------------------------------------------------------------------------------
const maskCache = new Map();
function causalMask(t) {
  if (!maskCache.has(t)) {
    const m = new Float64Array(t * t);
    for (let i = 0; i < t; i++) for (let j = i + 1; j < t; j++) m[i * t + j] = -1e9;
    maskCache.set(t, new Tensor(m, [t, t]));
    if (maskCache.size > 64) maskCache.delete(maskCache.keys().next().value);
  }
  return maskCache.get(t);
}

export class MultiHeadAttention extends Module {
  constructor(dim, heads, { causal = true, dropout = 0, rng = new Rng("mha") } = {}) {
    super();
    if (dim % heads !== 0) throw new Error(`dim ${dim} must be divisible by heads ${heads}`);
    this.dim = dim;
    this.heads = heads;
    this.causal = causal;
    this.keepAttention = false;
    this.lastAttention = null;
    this.q = new Linear(dim, dim, { rng: rng.fork("q"), init: "normal" });
    this.k = new Linear(dim, dim, { rng: rng.fork("k"), init: "normal" });
    this.v = new Linear(dim, dim, { rng: rng.fork("v"), init: "normal" });
    this.o = new Linear(dim, dim, { rng: rng.fork("o"), init: "normal" });
    this.drop = new Dropout(dropout, rng.fork("adrop"));
  }

  forward(x) {
    const [B, Tn, D] = x.shape;
    const H = this.heads;
    const dh = D / H;
    const split = (t) => T.permute(T.reshape(t, [B, Tn, H, dh]), [0, 2, 1, 3]);
    const q = split(this.q.forward(x));
    const k = split(this.k.forward(x));
    const v = split(this.v.forward(x));
    let scores = T.scale(T.matmul(q, T.transpose(k)), 1 / Math.sqrt(dh));
    if (this.causal) scores = T.add(scores, causalMask(Tn));
    const att = T.softmax(scores);
    if (this.keepAttention)
      this.lastAttention = { shape: att.shape.slice(), data: att.data.slice() };
    const ctx = T.matmul(this.drop.forward(att), v);
    const merged = T.reshape(T.permute(ctx, [0, 2, 1, 3]), [B, Tn, D]);
    return this.o.forward(merged);
  }
}

export class TransformerBlock extends Module {
  constructor(
    dim,
    heads,
    { mlpRatio = 4, dropout = 0, causal = true, rng = new Rng("block") } = {},
  ) {
    super();
    this.ln1 = new LayerNorm(dim);
    this.attn = new MultiHeadAttention(dim, heads, { causal, dropout, rng: rng.fork("attn") });
    this.ln2 = new LayerNorm(dim);
    this.fc1 = new Linear(dim, dim * mlpRatio, { rng: rng.fork("fc1"), init: "normal" });
    this.fc2 = new Linear(dim * mlpRatio, dim, { rng: rng.fork("fc2"), init: "normal" });
    this.drop = new Dropout(dropout, rng.fork("drop"));
  }

  forward(x) {
    const a = T.add(x, this.drop.forward(this.attn.forward(this.ln1.forward(x))));
    const m = this.fc2.forward(T.gelu(this.fc1.forward(this.ln2.forward(a))));
    return T.add(a, this.drop.forward(m));
  }
}

// GPT-style decoder-only language model with tied input/output embeddings.
export class GPT extends Module {
  constructor({
    vocab,
    blockSize = 64,
    dim = 64,
    heads = 4,
    layers = 2,
    dropout = 0,
    rng = new Rng("gpt"),
  }) {
    super();
    this.config = { vocab, blockSize, dim, heads, layers, dropout };
    this.vocab = vocab;
    this.blockSize = blockSize;
    this.tok = new Embedding(vocab, dim, { rng: rng.fork("tok") });
    this.pos = new Embedding(blockSize, dim, { rng: rng.fork("pos") });
    this.blocks = Array.from(
      { length: layers },
      (_, i) => new TransformerBlock(dim, heads, { dropout, causal: true, rng: rng.fork(`b${i}`) }),
    );
    this.lnf = new LayerNorm(dim);
    this.drop = new Dropout(dropout, rng.fork("edrop"));
  }

  // idx: Int32Array of B*T token ids. Returns logits shaped (B*T, vocab).
  forward(idx, B, Tn) {
    if (Tn > this.blockSize)
      throw new Error(`Sequence length ${Tn} exceeds block size ${this.blockSize}`);
    const positions = new Int32Array(B * Tn);
    for (let b = 0; b < B; b++) for (let t = 0; t < Tn; t++) positions[b * Tn + t] = t;
    let x = T.add(this.tok.forward(idx), this.pos.forward(positions));
    x = this.drop.forward(T.reshape(x, [B, Tn, this.config.dim]));
    for (const blk of this.blocks) x = blk.forward(x);
    x = this.lnf.forward(x);
    const flat = T.reshape(x, [B * Tn, this.config.dim]);
    return T.matmul(flat, T.transpose(this.tok.weight));
  }

  loss(idx, targets, B, Tn) {
    return T.crossEntropy(this.forward(idx, B, Tn), targets, { ignoreIndex: -1 });
  }

  // Autoregressive sampling with temperature, top-k and nucleus (top-p) filtering.
  generate(
    prompt,
    maxNew,
    { temperature = 1, topK = 0, topP = 1, rng = new Rng("sample"), stop = null } = {},
  ) {
    const ids = Array.from(prompt);
    const wasTraining = this.training;
    this.eval();
    T.noGrad(() => {
      for (let step = 0; step < maxNew; step++) {
        const ctx = ids.slice(-this.blockSize);
        const logits = this.forward(Int32Array.from(ctx), 1, ctx.length);
        const V = this.vocab;
        const row = Array.from(logits.data.subarray((ctx.length - 1) * V, ctx.length * V));
        ids.push(sampleFromLogits(row, { temperature, topK, topP, rng }));
        if (stop !== null && ids[ids.length - 1] === stop) break;
      }
    });
    this.train(wasTraining);
    return ids;
  }

  // Mean negative log-likelihood per token over a long id stream (cut into non-overlapping windows).
  evaluateNll(stream, windowLen = this.blockSize) {
    const wasTraining = this.training;
    this.eval();
    let total = 0;
    let count = 0;
    T.noGrad(() => {
      for (let s = 0; s + 2 <= stream.length; s += windowLen) {
        const len = Math.min(windowLen, stream.length - s - 1);
        if (len < 1) break;
        const x = Int32Array.from(stream.slice(s, s + len));
        const y = Int32Array.from(stream.slice(s + 1, s + len + 1));
        const loss = T.crossEntropy(this.forward(x, 1, len), y).item();
        total += loss * len;
        count += len;
      }
    });
    this.train(wasTraining);
    return count ? total / count : NaN;
  }
}

export function sampleFromLogits(logits, { temperature = 1, topK = 0, topP = 1, rng }) {
  if (temperature <= 0) {
    let best = 0;
    for (let i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
    return best;
  }
  const scaled = logits.map((l) => l / temperature);
  const order = scaled.map((_, i) => i).sort((a, b) => scaled[b] - scaled[a]);
  let keep = order;
  if (topK > 0) keep = keep.slice(0, topK);
  const mx = scaled[keep[0]];
  let probs = keep.map((i) => Math.exp(scaled[i] - mx));
  const z = probs.reduce((p, q) => p + q, 0);
  probs = probs.map((p) => p / z);
  if (topP < 1) {
    let cum = 0;
    let cut = probs.length;
    for (let i = 0; i < probs.length; i++) {
      cum += probs[i];
      if (cum >= topP) {
        cut = i + 1;
        break;
      }
    }
    keep = keep.slice(0, cut);
    probs = probs.slice(0, cut);
  }
  return keep[rng.weighted(probs)];
}

// ---------------------------------------------------------------------------------------------
// Recurrent layer
// ---------------------------------------------------------------------------------------------
export class GRU extends Module {
  constructor(inDim, hidDim, { rng = new Rng("gru") } = {}) {
    super();
    this.inDim = inDim;
    this.hidDim = hidDim;
    this.wz = new Linear(inDim, hidDim, { rng: rng.fork("wz") });
    this.wr = new Linear(inDim, hidDim, { rng: rng.fork("wr") });
    this.wh = new Linear(inDim, hidDim, { rng: rng.fork("wh") });
    this.uz = new Linear(hidDim, hidDim, { bias: false, rng: rng.fork("uz") });
    this.ur = new Linear(hidDim, hidDim, { bias: false, rng: rng.fork("ur") });
    this.uh = new Linear(hidDim, hidDim, { bias: false, rng: rng.fork("uh") });
  }

  // steps: array of (B, inDim) tensors. Returns the hidden state after every step.
  forward(steps, h0 = null) {
    const B = steps[0].shape[0];
    let h = h0 || T.zerosT([B, this.hidDim]);
    const out = [];
    for (const x of steps) {
      const z = T.sigmoid(T.add(this.wz.forward(x), this.uz.forward(h)));
      const r = T.sigmoid(T.add(this.wr.forward(x), this.ur.forward(h)));
      const cand = T.tanh(T.add(this.wh.forward(x), this.uh.forward(T.mul(r, h))));
      h = T.add(T.mul(T.sub(1, z), h), T.mul(z, cand));
      out.push(h);
    }
    return out;
  }
}

export { Tensor };
