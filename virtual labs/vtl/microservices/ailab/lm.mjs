// Trains the transformer language model on a text corpus: tokenisation (character or BPE), contiguous-window
// batching, AdamW with warm-up + cosine decay, gradient clipping, periodic validation perplexity, live text
// samples, and a checkpoint format that can be restored to continue training or to generate.
import { Rng } from "./rng.mjs";
import { GPT, sampleFromLogits } from "./layers.mjs";
import { noGrad } from "./tensor.mjs";
import { makeOptimizer, makeSchedule, clipGradNorm, hasNonFinite } from "./optim.mjs";
import { CharTokenizer, BPE, tokenizerFromJSON } from "./nlp.mjs";
import { DataError } from "./dataset.mjs";

export class LanguageModel {
  constructor({
    tokenizer = "char",
    vocabSize = 200,
    blockSize = 48,
    dim = 48,
    heads = 4,
    layers = 2,
    dropout = 0.0,
    lr = 0.003,
    steps = 400,
    batchSize = 8,
    warmup = 20,
    weightDecay = 0.01,
    gradClip = 1,
    evalEvery = 40,
    sampleEvery = 100,
    valFraction = 0.1,
    seed = "lm",
  } = {}) {
    if (dim % heads !== 0) throw new DataError("dim must be divisible by heads");
    if (dim * layers * dim > 4_000_000)
      throw new DataError(
        "That model is too large for the in-process trainer; reduce dim or layers.",
      );
    Object.assign(this, {
      tokenizerKind: tokenizer,
      vocabSize,
      blockSize,
      dim,
      heads,
      layers,
      dropout,
      lr,
      steps,
      batchSize,
      warmup,
      weightDecay,
      gradClip,
      evalEvery,
      sampleEvery,
      valFraction,
    });
    this.seedLabel = seed;
    this.type = "gpt";
    this.task = "language-model";
  }

  fit(text, { onStep = null, onSample = null, shouldStop = null, samplePrompt = "" } = {}) {
    if (text.length < this.blockSize * 4)
      throw new DataError(
        `The corpus is too short (${text.length} characters); give at least ${this.blockSize * 4}.`,
      );
    const rng = new Rng(`${this.seedLabel}/train`);
    this.tokenizer =
      this.tokenizerKind === "bpe"
        ? new BPE({ vocabSize: this.vocabSize }).train(text)
        : new CharTokenizer().train(text);
    const ids = this.tokenizer.encode(text);
    const nVal = Math.max(this.blockSize + 2, Math.floor(ids.length * this.valFraction));
    const train = ids.slice(0, ids.length - nVal);
    const val = ids.slice(ids.length - nVal);
    if (train.length < this.blockSize + 2)
      throw new DataError(
        "The training split is shorter than one block; lower blockSize or provide more text.",
      );
    this.model = new GPT({
      vocab: this.tokenizer.size,
      blockSize: this.blockSize,
      dim: this.dim,
      heads: this.heads,
      layers: this.layers,
      dropout: this.dropout,
      rng: new Rng(`${this.seedLabel}/init`),
    });
    const params = this.model.parameters();
    const opt = makeOptimizer("adamw", params, {
      lr: this.lr,
      weightDecay: this.weightDecay,
      betas: [0.9, 0.95],
    });
    const schedule = makeSchedule({
      type: "cosine",
      baseLr: this.lr,
      totalSteps: this.steps,
      warmupSteps: this.warmup,
      minLrRatio: 0.1,
    });
    this.history = [];
    this.samples = [];
    const prompt = samplePrompt ? this.tokenizer.encode(samplePrompt) : [train[0]];
    const B = this.batchSize;
    const Tn = this.blockSize;
    let smooth = null;
    for (let step = 1; step <= this.steps; step++) {
      if (shouldStop?.()) break;
      this.model.train(true);
      const x = new Int32Array(B * Tn);
      const y = new Int32Array(B * Tn);
      for (let b = 0; b < B; b++) {
        const start = rng.int(0, train.length - Tn - 2);
        for (let t = 0; t < Tn; t++) {
          x[b * Tn + t] = train[start + t];
          y[b * Tn + t] = train[start + t + 1];
        }
      }
      const loss = this.model.loss(x, y, B, Tn);
      opt.zeroGrad();
      loss.backward();
      const gn = clipGradNorm(params, this.gradClip);
      opt.setLr(schedule(step - 1));
      opt.step();
      if (hasNonFinite(params))
        throw new DataError("Language-model training diverged; lower the learning rate.");
      const l = loss.item();
      smooth = smooth === null ? l : 0.9 * smooth + 0.1 * l;
      const rec = {
        step,
        loss: l,
        smoothLoss: smooth,
        lr: opt.lr,
        gradNorm: gn,
        valLoss: null,
        perplexity: null,
      };
      if (step % this.evalEvery === 0 || step === this.steps) {
        rec.valLoss = this.model.evaluateNll(val);
        rec.perplexity = Math.exp(rec.valLoss);
        this.model.train(true);
      }
      this.history.push(rec);
      onStep?.(rec);
      if (onSample && (step % this.sampleEvery === 0 || step === this.steps)) {
        const sample = this.generate(prompt, 120, {
          temperature: 0.8,
          rng: new Rng(`${this.seedLabel}/s${step}`),
        });
        this.samples.push({ step, text: sample });
        onSample({ step, text: sample });
      }
    }
    this.model.eval();
    const final = this.history.filter((h) => h.valLoss !== null).at(-1);
    this.finalValLoss = final?.valLoss ?? null;
    this.finalPerplexity = final?.perplexity ?? null;
    this.uniformPerplexity = this.tokenizer.size;
    return this;
  }

  generate(promptIds, maxNew = 100, opts = {}) {
    const ids = this.model.generate(promptIds, maxNew, opts);
    return this.tokenizer.decode(ids);
  }

  generateText(prompt, maxNew = 100, opts = {}) {
    const enc = this.tokenizer.encode(prompt || "");
    const start = enc.length ? enc : [0];
    return this.generate(start, maxNew, opts);
  }

  // Probabilities for the next token after a prompt (top candidates).
  nextTokens(prompt, k = 8, temperature = 1) {
    const ids = this.tokenizer.encode(prompt).slice(-this.blockSize);
    if (!ids.length) throw new DataError("Provide a non-empty prompt");
    return noGrad(() => {
      this.model.eval();
      const logits = this.model.forward(Int32Array.from(ids), 1, ids.length);
      const V = this.model.vocab;
      const row = Array.from(
        logits.data.subarray((ids.length - 1) * V, ids.length * V),
        (v) => v / temperature,
      );
      const mx = Math.max(...row);
      const e = row.map((v) => Math.exp(v - mx));
      const z = e.reduce((s, v) => s + v, 0);
      return e
        .map((v, i) => ({ token: this.tokenizer.tokens[i], p: v / z }))
        .sort((a, b) => b.p - a.p)
        .slice(0, k);
    });
  }

  // Attention weights of the first layer's heads for a prompt, for visualisation.
  attention(prompt, layer = 0) {
    const ids = this.tokenizer.encode(prompt).slice(-this.blockSize);
    const attn = this.model.blocks[layer].attn;
    attn.keepAttention = true;
    noGrad(() => {
      this.model.eval();
      this.model.forward(Int32Array.from(ids), 1, ids.length);
    });
    attn.keepAttention = false;
    const { shape, data } = attn.lastAttention;
    const [, H, T] = shape;
    return {
      tokens: ids.map((i) => this.tokenizer.tokens[i]),
      heads: Array.from({ length: H }, (_, h) =>
        Array.from({ length: T }, (_, i) =>
          Array.from(data.subarray((h * T + i) * T, (h * T + i + 1) * T)),
        ),
      ),
    };
  }

  toJSON() {
    return {
      type: "gpt",
      config: this.model.config,
      tokenizer: this.tokenizer.toJSON(),
      state: this.model.stateDict(),
      history: this.history.filter((h, i) => i % 5 === 0 || h.valLoss !== null),
      samples: this.samples,
      finalPerplexity: this.finalPerplexity,
    };
  }

  static fromJSON(j) {
    const m = new LanguageModel({
      blockSize: j.config.blockSize,
      dim: j.config.dim,
      heads: j.config.heads,
      layers: j.config.layers,
    });
    m.tokenizer = tokenizerFromJSON(j.tokenizer);
    m.model = new GPT({ ...j.config, rng: new Rng("restore") });
    m.model.loadStateDict(j.state);
    m.model.eval();
    m.history = j.history || [];
    m.samples = j.samples || [];
    m.finalPerplexity = j.finalPerplexity;
    return m;
  }
}

export { sampleFromLogits };
