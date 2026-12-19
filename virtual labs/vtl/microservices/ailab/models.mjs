// The algorithm catalogue. Every estimator is exposed through one adapter with a uniform contract
// (fit / predictLabels / predictProba / predictValues / importance / toJSON) and a typed hyper-parameter schema
// that is used for request validation, search-space generation, and the lab UI.
import { LinearModel, LogisticRegression } from "./linear.mjs";
import { DecisionTree, RandomForest, GradientBoosting, IsolationForest } from "./trees.mjs";
import {
  KNN,
  GaussianNB,
  MultinomialNB,
  BernoulliNB,
  DiscriminantAnalysis,
  NearestCentroid,
} from "./instance.mjs";
import { SVC } from "./svm.mjs";
import { KMeans, DBSCAN, GaussianMixture, Agglomerative } from "./cluster.mjs";
import { PCA } from "./decomp.mjs";
import { NeuralNet, Autoencoder } from "./neural.mjs";
import { mean, median, argmax } from "./linalg.mjs";
import { DataError } from "./dataset.mjs";

const P = {
  int: (def, min, max, description, extra = {}) => ({
    type: "int",
    default: def,
    min,
    max,
    description,
    ...extra,
  }),
  float: (def, min, max, description, extra = {}) => ({
    type: "float",
    default: def,
    min,
    max,
    description,
    ...extra,
  }),
  enum: (def, choices, description, extra = {}) => ({
    type: "enum",
    default: def,
    choices,
    description,
    ...extra,
  }),
  bool: (def, description, extra = {}) => ({ type: "bool", default: def, description, ...extra }),
  ints: (def, description, extra = {}) => ({
    type: "intlist",
    default: def,
    min: 1,
    max: 1024,
    maxLength: 10,
    description,
    ...extra,
  }),
  any: (def, description) => ({ type: "any", default: def, description }),
};

class Dummy {
  constructor({ task = "classification", strategy = "prior" } = {}) {
    Object.assign(this, { task, strategy });
    this.type = "dummy";
  }

  fit(X, y, { nClasses = null } = {}) {
    if (this.task === "classification") {
      const K = nClasses || Math.max(...y) + 1;
      const c = new Array(K).fill(0);
      for (const v of y) c[v]++;
      this.prior = c.map((v) => v / y.length);
      this.nClasses = K;
    } else this.value = this.strategy === "median" ? median(Array.from(y)) : mean(Array.from(y));
    return this;
  }

  predictProba(X) {
    return X.map(() => Float64Array.from(this.prior));
  }
  predict(X) {
    return this.task === "classification"
      ? Int32Array.from(X, () => argmax(this.prior))
      : X.map(() => this.value);
  }
  toJSON() {
    return {
      type: "dummy",
      task: this.task,
      prior: this.prior,
      value: this.value ?? null,
      nClasses: this.nClasses ?? 0,
    };
  }
  static fromJSON(j) {
    const d = new Dummy({ task: j.task });
    d.prior = j.prior;
    d.value = j.value;
    d.nClasses = j.nClasses;
    return d;
  }
}

// Each entry: how to build the raw model and how to call its fit.
export const ALGORITHMS = {
  dummy: {
    name: "Baseline (prior / mean)",
    family: "baseline",
    tasks: ["classification", "regression"],
    description:
      "Predicts the class prior or the mean. Anything that does not beat this has learned nothing.",
    params: {
      strategy: P.enum(
        "prior",
        ["prior", "median"],
        "Regression only: predict the mean or the median.",
      ),
    },
    build: (p, t) => new Dummy({ task: t, strategy: p.strategy }),
  },
  linear: {
    name: "Linear regression (OLS)",
    family: "linear",
    tasks: ["regression"],
    description:
      "Ordinary least squares with coefficient inference (standard errors, t-tests, intervals, VIF).",
    params: {},
    build: (p) => new LinearModel({ penalty: "none" }),
  },
  ridge: {
    name: "Ridge regression",
    family: "linear",
    tasks: ["regression"],
    description: "L2-penalised least squares; stabilises collinear features.",
    params: {
      alpha: P.float(1, 1e-6, 1e4, "L2 strength (on standardised features).", {
        log: true,
        tune: true,
      }),
    },
    build: (p) => new LinearModel({ penalty: "ridge", alpha: p.alpha }),
  },
  lasso: {
    name: "Lasso regression",
    family: "linear",
    tasks: ["regression"],
    description: "L1-penalised least squares; sets weak coefficients exactly to zero.",
    params: {
      alpha: P.float(0.05, 1e-6, 100, "L1 strength (on standardised features).", {
        log: true,
        tune: true,
      }),
      maxIter: P.int(2000, 10, 20000, "Coordinate-descent sweeps."),
    },
    build: (p) => new LinearModel({ penalty: "lasso", alpha: p.alpha, maxIter: p.maxIter }),
  },
  elasticnet: {
    name: "Elastic net",
    family: "linear",
    tasks: ["regression"],
    description: "Mix of L1 and L2 penalties.",
    params: {
      alpha: P.float(0.05, 1e-6, 100, "Overall penalty strength.", { log: true, tune: true }),
      l1Ratio: P.float(0.5, 0, 1, "Share of the L1 penalty.", { tune: true }),
    },
    build: (p) => new LinearModel({ penalty: "elasticnet", alpha: p.alpha, l1Ratio: p.l1Ratio }),
  },
  logistic: {
    name: "Logistic regression",
    family: "linear",
    tasks: ["classification"],
    description: "Binary or multinomial logit with L1 / L2 regularisation and odds ratios.",
    params: {
      C: P.float(1, 1e-4, 1e4, "Inverse regularisation strength.", { log: true, tune: true }),
      penalty: P.enum("l2", ["l2", "l1", "none"], "Regularisation type."),
      classWeight: P.enum("none", ["none", "balanced"], "Re-weight classes by inverse frequency."),
      maxIter: P.int(300, 10, 5000, "Maximum optimiser iterations."),
    },
    build: (p) =>
      new LogisticRegression({
        C: p.C,
        penalty: p.penalty,
        classWeight: p.classWeight === "balanced" ? "balanced" : null,
        maxIter: p.maxIter,
      }),
  },
  tree: {
    name: "Decision tree (CART)",
    family: "tree",
    tasks: ["classification", "regression"],
    description: "Axis-aligned splits; interpretable rules, pruning and decision paths.",
    params: {
      maxDepth: P.int(6, 1, 30, "Maximum depth.", { tune: true }),
      minSamplesLeaf: P.int(2, 1, 500, "Minimum rows per leaf.", {
        tune: true,
        log: true,
        capByN: 0.1,
      }),
      minSamplesSplit: P.int(4, 2, 1000, "Minimum rows to split."),
      criterion: P.enum(
        "gini",
        ["gini", "entropy", "mse"],
        "Split criterion (mse for regression).",
      ),
      ccpAlpha: P.float(0, 0, 1, "Cost-complexity pruning strength."),
      classWeight: P.enum("none", ["none", "balanced"], "Class re-weighting."),
    },
    build: (p, t, seed) =>
      new DecisionTree({
        task: t,
        maxDepth: p.maxDepth,
        minSamplesLeaf: p.minSamplesLeaf,
        minSamplesSplit: p.minSamplesSplit,
        criterion: t === "regression" ? "mse" : p.criterion === "mse" ? "gini" : p.criterion,
        ccpAlpha: p.ccpAlpha,
        classWeight: p.classWeight === "balanced" ? "balanced" : null,
        seed,
      }),
  },
  forest: {
    name: "Random forest",
    family: "ensemble",
    tasks: ["classification", "regression"],
    description: "Bagged decorrelated trees with out-of-bag error and importances.",
    params: {
      nTrees: P.int(100, 5, 500, "Number of trees.", { tune: true }),
      maxDepth: P.int(12, 1, 30, "Maximum depth.", { tune: true }),
      minSamplesLeaf: P.int(1, 1, 200, "Minimum rows per leaf.", {
        tune: true,
        log: true,
        capByN: 0.05,
      }),
      maxFeatures: P.enum(
        "auto",
        ["auto", "sqrt", "log2", "third"],
        "Features considered per split.",
      ),
      classWeight: P.enum("none", ["none", "balanced"], "Class re-weighting."),
    },
    build: (p, t, seed) =>
      new RandomForest({
        task: t,
        nTrees: p.nTrees,
        maxDepth: p.maxDepth,
        minSamplesLeaf: p.minSamplesLeaf,
        maxFeatures: p.maxFeatures,
        classWeight: p.classWeight === "balanced" ? "balanced" : null,
        seed,
      }),
  },
  gbm: {
    name: "Gradient boosting",
    family: "ensemble",
    tasks: ["classification", "regression"],
    description: "Second-order boosted trees with shrinkage, subsampling and early stopping.",
    params: {
      nEstimators: P.int(150, 5, 1000, "Boosting rounds.", { tune: true }),
      learningRate: P.float(0.1, 0.005, 1, "Shrinkage per round.", { log: true, tune: true }),
      maxDepth: P.int(3, 1, 10, "Tree depth.", { tune: true }),
      subsample: P.float(1, 0.3, 1, "Row fraction per round.", { tune: true }),
      colsample: P.float(1, 0.3, 1, "Feature fraction per round."),
      lambda: P.float(1, 0, 100, "L2 on leaf weights.", { tune: true }),
      minChildWeight: P.float(1, 0, 100, "Minimum hessian sum per child."),
      earlyStopping: P.int(
        0,
        0,
        100,
        "Stop after this many rounds without validation gain (0 = off).",
      ),
      loss: P.enum("squared", ["squared", "absolute", "huber"], "Regression loss."),
    },
    build: (p, t, seed) =>
      new GradientBoosting({
        task: t,
        nEstimators: p.nEstimators,
        learningRate: p.learningRate,
        maxDepth: p.maxDepth,
        subsample: p.subsample,
        colsample: p.colsample,
        lambda: p.lambda,
        minChildWeight: p.minChildWeight,
        earlyStoppingRounds: p.earlyStopping,
        loss: p.loss,
        seed,
      }),
  },
  knn: {
    name: "k-nearest neighbours",
    family: "instance",
    tasks: ["classification", "regression"],
    description: "Predicts from the k closest training rows (KD-tree accelerated).",
    params: {
      k: P.int(5, 1, 200, "Neighbours.", { tune: true, capByN: 0.2 }),
      weights: P.enum("uniform", ["uniform", "distance"], "Vote weighting.", { tune: true }),
      metric: P.enum("euclidean", ["euclidean", "manhattan", "cosine"], "Distance."),
    },
    build: (p, t) => new KNN({ task: t, k: p.k, weights: p.weights, metric: p.metric }),
  },
  gnb: {
    name: "Gaussian naive Bayes",
    family: "probabilistic",
    tasks: ["classification"],
    description: "Class-conditional Gaussians with independent features.",
    params: { varSmoothing: P.float(1e-9, 1e-12, 1, "Variance floor.", { log: true }) },
    build: (p) => new GaussianNB({ varSmoothing: p.varSmoothing }),
  },
  mnb: {
    name: "Multinomial naive Bayes",
    family: "probabilistic",
    tasks: ["classification"],
    description: "Count-based Bayes for text-like non-negative features.",
    params: { alpha: P.float(1, 1e-4, 10, "Laplace smoothing.", { log: true, tune: true }) },
    build: (p) => new MultinomialNB({ alpha: p.alpha }),
  },
  lda: {
    name: "Linear discriminant analysis",
    family: "probabilistic",
    tasks: ["classification"],
    description: "Shared-covariance Gaussians: linear boundaries.",
    params: { regularization: P.float(1e-4, 1e-8, 1, "Covariance shrinkage.", { log: true }) },
    build: (p) => new DiscriminantAnalysis({ kind: "lda", regularization: p.regularization }),
  },
  qda: {
    name: "Quadratic discriminant analysis",
    family: "probabilistic",
    tasks: ["classification"],
    description: "Per-class covariance: quadratic boundaries.",
    params: { regularization: P.float(1e-3, 1e-8, 1, "Covariance shrinkage.", { log: true }) },
    build: (p) => new DiscriminantAnalysis({ kind: "qda", regularization: p.regularization }),
  },
  centroid: {
    name: "Nearest centroid",
    family: "instance",
    tasks: ["classification"],
    description: "Assigns the class whose mean is closest.",
    params: {},
    build: () => new NearestCentroid(),
  },
  svm: {
    name: "Support vector machine",
    family: "kernel",
    tasks: ["classification"],
    description: "Kernel SVM trained with SMO; Platt-scaled probabilities. Up to 8000 rows.",
    params: {
      C: P.float(1, 1e-3, 1e3, "Margin / error trade-off.", { log: true, tune: true }),
      kernel: P.enum("rbf", ["rbf", "linear", "poly"], "Kernel function."),
      gamma: P.enum("scale", ["scale", "auto"], "RBF/poly width heuristic."),
      degree: P.int(3, 2, 6, "Polynomial degree."),
      classWeight: P.enum("none", ["none", "balanced"], "Class re-weighting."),
    },
    build: (p) =>
      new SVC({
        C: p.C,
        kernel: p.kernel,
        gamma: p.gamma,
        degree: p.degree,
        classWeight: p.classWeight === "balanced" ? "balanced" : null,
      }),
  },
  mlp: {
    name: "Neural network (MLP)",
    family: "neural",
    tasks: ["classification", "regression"],
    description: "Multi-layer perceptron trained by back-propagation with live learning curves.",
    params: {
      hidden: P.ints([32, 16], "Hidden layer sizes."),
      activation: P.enum(
        "relu",
        ["relu", "tanh", "gelu", "silu", "elu", "leaky_relu", "sigmoid"],
        "Activation.",
      ),
      dropout: P.float(0, 0, 0.8, "Dropout rate.", { tune: true }),
      optimizer: P.enum(
        "adam",
        ["adam", "adamw", "sgd", "rmsprop", "adagrad", "lion"],
        "Optimiser.",
      ),
      lr: P.float(0.01, 1e-5, 1, "Peak learning rate.", { log: true, tune: true }),
      schedule: P.enum(
        "cosine",
        ["constant", "cosine", "step", "linear", "onecycle", "plateau", "exponential"],
        "Learning-rate schedule.",
      ),
      epochs: P.int(80, 1, 600, "Maximum epochs."),
      batchSize: P.int(32, 4, 512, "Mini-batch size."),
      weightDecay: P.float(1e-4, 0, 1, "Weight decay.", { log: true }),
      patience: P.int(20, 0, 200, "Early-stopping patience (0 = off)."),
      norm: P.enum("none", ["none", "batch", "layer"], "Normalisation layer."),
      labelSmoothing: P.float(0, 0, 0.5, "Label smoothing (classification)."),
      classWeight: P.enum("none", ["none", "balanced"], "Class re-weighting."),
    },
    build: (p, t, seed) =>
      new NeuralNet({
        task: t,
        hidden: p.hidden,
        activation: p.activation,
        dropout: p.dropout,
        optimizer: p.optimizer,
        lr: p.lr,
        schedule: p.schedule,
        epochs: p.epochs,
        batchSize: p.batchSize,
        weightDecay: p.weightDecay,
        patience: p.patience,
        norm: p.norm,
        labelSmoothing: p.labelSmoothing,
        classWeight: p.classWeight === "balanced" ? "balanced" : null,
        seed,
      }),
  },
};

export const UNSUPERVISED = {
  kmeans: {
    name: "k-means",
    tasks: ["clustering"],
    params: {
      k: P.int(3, 2, 50, "Clusters."),
      nInit: P.int(5, 1, 20, "Restarts."),
      miniBatch: P.int(0, 0, 10000, "Mini-batch size (0 = full)."),
    },
    build: (p, seed) => new KMeans({ k: p.k, nInit: p.nInit, miniBatch: p.miniBatch, seed }),
  },
  gmm: {
    name: "Gaussian mixture",
    tasks: ["clustering"],
    params: {
      k: P.int(3, 1, 30, "Components."),
      covariance: P.enum("full", ["full", "diag", "spherical"], "Covariance structure."),
    },
    build: (p, seed) => new GaussianMixture({ k: p.k, covariance: p.covariance, seed }),
  },
  dbscan: {
    name: "DBSCAN",
    tasks: ["clustering"],
    params: {
      eps: P.float(0.5, 1e-6, 1e6, "Neighbourhood radius."),
      minSamples: P.int(5, 1, 500, "Core-point density."),
    },
    build: (p) => new DBSCAN({ eps: p.eps, minSamples: p.minSamples }),
  },
  agglomerative: {
    name: "Hierarchical (agglomerative)",
    tasks: ["clustering"],
    params: {
      k: P.int(3, 1, 50, "Clusters."),
      linkage: P.enum("ward", ["ward", "single", "complete", "average"], "Linkage."),
    },
    build: (p) => new Agglomerative({ k: p.k, linkage: p.linkage }),
  },
  iforest: {
    name: "Isolation forest",
    tasks: ["anomaly"],
    params: {
      nTrees: P.int(100, 10, 500, "Trees."),
      sampleSize: P.int(256, 16, 4096, "Sub-sample size."),
      contamination: P.float(0.05, 0.001, 0.5, "Expected anomaly share."),
    },
    build: (p, seed) =>
      new IsolationForest({
        nTrees: p.nTrees,
        sampleSize: p.sampleSize,
        contamination: p.contamination,
        seed,
      }),
  },
  autoencoder: {
    name: "Autoencoder (anomaly)",
    tasks: ["anomaly"],
    params: {
      hidden: P.ints([16], "Hidden sizes."),
      bottleneck: P.int(2, 1, 64, "Code size."),
      epochs: P.int(120, 5, 500, "Epochs."),
      contamination: P.float(0.05, 0.001, 0.5, "Expected anomaly share."),
    },
    build: (p, seed) =>
      new Autoencoder({
        hidden: p.hidden,
        bottleneck: p.bottleneck,
        epochs: p.epochs,
        contamination: p.contamination,
        seed,
      }),
  },
  pca: {
    name: "PCA",
    tasks: ["decomposition"],
    params: {
      nComponents: P.int(2, 1, 100, "Components."),
      varianceTarget: P.float(0, 0, 1, "Retain this variance share (0 = use nComponents)."),
      whiten: P.bool(false, "Scale components to unit variance."),
    },
    build: (p) =>
      new PCA({
        nComponents: p.varianceTarget ? null : p.nComponents,
        varianceTarget: p.varianceTarget || null,
        whiten: p.whiten,
      }),
  },
};

// ---------------------------------------------------------------------------------------------
// Parameter validation
// ---------------------------------------------------------------------------------------------
export function validateParams(schema, input = {}, label = "algorithm") {
  const out = {};
  for (const k of Object.keys(input || {}))
    if (!(k in schema))
      throw new DataError(`Unknown parameter "${k}" for ${label}`, {
        allowed: Object.keys(schema),
      });
  for (const [k, spec] of Object.entries(schema)) {
    let v = input?.[k];
    if (v === undefined || v === null) {
      out[k] = spec.default;
      continue;
    }
    if (spec.type === "int" || spec.type === "float") {
      v = Number(v);
      if (!Number.isFinite(v)) throw new DataError(`Parameter "${k}" must be a number`);
      if (spec.type === "int") v = Math.round(v);
      if (v < spec.min || v > spec.max)
        throw new DataError(
          `Parameter "${k}" must be between ${spec.min} and ${spec.max} (got ${v})`,
        );
    } else if (spec.type === "enum") {
      if (!spec.choices.includes(v))
        throw new DataError(`Parameter "${k}" must be one of: ${spec.choices.join(", ")}`);
    } else if (spec.type === "bool") v = !!v;
    else if (spec.type === "intlist") {
      if (
        !Array.isArray(v) ||
        v.length > spec.maxLength ||
        v.some((n) => !Number.isInteger(n) || n < spec.min || n > spec.max)
      )
        throw new DataError(
          `Parameter "${k}" must be up to ${spec.maxLength} integers between ${spec.min} and ${spec.max}`,
        );
    }
    out[k] = v;
  }
  return out;
}

// Tunable parameters with their ranges. When the row count is known, size-like parameters (minimum leaf size,
// neighbours) are capped relative to it so that the search never proposes a degenerate model for a small dataset.
export function searchSpace(algorithm, n = null) {
  const spec = ALGORITHMS[algorithm];
  if (!spec) throw new DataError(`Unknown algorithm "${algorithm}"`);
  return Object.fromEntries(
    Object.entries(spec.params)
      .filter(([, s]) => s.tune)
      .map(([k, s]) => {
        if (s.type === "enum") return [k, { type: "enum", choices: s.choices }];
        let max = s.max;
        if (n && s.capByN) max = Math.max(s.min + 1, Math.min(s.max, Math.floor(n * s.capByN)));
        return [k, { type: s.type, min: s.min, max, log: !!s.log }];
      }),
  );
}

export function sampleParams(space, rng) {
  const out = {};
  for (const [k, s] of Object.entries(space)) {
    if (s.type === "enum") out[k] = rng.choice(s.choices);
    else {
      const t = rng.random();
      const v = s.log
        ? Math.exp(Math.log(s.min) + t * (Math.log(s.max) - Math.log(s.min)))
        : s.min + t * (s.max - s.min);
      out[k] = s.type === "int" ? Math.max(s.min, Math.min(s.max, Math.round(v))) : v;
    }
  }
  return out;
}

export function describeAlgorithms() {
  const supervised = Object.entries(ALGORITHMS).map(([id, a]) => ({
    id,
    name: a.name,
    family: a.family,
    tasks: a.tasks,
    description: a.description,
    params: a.params,
    searchSpace: searchSpace(id),
  }));
  const unsupervised = Object.entries(UNSUPERVISED).map(([id, a]) => ({
    id,
    name: a.name,
    tasks: a.tasks,
    params: a.params,
  }));
  return { supervised, unsupervised };
}

// ---------------------------------------------------------------------------------------------
// Uniform supervised estimator
// ---------------------------------------------------------------------------------------------
export class Estimator {
  constructor(algorithm, task, params = {}, seed = "ailab") {
    const spec = ALGORITHMS[algorithm];
    if (!spec)
      throw new DataError(`Unknown algorithm "${algorithm}"`, {
        available: Object.keys(ALGORITHMS),
      });
    if (!spec.tasks.includes(task))
      throw new DataError(
        `${spec.name} does not support ${task}; it supports ${spec.tasks.join(" and ")}.`,
      );
    this.algorithm = algorithm;
    this.task = task;
    this.params = validateParams(spec.params, params, spec.name);
    this.seed = seed;
    this.raw = spec.build(this.params, task, `${seed}/${algorithm}`);
  }

  fit(
    X,
    y,
    {
      nClasses = null,
      sampleWeight = null,
      onProgress = null,
      onEpoch = null,
      shouldStop = null,
      validation = null,
    } = {},
  ) {
    const ctx = {
      nClasses,
      sampleWeight,
      shouldStop,
      validation,
      onProgress,
      onEpoch,
      onIter: onProgress,
    };
    const t = this.raw.type;
    if (t === "linear" || t === "logistic")
      this.raw.fit(X, y, { nClasses, sampleWeight, onIter: onProgress });
    else if (t === "mlp")
      this.raw.fit(X, y, { nClasses, sampleWeight, onEpoch, shouldStop, validation });
    else if (t === "forest") this.raw.fit(X, y, { nClasses, sampleWeight, onProgress, shouldStop });
    else if (t === "gbm")
      this.raw.fit(X, y, { nClasses, sampleWeight, onProgress, shouldStop, validation });
    else if (t === "svm") this.raw.fit(X, y, { nClasses, shouldStop, onProgress });
    else if (t === "tree") this.raw.fit(X, y, { nClasses, sampleWeight, onProgress });
    else this.raw.fit(X, y, { nClasses, sampleWeight, ...ctx });
    this.nFeatures = X[0].length;
    this.nClasses = this.task === "classification" ? nClasses || Math.max(...y) + 1 : 0;
    return this;
  }

  predictProba(X) {
    if (this.task !== "classification")
      throw new DataError("Probabilities are only available for classification");
    if (!this.raw.predictProba)
      throw new DataError(`${this.algorithm} cannot produce probabilities`);
    return this.raw.predictProba(X);
  }

  predictLabels(X) {
    return this.raw.predict(X);
  }
  predictValues(X) {
    return this.raw.predict(X);
  }
  predict(X) {
    return this.raw.predict(X);
  }

  // Bundle in the shape expected by the metrics registry.
  evaluate(X, labels = null) {
    if (this.task === "regression") return { value: Array.from(this.raw.predict(X)) };
    const proba = this.raw.predictProba ? this.raw.predictProba(X) : null;
    const label = proba ? Int32Array.from(proba, (p) => argmax(p)) : this.raw.predict(X);
    return { label, proba, labels: labels || Array.from({ length: this.nClasses }, (_, k) => k) };
  }

  importance() {
    return this.raw.featureImportance ? this.raw.featureImportance() : null;
  }

  toJSON() {
    return {
      algorithm: this.algorithm,
      task: this.task,
      params: this.params,
      nFeatures: this.nFeatures,
      nClasses: this.nClasses,
      model: this.raw.toJSON(),
    };
  }
}

const LOADERS = {
  linear: LinearModel,
  logistic: LogisticRegression,
  tree: DecisionTree,
  forest: RandomForest,
  gbm: GradientBoosting,
  knn: KNN,
  gnb: GaussianNB,
  mnb: MultinomialNB,
  bnb: BernoulliNB,
  lda: DiscriminantAnalysis,
  qda: DiscriminantAnalysis,
  centroid: NearestCentroid,
  svm: SVC,
  mlp: NeuralNet,
  dummy: Dummy,
  kmeans: KMeans,
  gmm: GaussianMixture,
  iforest: IsolationForest,
  pca: PCA,
};

export function loadEstimator(json) {
  const Cls = LOADERS[json.model?.type];
  if (!Cls) throw new DataError(`Cannot load a model of type "${json.model?.type}"`);
  const e = Object.create(Estimator.prototype);
  e.algorithm = json.algorithm;
  e.task = json.task;
  e.params = json.params;
  e.nFeatures = json.nFeatures;
  e.nClasses = json.nClasses;
  e.seed = "loaded";
  e.raw = Cls.fromJSON(json.model);
  return e;
}

export function loadRaw(json) {
  const Cls = LOADERS[json.type];
  if (!Cls) throw new DataError(`Cannot load a model of type "${json.type}"`);
  return Cls.fromJSON(json);
}

export { Dummy };
