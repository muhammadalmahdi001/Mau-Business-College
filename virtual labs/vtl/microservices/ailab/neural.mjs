// Neural-network estimators on the autograd engine: a configurable MLP for classification and regression
// (mini-batches, any optimiser and schedule, dropout, batch/layer norm, class weights, label smoothing, gradient
// clipping, EMA, early stopping with best-weight restore, live epoch callbacks) and a bottleneck autoencoder.
import { Rng } from "./rng.mjs";
import {
  fromRows,
  Tensor,
  noGrad,
  crossEntropy,
  mse,
  huber,
  softmax as softmaxT,
  scale as scaleT,
} from "./tensor.mjs";
import { mlp, Linear, Activation, Sequential, Dropout } from "./layers.mjs";
import {
  makeOptimizer,
  makeSchedule,
  clipGradNorm,
  hasNonFinite,
  EMA,
  ReduceOnPlateau,
} from "./optim.mjs";
import { StandardScaler, scalerFromJSON } from "./preprocess.mjs";
import { mean, std, argmax, round } from "./linalg.mjs";
import { DataError } from "./dataset.mjs";

const finite = (v) => Number.isFinite(v);

export class NeuralNet {
  constructor({
    task = "classification",
    hidden = [64, 32],
    activation = "relu",
    dropout = 0,
    norm = "none",
    optimizer = "adam",
    lr = 0.01,
    schedule = "cosine",
    warmup = 0,
    epochs = 100,
    batchSize = 32,
    weightDecay = 1e-4,
    patience = 20,
    validationFraction = 0.15,
    classWeight = null,
    labelSmoothing = 0,
    gradClip = 5,
    ema = 0,
    loss = "auto",
    maxMillis = 0,
    seed = "nn",
  } = {}) {
    if (
      !Array.isArray(hidden) ||
      hidden.length > 10 ||
      hidden.some((h) => !Number.isInteger(h) || h < 1 || h > 1024)
    )
      throw new DataError("hidden must be up to 10 layer sizes between 1 and 1024");
    Object.assign(this, {
      task,
      hidden,
      activation,
      dropout,
      norm,
      optimizer,
      lr,
      schedule,
      warmup,
      epochs,
      batchSize,
      weightDecay,
      patience,
      validationFraction,
      classWeight,
      labelSmoothing,
      gradClip,
      ema,
      loss,
      maxMillis,
    });
    this.seedLabel = seed;
    this.type = "mlp";
  }

  build(inDim, outDim) {
    this.net = mlp([inDim, ...this.hidden, outDim], {
      activation: this.activation,
      dropout: this.dropout,
      norm: this.norm,
      rng: new Rng(`${this.seedLabel}/init`),
    });
    this.inDim = inDim;
    this.outDim = outDim;
  }

  fit(
    X,
    y,
    {
      nClasses = null,
      sampleWeight = null,
      validation = null,
      onEpoch = null,
      shouldStop = null,
    } = {},
  ) {
    const rng = new Rng(`${this.seedLabel}/train`);
    const n0 = X.length;
    const d = X[0].length;
    const K = this.task === "classification" ? nClasses || Math.max(...y) + 1 : 1;
    this.nClasses = this.task === "classification" ? K : 0;
    this.nFeatures = d;
    let Xtr = X;
    let ytr = Array.from(y);
    let val = validation;
    if (!val && this.validationFraction > 0 && n0 >= 20) {
      const perm = Array.from(rng.permutation(n0));
      const nv = Math.max(4, Math.round(n0 * this.validationFraction));
      val = { X: perm.slice(0, nv).map((i) => X[i]), y: perm.slice(0, nv).map((i) => y[i]) };
      Xtr = perm.slice(nv).map((i) => X[i]);
      ytr = perm.slice(nv).map((i) => y[i]);
    }
    const n = Xtr.length;
    this.scaler = new StandardScaler().fit(Xtr);
    this.yMean = 0;
    this.yStd = 1;
    if (this.task === "regression") {
      this.yMean = mean(ytr);
      this.yStd = std(ytr, 0) || 1;
    }
    const prep = (rows) => fromRows(this.scaler.transform(rows));
    const Xt = this.scaler.transform(Xtr);
    const targetOf = (v) => (v - this.yMean) / this.yStd;
    const Xv = val ? prep(val.X) : null;
    const yv = val ? Array.from(val.y) : null;
    this.build(d, this.task === "classification" ? K : 1);
    const params = this.net.parameters();
    const stepsPerEpoch = Math.ceil(n / this.batchSize);
    const totalSteps = stepsPerEpoch * this.epochs;
    const scheduleFn = makeSchedule({
      type: this.schedule === "plateau" ? "constant" : this.schedule,
      baseLr: this.lr,
      totalSteps,
      warmupSteps: this.warmup * stepsPerEpoch,
    });
    const opt = makeOptimizer(this.optimizer, params, {
      lr: this.lr,
      weightDecay: this.optimizer === "adamw" ? this.weightDecay : this.weightDecay,
    });
    const plateau =
      this.schedule === "plateau"
        ? new ReduceOnPlateau({ patience: Math.max(2, Math.floor(this.patience / 3)) })
        : null;
    const ema = this.ema > 0 ? new EMA(params, this.ema) : null;
    const weights =
      this.task === "classification" && this.classWeight === "balanced"
        ? (() => {
            const c = new Array(K).fill(0);
            for (const v of ytr) c[v]++;
            return c.map((v) => n / (K * (v || 1)));
          })()
        : null;
    const t0 = Date.now();
    let step = 0;
    let best = { loss: Infinity, state: null, epoch: 0 };
    let bad = 0;
    this.history = [];
    this.stopReason = "epochs";
    for (let epoch = 1; epoch <= this.epochs; epoch++) {
      if (shouldStop?.()) {
        this.stopReason = "cancelled";
        break;
      }
      this.net.train(true);
      const order = rng.permutation(n);
      let epochLoss = 0;
      let seen = 0;
      let gnorm = 0;
      let lrNow = opt.lr;
      for (let s = 0; s < n; s += this.batchSize) {
        const m = Math.min(this.batchSize, n - s);
        const rows = new Array(m);
        const tgt = this.task === "classification" ? new Int32Array(m) : new Float64Array(m);
        for (let r = 0; r < m; r++) {
          const i = order[s + r];
          rows[r] = Xt[i];
          tgt[r] = this.task === "classification" ? ytr[i] : targetOf(ytr[i]);
        }
        if (this.norm === "batch" && m < 2) continue;
        const logits = this.net.forward(fromRows(rows));
        let loss;
        if (this.task === "classification")
          loss = crossEntropy(logits, tgt, { weights, labelSmoothing: this.labelSmoothing });
        else
          loss =
            this.loss === "huber"
              ? huber(logits, new Tensor(tgt, [m, 1]), 1)
              : mse(logits, new Tensor(tgt, [m, 1]));
        opt.zeroGrad();
        loss.backward();
        if (this.gradClip) gnorm = Math.max(gnorm, clipGradNorm(params, this.gradClip));
        lrNow = scheduleFn(step);
        opt.setLr(lrNow);
        opt.step();
        ema?.update();
        step++;
        epochLoss += loss.item() * m;
        seen += m;
      }
      if (hasNonFinite(params) || !finite(epochLoss)) {
        this.stopReason = "diverged";
        break;
      }
      const trainLoss = epochLoss / Math.max(1, seen);
      let valLoss = null;
      let valMetric = null;
      if (Xv) {
        ema?.applyShadow();
        const out = this.evaluate(Xv, yv);
        valLoss = out.loss;
        valMetric = out.metric;
        const snapshot = this.net.stateDict();
        if (valLoss < best.loss - 1e-6) {
          best = { loss: valLoss, state: snapshot, epoch };
          bad = 0;
        } else bad++;
        ema?.restore();
        if (plateau) opt.setLr(plateau.step(valLoss, opt.lr));
      } else if (trainLoss < best.loss - 1e-6) {
        best = { loss: trainLoss, state: this.net.stateDict(), epoch };
        bad = 0;
      } else bad++;
      const rec = { epoch, trainLoss, valLoss, valMetric, lr: lrNow, gradNorm: gnorm };
      this.history.push(rec);
      onEpoch?.(rec);
      if (this.patience > 0 && bad >= this.patience) {
        this.stopReason = "early stopping";
        break;
      }
      if (this.maxMillis && Date.now() - t0 > this.maxMillis) {
        this.stopReason = "time budget";
        break;
      }
    }
    if (this.stopReason === "diverged")
      throw new DataError(
        "Training diverged (the loss became NaN or infinite). Lower the learning rate, add gradient clipping or standardise the inputs.",
      );
    if (best.state) this.net.loadStateDict(best.state);
    this.bestEpoch = best.epoch;
    this.net.eval();
    this.trainMillis = Date.now() - t0;
    return this;
  }

  evaluate(Xt, y) {
    this.net.eval();
    return noGrad(() => {
      const logits = this.net.forward(Xt);
      if (this.task === "classification") {
        const t = Int32Array.from(y);
        const loss = crossEntropy(logits, t).item();
        const K = this.outDim;
        let ok = 0;
        for (let i = 0; i < t.length; i++) {
          let b = 0;
          for (let k = 1; k < K; k++) if (logits.data[i * K + k] > logits.data[i * K + b]) b = k;
          if (b === t[i]) ok++;
        }
        return { loss, metric: ok / t.length };
      }
      let sse = 0;
      for (let i = 0; i < y.length; i++)
        sse += (logits.data[i] * this.yStd + this.yMean - y[i]) ** 2;
      const rmse = Math.sqrt(sse / y.length);
      const target = Array.from(y, (v) => (v - this.yMean) / this.yStd);
      return {
        loss: mse(logits, new Tensor(Float64Array.from(target), [y.length, 1])).item(),
        metric: rmse,
      };
    });
  }

  forwardRows(X) {
    this.net.eval();
    return noGrad(() => this.net.forward(fromRows(this.scaler.transform(X))));
  }

  predictProba(X) {
    const logits = this.forwardRows(X);
    const K = this.outDim;
    return X.map((_, i) => {
      const z = logits.data.subarray(i * K, (i + 1) * K);
      let mx = -Infinity;
      for (const v of z) if (v > mx) mx = v;
      const e = Float64Array.from(z, (v) => Math.exp(v - mx));
      const s = e.reduce((a, v) => a + v, 0);
      return e.map((v) => v / s);
    });
  }

  predict(X) {
    if (this.task === "classification")
      return Int32Array.from(this.predictProba(X), (p) => argmax(p));
    const out = this.forwardRows(X);
    return Array.from(out.data, (v) => v * this.yStd + this.yMean);
  }

  // Activations of every hidden layer for one row: the "inside" view used by the explorer UI.
  activations(row) {
    this.net.eval();
    return noGrad(() => {
      let h = fromRows(this.scaler.transform([row]));
      const out = [];
      for (const layer of this.net.layers) {
        h = layer.forward(h);
        if (layer instanceof Activation)
          out.push({ layer: out.length + 1, values: Array.from(h.data) });
      }
      return out;
    });
  }

  get paramCount() {
    return this.net.paramCount();
  }

  toJSON() {
    return {
      type: "mlp",
      task: this.task,
      hidden: this.hidden,
      activation: this.activation,
      norm: this.norm,
      dropout: this.dropout,
      inDim: this.inDim,
      outDim: this.outDim,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      scaler: this.scaler.toJSON(),
      yMean: this.yMean,
      yStd: this.yStd,
      state: this.net.stateDict(),
      history: this.history,
      bestEpoch: this.bestEpoch,
    };
  }

  static fromJSON(j) {
    const m = new NeuralNet({
      task: j.task,
      hidden: j.hidden,
      activation: j.activation,
      norm: j.norm,
      dropout: j.dropout,
    });
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.scaler = scalerFromJSON(j.scaler);
    m.yMean = j.yMean;
    m.yStd = j.yStd;
    m.build(j.inDim, j.outDim);
    m.net.loadStateDict(j.state);
    m.net.eval();
    m.history = j.history || [];
    m.bestEpoch = j.bestEpoch;
    return m;
  }
}

// ---------------------------------------------------------------------------------------------
// Autoencoder
// ---------------------------------------------------------------------------------------------
export class Autoencoder {
  constructor({
    hidden = [16],
    bottleneck = 2,
    activation = "tanh",
    lr = 0.005,
    epochs = 150,
    batchSize = 32,
    weightDecay = 1e-5,
    contamination = 0.05,
    seed = "ae",
  } = {}) {
    Object.assign(this, {
      hidden,
      bottleneck,
      activation,
      lr,
      epochs,
      batchSize,
      weightDecay,
      contamination,
    });
    this.seedLabel = seed;
    this.type = "autoencoder";
    this.task = "anomaly";
  }

  fit(X, { onEpoch = null, shouldStop = null } = {}) {
    const rng = new Rng(`${this.seedLabel}/train`);
    const d = X[0].length;
    this.nFeatures = d;
    this.scaler = new StandardScaler().fit(X);
    const Z = this.scaler.transform(X);
    const sizesEnc = [d, ...this.hidden, this.bottleneck];
    const sizesDec = [this.bottleneck, ...[...this.hidden].reverse(), d];
    this.encoder = mlp(sizesEnc, {
      activation: this.activation,
      rng: new Rng(`${this.seedLabel}/enc`),
    });
    this.decoder = mlp(sizesDec, {
      activation: this.activation,
      rng: new Rng(`${this.seedLabel}/dec`),
    });
    const params = [...this.encoder.parameters(), ...this.decoder.parameters()];
    const opt = makeOptimizer("adam", params, { lr: this.lr, weightDecay: this.weightDecay });
    this.history = [];
    const n = Z.length;
    for (let epoch = 1; epoch <= this.epochs; epoch++) {
      if (shouldStop?.()) break;
      const order = rng.permutation(n);
      let total = 0;
      for (let s = 0; s < n; s += this.batchSize) {
        const m = Math.min(this.batchSize, n - s);
        const batch = fromRows(Array.from({ length: m }, (_, r) => Z[order[s + r]]));
        const recon = this.decoder.forward(this.encoder.forward(batch));
        const loss = mse(recon, batch);
        opt.zeroGrad();
        loss.backward();
        clipGradNorm(params, 5);
        opt.step();
        total += loss.item() * m;
      }
      this.history.push({ epoch, loss: total / n });
      onEpoch?.({ epoch, loss: total / n });
    }
    const errs = this.reconstructionError(X);
    const sorted = Float64Array.from(errs).sort();
    this.threshold =
      sorted[Math.min(sorted.length - 1, Math.floor((1 - this.contamination) * sorted.length))];
    return this;
  }

  encode(X) {
    return noGrad(() => {
      const t = this.encoder.forward(fromRows(this.scaler.transform(X)));
      return t.toRows();
    });
  }

  reconstruct(X) {
    return noGrad(() =>
      this.scaler.inverse(
        this.decoder.forward(this.encoder.forward(fromRows(this.scaler.transform(X)))).toRows(),
      ),
    );
  }

  reconstructionError(X) {
    const Z = this.scaler.transform(X);
    return noGrad(() => {
      const recon = this.decoder.forward(this.encoder.forward(fromRows(Z))).toRows();
      return Z.map((r, i) => {
        let s = 0;
        for (let j = 0; j < r.length; j++) s += (r[j] - recon[i][j]) ** 2;
        return s / r.length;
      });
    });
  }

  scoreSamples(X) {
    return this.reconstructionError(X);
  }
  predict(X) {
    return Int32Array.from(this.reconstructionError(X), (e) => (e >= this.threshold ? 1 : 0));
  }
}

export { Linear, Sequential, Dropout, scaleT, softmaxT, round };
