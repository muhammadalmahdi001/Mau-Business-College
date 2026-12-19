// Second group of worker tasks: unsupervised analysis (clustering, projections, anomalies), forecasting, language-model
// training, the live neural-network playground, reinforcement learning, and text analytics.
import { Rng } from "./rng.mjs";
import { fitPlan, applyPlanToFrame } from "./preprocess.mjs";
import { KMeans, GaussianMixture, DBSCAN, Agglomerative, chooseK, suggestEps } from "./cluster.mjs";
import { PCA, TSNE, mds, trustworthiness } from "./decomp.mjs";
import { IsolationForest } from "./trees.mjs";
import { Autoencoder, NeuralNet } from "./neural.mjs";
import {
  silhouette,
  daviesBouldin,
  calinskiHarabasz,
  adjustedRand,
  normalizedMutualInfo,
  purity,
  aucRoc,
  accuracy,
  classificationReport,
} from "./metrics.mjs";
import { Frame, DataError, trainTestSplit } from "./dataset.mjs";
import {
  acf,
  pacf,
  adfTest,
  decompose,
  detectPeriod,
  HoltWinters,
  autoArima,
  ARIMA,
  compareForecasters,
  detectAnomalies,
  changePoints,
  ljungBox,
} from "./timeseries.mjs";
import { LanguageModel } from "./lm.mjs";
import { generate } from "./synth.mjs";
import { mlp } from "./layers.mjs";
import { fromRows, noGrad, crossEntropy } from "./tensor.mjs";
import { makeOptimizer, makeSchedule, clipGradNorm } from "./optim.mjs";
import { StandardScaler } from "./preprocess.mjs";
import {
  GridWorld,
  CLASSIC_GRIDS,
  valueIteration,
  policyIteration,
  trainTabular,
  rollout,
  runBandit,
  trainReinforce,
  trainDQN,
  ACTION_NAMES,
} from "./rl.mjs";
import {
  TextVectorizer,
  BM25,
  NgramLM,
  WordEmbeddings,
  BPE,
  tokenizeWords,
  extractKeyphrases,
  splitSentences,
} from "./nlp.mjs";
import { LogisticRegression } from "./linear.mjs";
import { MultinomialNB } from "./instance.mjs";
import { sortClasses } from "./preprocess.mjs";
import { mean, median, std, argmax, round, quantile } from "./linalg.mjs";

const seedOf = (spec) => String(spec.seed ?? "ailab");

function designMatrix(frame, columns, scale = true) {
  const cols = (columns && columns.length ? columns : frame.names).filter(
    (n) => frame.has(n) && frame.col(n).type !== "text",
  );
  if (!cols.length) throw new DataError("Choose at least one numeric or categorical column");
  const sub = frame.select(cols);
  const fit = fitPlan(sub, {
    numeric: { scale: scale ? "standard" : "none" },
    categorical: { encode: "onehot", maxCategories: 15 },
    missingIndicators: false,
  });
  return { X: fit.X, plan: fit.plan, names: fit.plan.featureNames, sub };
}

const sampleIdx = (n, k, seed) =>
  n <= k
    ? Array.from({ length: n }, (_, i) => i)
    : new Rng(seed).sample(n, k).sort((a, b) => a - b);

// ---------------------------------------------------------------------------------------------
async function clusterTask(spec, ctx) {
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const { X, names, sub } = designMatrix(frame, spec.columns, spec.scale !== false);
  if (X.length < 10) throw new DataError("Clustering needs at least 10 rows");
  const algorithm = spec.algorithm || "kmeans";
  let params = { ...(spec.params || {}) };
  let selection = null;
  if (spec.chooseK && ["kmeans", "gmm", "agglomerative"].includes(algorithm)) {
    ctx.progress(0.1, "Scanning cluster counts");
    selection = chooseK(X.length > 2000 ? sampleIdx(X.length, 2000, seed).map((i) => X[i]) : X, {
      kMin: spec.chooseK.min || 2,
      kMax: Math.min(spec.chooseK.max || 10, 15),
      seed,
      onProgress: (r) => {
        ctx.event("k.candidate", r);
        ctx.metric("silhouette_by_k", r.silhouette, r.k);
      },
    });
    params.k = selection.suggestions.silhouette;
  }
  if (algorithm === "dbscan" && !params.eps) {
    const s = suggestEps(
      X.length > 3000 ? sampleIdx(X.length, 3000, seed).map((i) => X[i]) : X,
      params.minSamples || 5,
    );
    params.eps = s.eps;
    selection = { eps: s };
  }
  ctx.progress(0.4, `Fitting ${algorithm}`);
  let labels;
  let model;
  if (algorithm === "kmeans") {
    model = new KMeans({ k: params.k || 3, nInit: params.nInit || 5, seed }).fit(X, {
      onIter: (e) => {
        if (e.iteration % 5 === 0) ctx.metric("inertia", e.inertia, e.iteration);
      },
    });
    labels = model.labels;
  } else if (algorithm === "gmm") {
    model = new GaussianMixture({
      k: params.k || 3,
      covariance: params.covariance || "full",
      seed,
    }).fit(X, { onIter: (e) => ctx.metric("log_likelihood", e.logLik, e.iteration) });
    labels = model.predict(X);
  } else if (algorithm === "dbscan") {
    model = new DBSCAN({ eps: params.eps, minSamples: params.minSamples || 5 }).fit(X);
    labels = model.labels;
  } else if (algorithm === "agglomerative") {
    model = new Agglomerative({ k: params.k || 3, linkage: params.linkage || "ward" }).fit(
      X.length > 2500 ? X.slice(0, 2500) : X,
    );
    labels = model.labels;
    if (X.length > 2500) throw new DataError("Hierarchical clustering is limited to 2500 rows");
  } else throw new DataError("algorithm must be kmeans, gmm, dbscan or agglomerative");
  ctx.progress(0.7, "Scoring and profiling clusters");
  const ids = [...new Set(Array.from(labels))].sort((a, b) => a - b);
  const quality = {
    silhouette: silhouette(X, labels).mean,
    daviesBouldin: daviesBouldin(X, labels),
    calinskiHarabasz: calinskiHarabasz(X, labels),
  };
  for (const [k, v] of Object.entries(quality)) if (Number.isFinite(v)) ctx.metric(k, v, 0);
  const profiles = ids.map((id) => {
    const members = Array.from(labels, (l, i) => (l === id ? i : -1)).filter((i) => i >= 0);
    const profile = {
      cluster: id,
      size: members.length,
      share: members.length / X.length,
      columns: {},
    };
    for (const c of sub.columns) {
      const vals = members.map((i) => c.values[i]).filter((v) => v !== null);
      if (c.type === "numeric") {
        const all = c.values.filter((v) => v !== null);
        profile.columns[c.name] = {
          mean: mean(vals),
          median: median(vals),
          overallMean: mean(all),
          liftSd: (mean(vals) - mean(all)) / (std(all) || 1),
        };
      } else {
        const counts = new Map();
        for (const v of vals) counts.set(v, (counts.get(v) || 0) + 1);
        profile.columns[c.name] = {
          top: [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([v, n]) => ({ value: v, share: n / vals.length })),
        };
      }
    }
    profile.distinguishing = Object.entries(profile.columns)
      .filter(([, v]) => v.liftSd !== undefined)
      .sort((a, b) => Math.abs(b[1].liftSd) - Math.abs(a[1].liftSd))
      .slice(0, 3)
      .map(([name, v]) => ({ column: name, liftSd: v.liftSd }));
    return profile;
  });
  const pca = new PCA({ nComponents: 2 }).fit(X);
  const pick = sampleIdx(X.length, 1500, seed);
  const proj = pca.transform(pick.map((i) => X[i]));
  const out = {
    algorithm,
    params,
    selection,
    quality,
    clusters: profiles,
    noise: ids.includes(-1) ? profiles.find((p) => p.cluster === -1)?.size : 0,
    projection: {
      method: "pca",
      explained: Array.from(pca.explainedRatio),
      points: pick.map((i, k) => ({ x: proj[k][0], y: proj[k][1], cluster: labels[i] })),
    },
    featureCount: names.length,
  };
  if (spec.truth && frame.has(spec.truth)) {
    const truth = frame.col(spec.truth).values.map((v) => String(v));
    const mapped = sortClasses(truth);
    const t = truth.map((v) => mapped.indexOf(v));
    out.againstTruth = {
      column: spec.truth,
      adjustedRand: adjustedRand(t, Array.from(labels)),
      nmi: normalizedMutualInfo(t, Array.from(labels)),
      purity: purity(t, Array.from(labels)),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
async function embedTask(spec, ctx) {
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const { X, names } = designMatrix(frame, spec.columns, true);
  const method = spec.method || "pca";
  const dims = spec.dims === 3 ? 3 : 2;
  const pick = sampleIdx(
    X.length,
    method === "tsne" ? Math.min(2000, spec.maxPoints || 1000) : spec.maxPoints || 3000,
    seed,
  );
  const sample = pick.map((i) => X[i]);
  let coords;
  let info = {};
  if (method === "pca") {
    const p = new PCA({ nComponents: dims }).fit(X);
    coords = p.transform(sample);
    info = {
      explained: Array.from(p.explainedRatio),
      cumulative: p.cumulativeRatio,
      loadings: p
        .loadings(names)
        .slice(0, dims)
        .map((l) => ({ ...l, loadings: l.loadings.slice(0, 8) })),
    };
  } else if (method === "mds") {
    if (sample.length > 800) throw new DataError("MDS is limited to 800 points; lower maxPoints");
    const r = mds(sample, dims);
    coords = r.coords;
    info = { explained: r.explained };
  } else if (method === "tsne") {
    const t = new TSNE({
      perplexity: spec.perplexity || 30,
      nComponents: dims,
      iterations: spec.iterations || 600,
      seed,
    }).fit(sample, {
      shouldStop: ctx.cancelled,
      onIter: (e) => {
        ctx.metric("kl_divergence", e.kl, e.iteration);
        ctx.progress(
          Math.min(0.95, e.iteration / (spec.iterations || 600)),
          "Optimising embedding",
        );
        if (e.embedding)
          ctx.event("tsne.snapshot", { iteration: e.iteration, points: e.embedding });
      },
    });
    coords = t.embedding;
    info = {
      kl: t.kl,
      perplexity: t.perplexity,
      trustworthiness: sample.length <= 400 ? trustworthiness(sample, coords, 5) : null,
    };
  } else throw new DataError("method must be pca, mds or tsne");
  const color = spec.colorBy && frame.has(spec.colorBy) ? frame.col(spec.colorBy) : null;
  return {
    method,
    dims,
    info,
    points: pick.map((i, k) => ({
      i,
      c: Array.from(coords[k], (v) => round(v, 4)),
      color: color ? color.values[i] : null,
    })),
    colorBy: color ? { name: color.name, type: color.type } : null,
  };
}

// ---------------------------------------------------------------------------------------------
async function anomalyTask(spec, ctx) {
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const { X, names } = designMatrix(frame, spec.columns, true);
  const algorithm = spec.algorithm || "iforest";
  ctx.progress(0.2, `Fitting ${algorithm}`);
  let scores;
  let flags;
  let threshold;
  if (algorithm === "iforest") {
    const m = new IsolationForest({
      nTrees: spec.nTrees || 150,
      contamination: spec.contamination || 0.05,
      seed,
    }).fit(X);
    scores = m.scoreSamples(X);
    flags = m.predict(X);
    threshold = m.threshold;
  } else if (algorithm === "autoencoder") {
    const m = new Autoencoder({
      hidden: spec.hidden || [Math.max(4, Math.ceil(X[0].length * 0.75))],
      bottleneck: Math.max(1, Math.floor(X[0].length / 3)),
      epochs: spec.epochs || 100,
      contamination: spec.contamination || 0.05,
      seed,
    }).fit(X, {
      shouldStop: ctx.cancelled,
      onEpoch: (e) => {
        ctx.metric("reconstruction_loss", e.loss, e.epoch);
        ctx.progress((e.epoch / (spec.epochs || 100)) * 0.8, "Training autoencoder");
      },
    });
    scores = m.scoreSamples(X);
    flags = m.predict(X);
    threshold = m.threshold;
  } else if (algorithm === "gmm") {
    const m = new GaussianMixture({ k: spec.k || 3, covariance: "full", seed }).fit(X);
    const ll = m.scoreSamples(X);
    scores = ll.map((v) => -v);
    const sorted = Float64Array.from(scores).sort();
    threshold = sorted[Math.floor((1 - (spec.contamination || 0.05)) * sorted.length)];
    flags = Int32Array.from(scores, (s) => (s >= threshold ? 1 : 0));
  } else throw new DataError("algorithm must be iforest, autoencoder or gmm");
  const order = Array.from(scores, (s, i) => i).sort((a, b) => scores[b] - scores[a]);
  const colStats = frame.columns
    .filter((c) => c.type === "numeric")
    .map((c) => {
      const v = c.values.filter((x) => x !== null);
      return { name: c.name, mu: mean(v), sd: std(v) || 1 };
    });
  const top = order.slice(0, Math.min(spec.top || 25, order.length)).map((i) => {
    const rec = frame.records(1, i)[0];
    const reasons = colStats
      .map((c) => ({
        column: c.name,
        value: rec[c.name],
        z: rec[c.name] === null ? 0 : (rec[c.name] - c.mu) / c.sd,
      }))
      .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
      .slice(0, 3);
    return { row: i, score: scores[i], record: rec, reasons };
  });
  const out = {
    algorithm,
    threshold,
    flagged: Array.from(flags).reduce((s, v) => s + v, 0),
    rows: X.length,
    top,
    scoreHistogram: histogram(Array.from(scores), 30),
    featureCount: names.length,
  };
  if (spec.truth && frame.has(spec.truth)) {
    const raw = frame.col(spec.truth).values.map((v) => String(v));
    const positive =
      spec.positive ??
      (raw.includes("1")
        ? "1"
        : raw.includes("yes")
          ? "yes"
          : raw.includes("true")
            ? "true"
            : null);
    if (positive !== null) {
      const y = raw.map((v) => (v === String(positive) ? 1 : 0));
      const k = y.reduce((s, v) => s + v, 0);
      out.againstTruth = {
        auc: aucRoc(y, Array.from(scores)),
        precisionAtK: k ? order.slice(0, k).filter((i) => y[i] === 1).length / k : null,
        positives: k,
      };
    }
  }
  return out;
}

function histogram(a, bins) {
  const lo = Math.min(...a);
  const hi = Math.max(...a);
  const w = (hi - lo) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const v of a) counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++;
  return { edges: Array.from({ length: bins + 1 }, (_, i) => lo + i * w), counts };
}

// ---------------------------------------------------------------------------------------------
async function forecastTask(spec, ctx) {
  const frame = ctx.frame(spec.datasetId);
  const valueCol = spec.valueColumn || frame.columns.find((c) => c.type === "numeric")?.name;
  if (!valueCol) throw new DataError("Choose the numeric column to forecast");
  const vcol = frame.col(valueCol);
  if (vcol.type !== "numeric") throw new DataError(`"${valueCol}" is not numeric`);
  let idx = Array.from({ length: frame.nrows }, (_, i) => i);
  const tcol =
    spec.timeColumn && frame.has(spec.timeColumn)
      ? frame.col(spec.timeColumn)
      : frame.columns.find((c) => c.type === "datetime");
  if (tcol) idx.sort((a, b) => (tcol.values[a] ?? 0) - (tcol.values[b] ?? 0));
  idx = idx.filter((i) => vcol.values[i] !== null);
  const x = idx.map((i) => vcol.values[i]);
  if (x.length < 30) throw new DataError("Forecasting needs at least 30 observations");
  const horizon = Math.min(Math.max(1, spec.horizon || 24), Math.floor(x.length / 2));
  ctx.progress(0.05, "Analysing the series");
  const detected = spec.period ? { period: spec.period } : detectPeriod(x);
  const period = detected?.period || 1;
  const analysis = {
    n: x.length,
    period,
    periodSource: spec.period
      ? "given"
      : detected
        ? "detected from the autocorrelation"
        : "none found",
    adf: adfTest(x),
    acf: acf(x, 30),
    pacf: pacf(x, 20),
  };
  if (period > 1 && x.length >= 2 * period) {
    const dc = decompose(x, period);
    analysis.decomposition = {
      seasonalStrength: dc.seasonalStrength,
      trendStrength: dc.trendStrength,
      seasonalIndices: dc.seasonalIndices,
      trend: dc.trend.filter((_, i) => i % Math.ceil(x.length / 200) === 0),
      seasonal: dc.seasonal.slice(0, period * 2),
    };
  }
  ctx.progress(0.25, "Backtesting candidate forecasters");
  const methods =
    spec.methods && spec.methods.length
      ? spec.methods
      : ["naive", period > 1 ? "seasonal_naive" : "drift", "holt_winters", "arima"];
  const comparison = compareForecasters(x, {
    methods,
    horizon: Math.min(horizon, Math.floor(x.length / 4)),
    period,
    step: Math.max(1, Math.floor(horizon / 2)),
  });
  for (const c of comparison)
    if (c.rmse !== undefined) ctx.metric("backtest_rmse", c.rmse, methods.indexOf(c.method));
  const best = spec.method || comparison.find((c) => !c.error)?.method;
  ctx.progress(0.6, `Fitting ${best} on the full series`);
  let fc;
  let model = {};
  if (best === "holt_winters") {
    const hw = new HoltWinters({ period, trend: "add", seasonal: period > 1 ? "add" : "none" }).fit(
      x,
    );
    fc = hw.forecast(horizon, { level: spec.level || 0.95 });
    model = { params: hw.params, aicc: hw.aicc, sigma: hw.sigma };
    analysis.ljungBox = ljungBox(hw.residuals, Math.min(20, Math.floor(x.length / 5)));
  } else if (best === "auto_arima" || best === "arima") {
    const auto = autoArima(x, { maxP: 3, maxQ: 2 });
    fc = auto.model.forecast(horizon, { level: spec.level || 0.95 });
    model = { order: auto.order, tried: auto.tried.slice(0, 5), summary: auto.model.summary() };
    analysis.ljungBox = model.summary.ljungBox;
  } else {
    const f = compareForecasters.length ? null : null;
    void f;
    const hw = new HoltWinters({
      period,
      trend: best === "drift" ? "add" : "none",
      seasonal: best === "seasonal_naive" ? "add" : "none",
    }).fit(x);
    fc = hw.forecast(horizon, { level: spec.level || 0.95 });
  }
  const step =
    tcol && idx.length > 1
      ? median(idx.slice(1).map((i, k) => tcol.values[i] - tcol.values[idx[k]]))
      : 1;
  const last = tcol ? tcol.values[idx.at(-1)] : x.length - 1;
  const when = (k) => (tcol ? new Date(last + step * (k + 1)).toISOString() : x.length + k);
  const anomalies = detectAnomalies(x, { period: period > 1 ? period : 0 });
  const changes = changePoints(x);
  const hist = x.length > 600 ? x.filter((_, i) => i % Math.ceil(x.length / 600) === 0) : x;
  return {
    valueColumn: valueCol,
    horizon,
    method: best,
    model,
    analysis,
    comparison,
    forecast: fc.mean.map((m, k) => ({
      t: when(k),
      mean: m,
      lower: fc.lower[k],
      upper: fc.upper[k],
    })),
    level: fc.level,
    history: { stride: Math.ceil(x.length / hist.length), values: hist },
    anomalies: anomalies.anomalies.slice(0, 40),
    changePoints: changes,
  };
}

// ---------------------------------------------------------------------------------------------
async function trainLmTask(spec, ctx) {
  let text = spec.text || "";
  if (!text && spec.datasetId) {
    const f = ctx.frame(spec.datasetId);
    const col = spec.textColumn
      ? f.col(spec.textColumn)
      : f.columns.find((c) => c.type === "text" || c.type === "categorical");
    if (!col) throw new DataError("The dataset has no text column");
    text = col.values.filter((v) => v !== null).join("\n");
  }
  if (!text) throw new DataError('Provide "text" or a dataset with a text column');
  if (text.length > 400000) text = text.slice(0, 400000);
  const cfg = spec.config || {};
  const lm = new LanguageModel({
    tokenizer: cfg.tokenizer || "char",
    vocabSize: cfg.vocabSize,
    blockSize: cfg.blockSize || 32,
    dim: cfg.dim || 32,
    heads: cfg.heads || 4,
    layers: cfg.layers || 2,
    lr: cfg.lr || 0.004,
    steps: Math.min(2000, cfg.steps || 300),
    batchSize: cfg.batchSize || 8,
    evalEvery: cfg.evalEvery || 25,
    sampleEvery: cfg.sampleEvery || 100,
    dropout: cfg.dropout || 0,
    seed: seedOf(spec),
  });
  ctx.progress(0.01, "Tokenising");
  lm.fit(text, {
    samplePrompt: spec.prompt || "",
    shouldStop: ctx.cancelled,
    onStep: (r) => {
      ctx.metric("loss", r.loss, r.step);
      ctx.metric("lr", r.lr, r.step);
      ctx.metric("grad_norm", r.gradNorm, r.step);
      if (r.valLoss !== null) {
        ctx.metric("val_loss", r.valLoss, r.step);
        ctx.metric("perplexity", r.perplexity, r.step);
      }
      if (r.step % 5 === 0) ctx.progress(r.step / lm.steps, `Step ${r.step}/${lm.steps}`);
    },
    onSample: (s) => ctx.event("lm.sample", s),
  });
  const final = lm.generate(
    lm.tokenizer.encode((spec.prompt || "").slice(0, 20)).length
      ? lm.tokenizer.encode(spec.prompt.slice(0, 20))
      : [1],
    200,
    { temperature: 0.8, rng: new Rng("final") },
  );
  const modelJson = lm.toJSON();
  return {
    parameters: lm.model.paramCount(),
    tokens: lm.tokenizer.size,
    finalValLoss: lm.finalValLoss,
    finalPerplexity: lm.finalPerplexity,
    uniformPerplexity: lm.uniformPerplexity,
    samples: lm.samples,
    finalSample: final,
    note: "A perplexity far below the vocabulary size shows the model learned structure; with a small corpus it will mostly memorise phrases.",
    artifacts:
      JSON.stringify(modelJson).length < 1.8 * 1048576
        ? [{ name: "lm-model", type: "lm", data: modelJson }]
        : [],
  };
}

// ---------------------------------------------------------------------------------------------
// Playground: a small network learns a 2-D problem while decision-boundary snapshots stream out.
async function playgroundTask(spec, ctx) {
  const seed = seedOf(spec);
  const gen = generate(spec.dataset || "moons", { n: spec.n || 300, noise: spec.noise, seed });
  const f = gen.frame;
  const X = f.records().map((r) => Float64Array.of(r.x1, r.x2));
  const labels = f.col("label").values;
  const classes = sortClasses(labels);
  const y = Int32Array.from(labels, (l) => classes.indexOf(l));
  const split = trainTestSplit(X.length, {
    testSize: 0.25,
    stratify: Array.from(y),
    rng: new Rng(`${seed}/pg`),
  });
  const scaler = new StandardScaler().fit(split.train.map((i) => X[i]));
  const Xtr = scaler.transform(split.train.map((i) => X[i]));
  const Xte = scaler.transform(split.test.map((i) => X[i]));
  const ytr = Int32Array.from(split.train, (i) => y[i]);
  const yte = Int32Array.from(split.test, (i) => y[i]);
  const hidden = spec.hidden || [8, 8];
  const net = mlp([2, ...hidden, classes.length], {
    activation: spec.activation || "tanh",
    rng: new Rng(`${seed}/net`),
  });
  const params = net.parameters();
  const epochs = Math.min(400, spec.epochs || 150);
  const opt = makeOptimizer(spec.optimizer || "adam", params, {
    lr: spec.lr || 0.03,
    weightDecay: spec.l2 || 0,
  });
  const sched = makeSchedule({
    type: spec.schedule || "cosine",
    baseLr: spec.lr || 0.03,
    totalSteps: epochs,
    minLrRatio: 0.05,
  });
  const gridN = Math.min(40, spec.gridSize || 28);
  const lo = [Math.min(...Xtr.map((r) => r[0])) - 0.5, Math.min(...Xtr.map((r) => r[1])) - 0.5];
  const hi = [Math.max(...Xtr.map((r) => r[0])) + 0.5, Math.max(...Xtr.map((r) => r[1])) + 0.5];
  const gridPoints = [];
  for (let i = 0; i < gridN; i++)
    for (let j = 0; j < gridN; j++)
      gridPoints.push(
        Float64Array.of(
          lo[0] + ((hi[0] - lo[0]) * j) / (gridN - 1),
          lo[1] + ((hi[1] - lo[1]) * i) / (gridN - 1),
        ),
      );
  const snapshot = () =>
    noGrad(() => {
      net.eval();
      const o = net.forward(fromRows(gridPoints));
      net.train(true);
      const K = classes.length;
      return Array.from({ length: gridPoints.length }, (_, p) => {
        const z = o.data.subarray(p * K, (p + 1) * K);
        const mx = Math.max(...z);
        const e = Array.from(z, (v) => Math.exp(v - mx));
        const s = e.reduce((a, v) => a + v, 0);
        return e[K - 1] / s;
      });
    });
  const evalSet = (A, b) =>
    noGrad(() => {
      net.eval();
      const o = net.forward(fromRows(A));
      net.train(true);
      const K = classes.length;
      let ok = 0;
      for (let i = 0; i < b.length; i++) {
        let bi = 0;
        for (let k = 1; k < K; k++) if (o.data[i * K + k] > o.data[i * K + bi]) bi = k;
        if (bi === b[i]) ok++;
      }
      return { loss: crossEntropy(o, b).item(), acc: ok / b.length };
    });
  const rng = new Rng(`${seed}/shuffle`);
  const history = [];
  const every = Math.max(1, Math.floor(epochs / 25));
  for (let epoch = 1; epoch <= epochs; epoch++) {
    if (ctx.cancelled()) break;
    net.train(true);
    const order = rng.permutation(Xtr.length);
    for (let s = 0; s < Xtr.length; s += 32) {
      const idx = Array.from(order.subarray(s, Math.min(Xtr.length, s + 32)));
      const loss = crossEntropy(
        net.forward(fromRows(idx.map((i) => Xtr[i]))),
        Int32Array.from(idx, (i) => ytr[i]),
      );
      opt.zeroGrad();
      loss.backward();
      clipGradNorm(params, 5);
      opt.setLr(sched(epoch - 1));
      opt.step();
    }
    const tr = evalSet(Xtr, ytr);
    const te = evalSet(Xte, yte);
    history.push({
      epoch,
      trainLoss: tr.loss,
      testLoss: te.loss,
      trainAcc: tr.acc,
      testAcc: te.acc,
    });
    ctx.metric("train_loss", tr.loss, epoch);
    ctx.metric("test_loss", te.loss, epoch);
    ctx.metric("train_accuracy", tr.acc, epoch);
    ctx.metric("test_accuracy", te.acc, epoch);
    ctx.progress(epoch / epochs, `Epoch ${epoch}`);
    if (epoch % every === 0 || epoch === epochs)
      ctx.event("playground.frame", {
        epoch,
        trainLoss: tr.loss,
        testLoss: te.loss,
        trainAcc: tr.acc,
        testAcc: te.acc,
        grid: snapshot().map((v) => round(v, 3)),
      });
  }
  return {
    dataset: spec.dataset || "moons",
    architecture: [2, ...hidden, classes.length],
    parameters: net.paramCount(),
    gridSize: gridN,
    bounds: { lo, hi },
    classes,
    history,
    final: history.at(-1),
    train: Xtr.map((r, i) => ({ x: r[0], y: r[1], c: ytr[i] })),
    test: Xte.map((r, i) => ({ x: r[0], y: r[1], c: yte[i] })),
    grid: snapshot().map((v) => round(v, 3)),
  };
}

// ---------------------------------------------------------------------------------------------
async function rlTask(spec, ctx) {
  const seed = seedOf(spec);
  const envName = spec.env || "gridworld";
  if (envName === "gridworld") {
    const layout =
      spec.grid && typeof spec.grid === "string" && CLASSIC_GRIDS[spec.grid]
        ? CLASSIC_GRIDS[spec.grid]
        : spec.layout || CLASSIC_GRIDS.small;
    const env = new GridWorld(layout, {
      slip: spec.slip ?? 0,
      stepCost: spec.stepCost ?? -0.04,
      seed: `${seed}/env`,
      maxSteps: 200,
    });
    const gamma = spec.gamma ?? 0.95;
    const optimal = valueIteration(env, { gamma });
    const alg = spec.algorithm || "q-learning";
    if (alg === "value-iteration")
      return {
        env: "gridworld",
        layout,
        algorithm: alg,
        V: Array.from(optimal.V),
        policy: Array.from(optimal.policy),
        iterations: optimal.iterations,
        convergence: optimal.history.slice(0, 200),
        rollout: rollout(
          new GridWorld(layout, { slip: 0, stepCost: spec.stepCost ?? -0.04, seed: "r" }),
          optimal.policy,
        ),
      };
    if (alg === "policy-iteration") {
      const pi = policyIteration(env, { gamma });
      return {
        env: "gridworld",
        layout,
        algorithm: alg,
        V: Array.from(pi.V),
        policy: Array.from(pi.policy),
        rounds: pi.rounds,
        agreesWithValueIteration: pi.policy.every(
          (a, s) => a === optimal.policy[s] || env.isTerminal(s) || env.isWall(s),
        ),
      };
    }
    const episodes = Math.min(5000, spec.episodes || 600);
    const res = trainTabular(env, {
      algorithm: alg,
      episodes,
      alpha: spec.alpha ?? 0.2,
      gamma,
      epsilonDecay: spec.epsilonDecay ?? Math.pow(0.02, 1 / episodes),
      planningSteps: spec.planning || 0,
      seed,
      shouldStop: ctx.cancelled,
      onEpisode: (e) => {
        ctx.metric("return", e.return, e.episode);
        ctx.metric("moving_average", e.movingAverage, e.episode);
        ctx.metric("epsilon", e.epsilon, e.episode);
        if (e.episode % 10 === 0) ctx.progress(e.episode / episodes, `Episode ${e.episode}`);
      },
    });
    const matches = res.policy.reduce(
      (s, a, st) => s + (env.isTerminal(st) || env.isWall(st) || a === optimal.policy[st] ? 1 : 0),
      0,
    );
    const playable = new GridWorld(layout, {
      slip: 0,
      stepCost: spec.stepCost ?? -0.04,
      seed: "greedy",
    });
    return {
      env: "gridworld",
      layout,
      algorithm: alg,
      episodes: res.returns.length,
      returns: thin(res.returns, 400),
      policy: Array.from(res.policy),
      V: Array.from(res.V),
      optimalPolicy: Array.from(optimal.policy),
      policyAgreement: matches / env.nStates,
      greedyRollout: rollout(playable, res.policy),
      actions: ACTION_NAMES,
    };
  }
  if (envName === "bandit") {
    const algs = spec.algorithms || ["epsilon-greedy", "ucb1", "thompson", "gradient"];
    const arms = spec.arms || [0.2, 0.45, 0.6, 0.7];
    const results = algs.map((a, i) => {
      ctx.progress(i / algs.length, a);
      return {
        algorithm: a,
        ...runBandit({
          arms,
          algorithm: a,
          steps: Math.min(20000, spec.steps || 2000),
          seed: `${seed}/${a}`,
          kind: spec.kind || "bernoulli",
        }),
      };
    });
    results.forEach((r) => ctx.metric(`regret_${r.algorithm}`, r.totalRegret, 0));
    return { env: "bandit", arms, results };
  }
  if (envName === "cartpole") {
    const alg = spec.algorithm || "dqn";
    const episodes = Math.min(400, spec.episodes || (alg === "dqn" ? 120 : 250));
    const onEpisode = (e) => {
      ctx.metric("episode_length", e.return, e.episode);
      ctx.metric("moving_average", e.movingAverage, e.episode);
      if (e.loss != null) ctx.metric("td_loss", e.loss, e.episode);
      ctx.progress(e.episode / episodes, `Episode ${e.episode}`);
    };
    if (alg === "reinforce") {
      const r = trainReinforce({ episodes, seed, shouldStop: ctx.cancelled, onEpisode });
      return {
        env: "cartpole",
        algorithm: alg,
        returns: thin(r.returns, 400),
        best: Math.max(...r.returns),
        final20: mean(r.returns.slice(-20)),
      };
    }
    const r = trainDQN({ episodes, seed, shouldStop: ctx.cancelled, onEpisode });
    return {
      env: "cartpole",
      algorithm: "dqn",
      returns: thin(r.returns, 400),
      best: Math.max(...r.returns),
      final20: mean(r.returns.slice(-20)),
      greedyEvaluation: r.evaluate(5),
      solvedThreshold: 195,
    };
  }
  throw new DataError("env must be gridworld, bandit or cartpole");
}

const thin = (a, k) => (a.length <= k ? a : a.filter((_, i) => i % Math.ceil(a.length / k) === 0));

// ---------------------------------------------------------------------------------------------
async function nlpTask(spec, ctx) {
  const seed = seedOf(spec);
  const op = spec.op || "classify";
  const frame = spec.datasetId ? ctx.frame(spec.datasetId) : null;
  const textCol = frame
    ? spec.textColumn
      ? frame.col(spec.textColumn)
      : frame.columns.find((c) => c.type === "text") ||
        frame.columns.find((c) => c.type === "categorical")
    : null;
  const texts = spec.texts || (textCol ? textCol.values.map((v) => v ?? "") : []);
  if (!texts.length) throw new DataError('Provide "texts" or a dataset with a text column');
  if (op === "classify") {
    const labelCol = frame.col(spec.labelColumn || frame.columns.at(-1).name);
    const labels = labelCol.values.map((v) => String(v));
    const classes = sortClasses(labels);
    const y = Int32Array.from(labels, (l) => classes.indexOf(l));
    const s = trainTestSplit(texts.length, {
      testSize: 0.25,
      stratify: labels,
      rng: new Rng(seed),
    });
    const vec = new TextVectorizer({
      mode: spec.model === "nb" ? "count" : "tfidf",
      ngramRange: spec.ngrams || [1, 2],
      minDf: 2,
      maxFeatures: spec.maxFeatures || 1500,
      stopwords: !!spec.stopwords,
    });
    const Xtr = vec.fitTransform(s.train.map((i) => texts[i]));
    const Xte = vec.transform(s.test.map((i) => texts[i]));
    const ytr = Int32Array.from(s.train, (i) => y[i]);
    const yte = Int32Array.from(s.test, (i) => y[i]);
    ctx.progress(0.4, "Training the classifier");
    const model =
      spec.model === "nb"
        ? new MultinomialNB({ alpha: 0.5 }).fit(Xtr, ytr, { nClasses: classes.length })
        : new LogisticRegression({ C: spec.C || 4, penalty: "l2" }).fit(Xtr, ytr, {
            nClasses: classes.length,
          });
    const pred = model.predict(Xte);
    const report = classificationReport(
      yte,
      pred,
      classes.map((_, k) => k),
    );
    const weights = [];
    if (model.W)
      model.W.forEach((w, k) => {
        const order = Array.from(w, (v, j) => j).sort((a, b) => w[b] - w[a]);
        weights.push({
          class: classes[model.nClasses === 2 ? 1 : k],
          top: order.slice(0, 10).map((j) => ({ term: vec.vocab[j], weight: w[j] })),
          bottom: order.slice(-6).map((j) => ({ term: vec.vocab[j], weight: w[j] })),
        });
      });
    const errors = Array.from(pred, (p, i) => (p !== yte[i] ? i : -1))
      .filter((i) => i >= 0)
      .slice(0, 8)
      .map((i) => ({
        text: texts[s.test[i]].slice(0, 200),
        actual: classes[yte[i]],
        predicted: classes[pred[i]],
      }));
    ctx.metric("test_accuracy", report.accuracy, 0);
    return {
      op,
      classes,
      vocabulary: vec.vocab.length,
      accuracy: report.accuracy,
      macroF1: report.macro.f1,
      report,
      termWeights: weights,
      errors,
      majorityBaseline:
        Math.max(...classes.map((_, k) => yte.filter((v) => v === k).length)) / yte.length,
    };
  }
  if (op === "search") {
    const index = new BM25().fit(texts);
    const queries = spec.queries || (spec.query ? [spec.query] : []);
    if (!queries.length) throw new DataError('Provide "query" or "queries"');
    return {
      op,
      documents: texts.length,
      results: queries.map((q) => ({ query: q, hits: index.search(q, spec.k || 5) })),
    };
  }
  if (op === "embeddings") {
    const sentences = texts
      .flatMap((t) => splitSentences(t))
      .map((s) => tokenizeWords(s, { stopwords: false }))
      .filter((s) => s.length > 2);
    const emb = new WordEmbeddings({
      dim: spec.dim || 24,
      window: spec.window || 4,
      minCount: spec.minCount || 2,
      seed,
    }).fit(sentences);
    const words = (spec.words || []).filter((w) => emb.index.has(w));
    const freq = emb.vocab.slice(0, 12);
    return {
      op,
      vocabulary: emb.vocab.length,
      neighbours: (words.length ? words : freq.slice(0, 6)).map((w) => ({
        word: w,
        similar: emb.similar(w, 6),
      })),
      analogies: (spec.analogies || []).map((a) => {
        try {
          return { query: a, answers: emb.analogy(a[0], a[1], a[2], 3) };
        } catch (e) {
          return { query: a, error: e.message };
        }
      }),
    };
  }
  if (op === "keyphrases")
    return {
      op,
      documents: texts
        .slice(0, 20)
        .map((t) => ({ text: t.slice(0, 120), keyphrases: extractKeyphrases(t, spec.k || 6) })),
    };
  if (op === "ngram") {
    const sentences = texts.flatMap((t) => splitSentences(t)).map((s) => tokenizeWords(s));
    const s = trainTestSplit(sentences.length, { testSize: 0.2, rng: new Rng(seed) });
    const train = s.train.map((i) => sentences[i]);
    const test = s.test.map((i) => sentences[i]);
    const orders = spec.orders || [1, 2, 3];
    const results = orders.map((order) => {
      const lm = new NgramLM({ order }).fit(train);
      return { order, trainPerplexity: lm.perplexity(train), testPerplexity: lm.perplexity(test) };
    });
    const lm = new NgramLM({ order: Math.max(...orders) }).fit(train);
    const rng = new Rng(seed);
    return {
      op,
      results,
      samples: Array.from({ length: 5 }, () => lm.generate(rng, { maxLen: 20 }).join(" ")),
      nextWords: spec.prefix ? lm.nextWords(tokenizeWords(spec.prefix), 8) : null,
    };
  }
  if (op === "bpe") {
    const corpus = texts.join("\n").slice(0, 200000);
    const bpe = new BPE({ vocabSize: spec.vocabSize || 300 }).train(corpus);
    const sample = (spec.sample || texts[0] || "").slice(0, 200);
    return {
      op,
      vocabulary: bpe.size,
      merges: bpe.merges.slice(0, 40),
      compressionChars: bpe.compression(corpus),
      example: { text: sample, pieces: bpe.pieces(sample), ids: bpe.encode(sample) },
    };
  }
  throw new DataError("op must be classify, search, embeddings, keyphrases, ngram or bpe");
}

export const EXPLORE_TASKS = {
  cluster: {
    run: clusterTask,
    description:
      "Cluster a dataset (k-means, GMM, DBSCAN, hierarchical) with model selection and cluster profiles.",
  },
  embed: {
    run: embedTask,
    description: "Project a dataset to 2-D/3-D with PCA, MDS or t-SNE (streams t-SNE snapshots).",
  },
  anomaly: {
    run: anomalyTask,
    description:
      "Detect anomalies with isolation forest, autoencoder or Gaussian mixture; explains the top rows.",
  },
  forecast: {
    run: forecastTask,
    description:
      "Analyse and forecast a series: decomposition, stationarity, backtested method comparison, intervals, anomalies, change points.",
  },
  train_lm: {
    run: trainLmTask,
    description:
      "Train a small transformer language model on text with live loss, perplexity and samples.",
  },
  playground: {
    run: playgroundTask,
    description:
      "Train a small network on a 2-D problem and stream the decision boundary as it learns.",
  },
  rl: {
    run: rlTask,
    description: "Reinforcement learning: grid-world control, bandits, CartPole (REINFORCE, DQN).",
  },
  nlp: {
    run: nlpTask,
    description:
      "Text analytics: classification, BM25 search, embeddings, key phrases, n-gram models, BPE.",
  },
};

export { NeuralNet, Frame, accuracy, quantile, argmax, applyPlanToFrame };
