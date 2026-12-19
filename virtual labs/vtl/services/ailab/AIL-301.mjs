import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { MLP, train, accuracy, confusion } from "../../core/lib/nn.mjs";
const MAX = { params: 1e6, samples: 50000, features: 256, epochs: 2000, layers: 8, width: 512 };
export const dataset = (kind, { classes, perClass, noise, seed }) => {
  const r = rng(`ds:${seed}`),
    pts = [];
  if (kind === "spiral")
    for (let c = 0; c < classes; c++)
      for (let k = 0; k < perClass; k++) {
        const t = k / perClass,
          th = c * 4 + t * 4 + r.norm() * noise;
        pts.push({ x: [t * Math.sin(th), t * Math.cos(th)], y: c });
      }
  else if (kind === "xor")
    for (let k = 0; k < perClass * 2; k++) {
      const a = r() < 0.5 ? 0 : 1,
        b = r() < 0.5 ? 0 : 1;
      pts.push({ x: [a + r.norm() * noise * 0.5, b + r.norm() * noise * 0.5], y: a ^ b });
    }
  else if (kind === "moons")
    for (let k = 0; k < perClass; k++) {
      const t = Math.PI * (k / perClass);
      pts.push(
        { x: [Math.cos(t) + r.norm() * noise * 0.5, Math.sin(t) + r.norm() * noise * 0.5], y: 0 },
        {
          x: [1 - Math.cos(t) + r.norm() * noise * 0.5, 0.4 - Math.sin(t) + r.norm() * noise * 0.5],
          y: 1,
        },
      );
    }
  else if (kind === "sine")
    for (let k = 0; k < perClass * 2; k++) {
      const x = r() * 6 - 3;
      pts.push({ x: [x], y: [Math.sin(x) + r.norm() * noise * 0.1] });
    }
  else throw new Error("unknown dataset " + kind);
  return pts;
};
const pack = (pts, task, mu, sd, k) => {
  const n = pts.length,
    d = pts[0].x.length,
    X = new Float64Array(n * d),
    Y = task === "classify" ? new Int32Array(n) : new Float64Array(n * k);
  pts.forEach((p, r) => {
    for (let c = 0; c < d; c++) X[r * d + c] = (p.x[c] - mu[c]) / sd[c];
    if (task === "classify") Y[r] = p.y;
    else for (let c = 0; c < k; c++) Y[r * k + c] = p.y[c];
  });
  return { X, Y, n, d };
};
const svgBoundary = (net, tr, mu, sd, pts, k) => {
  const G = 36,
    xs = pts.map((p) => p.x[0]),
    ys = pts.map((p) => p.x[1]),
    x0 = Math.min(...xs) - 0.1,
    x1 = Math.max(...xs) + 0.1,
    y0 = Math.min(...ys) - 0.1,
    y1 = Math.max(...ys) + 0.1,
    cols = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#b07aa1", "#76b7b2"],
    g = new Float64Array(G * G * 2);
  for (let a = 0; a < G; a++)
    for (let b = 0; b < G; b++) {
      g[(a * G + b) * 2] = (x0 + ((x1 - x0) * (b + 0.5)) / G - mu[0]) / sd[0];
      g[(a * G + b) * 2 + 1] = (y0 + ((y1 - y0) * (a + 0.5)) / G - mu[1]) / sd[1];
    }
  const cls = net.predict(g, G * G).classes,
    S = 360,
    c = S / G;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" role="img" aria-label="decision regions">`;
  for (let a = 0; a < G; a++)
    for (let b = 0; b < G; b++)
      s += `<rect x="${round(b * c, 1)}" y="${round((G - 1 - a) * c, 1)}" width="${round(c + 0.5, 1)}" height="${round(c + 0.5, 1)}" fill="${cols[cls[a * G + b] % 6]}" fill-opacity="0.35"/>`;
  for (const p of pts.slice(0, 400))
    s += `<circle cx="${round(((p.x[0] - x0) / (x1 - x0)) * S, 1)}" cy="${round(S - ((p.x[1] - y0) / (y1 - y0)) * S, 1)}" r="2.2" fill="${cols[p.y % 6]}" stroke="#222" stroke-width="0.4"/>`;
  return s + "</svg>";
};
export default svc({
  id: "AIL-301",
  lab: "AILAB",
  title: "Neural-network trainer: deep MLPs with Adam, early stopping and held-out testing",
  summary:
    "Trains real multi-layer networks (up to 8 hidden layers, 512 wide, ~1M parameters, 50,000 samples) on the CPU in pure JavaScript: ReLU/tanh/sigmoid, softmax cross-entropy for classification or MSE for regression, mini-batch SGD with momentum or Adam, L2 weight decay, constant/step/cosine learning-rate schedules, validation-based early stopping that restores the best weights, a wall-clock budget, a separate untouched test set, confusion matrix and a decision-boundary plot. Models can be saved per learner and used to predict later. The back-propagation is verified against numerical gradients.",
  stateful: true,
  fields: [
    f("action", "text", "train", "train | predict | models", ["train", "predict", "models"]),
    f("dataset", "text", "spiral", "spiral | xor | moons | sine | custom", [
      "spiral",
      "xor",
      "moons",
      "sine",
      "custom",
    ]),
    f("classes", "number", 3),
    f("perClass", "number", 100),
    f("noise", "number", 0.15),
    f("custom", "json", [], 'custom: [{"x":[..],"y":label or [values]}]'),
    f("hidden", "json", [24, 24]),
    f("activation", "text", "tanh", "relu | tanh | sigmoid", ["tanh", "relu", "sigmoid"]),
    f("optimizer", "text", "adam", "adam | sgd", ["adam", "sgd"]),
    f("lr", "number", 0.02),
    f("schedule", "text", "cosine", "constant | step | cosine", ["constant", "step", "cosine"]),
    f("epochs", "number", 200),
    f("batch", "number", 32),
    f("weightDecay", "number", 0.0001),
    f("patience", "number", 30),
    f("maxMillis", "number", 8000),
    f("seed", "number", 3),
    f("saveAs", "text", "", "save the trained model under this name"),
    f("model", "text", "", "predict: saved model name"),
    f("points", "json", [[0.1, 0.2]], "predict: list of feature vectors"),
  ],
  run(i, ctx) {
    const lib = ctx.ws.get("nn-models") || {};
    if (i.action === "models")
      return {
        models: Object.entries(lib).map(([k, m]) => ({
          name: k,
          sizes: m.net.sizes,
          task: m.net.task,
          testAccuracy: m.testAccuracy ?? null,
          testRmse: m.testRmse ?? null,
          savedAt: m.savedAt,
        })),
      };
    if (i.action === "predict") {
      const m = lib[i.model];
      need(m, `no saved model "${i.model}": train and use saveAs first`);
      const net = MLP.import(m.net),
        d = m.mu.length;
      need(
        Array.isArray(i.points) &&
          i.points.length >= 1 &&
          i.points.length <= 5000 &&
          i.points.every((p) => Array.isArray(p) && p.length === d && p.every(Number.isFinite)),
        `points must be 1-5000 vectors of ${d} numbers`,
      );
      const X = new Float64Array(i.points.length * d);
      i.points.forEach((p, r) =>
        p.forEach((v, c) => {
          X[r * d + c] = (v - m.mu[c]) / m.sd[c];
        }),
      );
      const pr = net.predict(X, i.points.length);
      return net.task === "classify"
        ? {
            model: i.model,
            predictions: Array.from(pr.classes).map((c, r) => ({
              point: i.points[r],
              class: c,
              confidence: round(pr.probs[r * net.sizes.at(-1) + c], 4),
            })),
          }
        : {
            model: i.model,
            predictions: Array.from(pr.values).map((v, r) => ({
              point: i.points[r],
              value: round(v * m.ySd + m.yMu, 5),
            })),
          };
    }
    need(
      ["relu", "tanh", "sigmoid"].includes(i.activation) &&
        ["adam", "sgd"].includes(i.optimizer) &&
        ["constant", "step", "cosine"].includes(i.schedule),
      "bad activation / optimizer / schedule",
    );
    need(
      Array.isArray(i.hidden) &&
        i.hidden.length <= MAX.layers &&
        i.hidden.every((h) => Number.isInteger(h) && h >= 1 && h <= MAX.width),
      `hidden: up to ${MAX.layers} integers 1-${MAX.width}`,
    );
    need(
      i.epochs >= 1 &&
        i.epochs <= MAX.epochs &&
        i.lr > 0 &&
        i.lr <= 1 &&
        i.batch >= 1 &&
        i.patience >= 1 &&
        i.weightDecay >= 0 &&
        i.maxMillis >= 100 &&
        i.maxMillis <= 30000,
      "epochs 1-2000, 0<lr<=1, batch>=1, patience>=1, weightDecay>=0, maxMillis 100-30000",
    );
    need(
      i.perClass >= 5 &&
        i.perClass * Math.max(i.classes, 2) <= MAX.samples &&
        i.classes >= 2 &&
        i.classes <= 6,
      "samples: perClass>=5, classes 2-6, at most 50,000 samples",
    );
    let pts =
      i.dataset === "custom"
        ? i.custom
        : dataset(i.dataset, {
            classes: i.dataset === "spiral" ? i.classes : 2,
            perClass: i.perClass,
            noise: i.noise,
            seed: i.seed,
          });
    need(
      Array.isArray(pts) && pts.length >= 20 && pts.length <= MAX.samples,
      `need 20-${MAX.samples} samples`,
    );
    const d = pts[0].x?.length;
    need(
      d >= 1 &&
        d <= MAX.features &&
        pts.every((p) => Array.isArray(p.x) && p.x.length === d && p.x.every(Number.isFinite)),
      `every sample needs the same ${d || "?"} numeric features (max ${MAX.features})`,
    );
    const task = i.dataset === "sine" || Array.isArray(pts[0].y) ? "regress" : "classify",
      r = rng(`nn:${i.seed}`);
    let K;
    if (task === "classify") {
      need(
        pts.every((p) => Number.isInteger(p.y) && p.y >= 0 && p.y < 50),
        "class labels must be integers 0..49",
      );
      K = Math.max(...pts.map((p) => p.y)) + 1;
      need(K >= 2, "need at least 2 classes");
    } else {
      K = pts[0].y.length;
      need(
        pts.every((p) => Array.isArray(p.y) && p.y.length === K && p.y.every(Number.isFinite)),
        "regression targets must be equal-length numeric vectors",
      );
    }
    const sizes = [d, ...i.hidden, K],
      net = new MLP(sizes, { act: i.activation, task, rng: r });
    need(
      net.paramCount <= MAX.params,
      `model has ${net.paramCount} parameters; the limit is ${MAX.params}`,
    );
    const order = pts.map((_, k) => k);
    for (let k = order.length - 1; k > 0; k--) {
      const j = Math.floor(r() * (k + 1));
      [order[k], order[j]] = [order[j], order[k]];
    }
    const sh = order.map((k) => pts[k]),
      nTest = Math.max(1, Math.floor(sh.length * 0.2)),
      nVal = Math.max(1, Math.floor(sh.length * 0.2)),
      testP = sh.slice(0, nTest),
      valP = sh.slice(nTest, nTest + nVal),
      trP = sh.slice(nTest + nVal);
    const mu = Array.from(
        { length: d },
        (_, c) => trP.reduce((s, p) => s + p.x[c], 0) / trP.length,
      ),
      sd = Array.from(
        { length: d },
        (_, c) => Math.sqrt(trP.reduce((s, p) => s + (p.x[c] - mu[c]) ** 2, 0) / trP.length) || 1,
      );
    let yMu = 0,
      ySd = 1,
      tY = (p) => p;
    if (task === "regress") {
      const ys = trP.flatMap((p) => p.y);
      yMu = ys.reduce((s, v) => s + v, 0) / ys.length;
      ySd = Math.sqrt(ys.reduce((s, v) => s + (v - yMu) ** 2, 0) / ys.length) || 1;
      tY = (p) => ({ x: p.x, y: p.y.map((v) => (v - yMu) / ySd) });
    }
    const TR = pack(trP.map(tY), task, mu, sd, K),
      VA = pack(valP.map(tY), task, mu, sd, K),
      TE = pack(testP.map(tY), task, mu, sd, K);
    const res = train(net, TR, VA, {
        epochs: i.epochs,
        batch: i.batch,
        lr: i.lr,
        optimizer: i.optimizer,
        schedule: i.schedule,
        weightDecay: i.weightDecay,
        patience: i.patience,
        maxMillis: i.maxMillis,
        rng: r,
      }),
      out = {
        task,
        architecture: sizes,
        parameters: net.paramCount,
        samples: { train: TR.n, validation: VA.n, test: TE.n },
        optimizer: i.optimizer,
        activation: i.activation,
        epochsRun: res.epochsRun,
        bestEpoch: res.bestEpoch,
        stoppedBecause: res.stop,
        trainingMillis: res.millis,
        lossCurve: res.history
          .filter((_, k) => k % Math.max(1, Math.floor(res.history.length / 20)) === 0)
          .map((h) => ({
            epoch: h.epoch,
            train: round(h.trainLoss, 4),
            validation: h.valLoss == null ? null : round(h.valLoss, 4),
          })),
      };
    need(res.stop !== "diverged", "training diverged (loss became NaN): lower the learning rate");
    let saved = null;
    if (task === "classify") {
      out.trainAccuracy = round(accuracy(net, TR), 4);
      out.validationAccuracy = round(accuracy(net, VA), 4);
      out.testAccuracy = round(accuracy(net, TE), 4);
      out.confusionMatrixTest = confusion(net, TE, K);
      if (d === 2) out.svg = svgBoundary(net, TR, mu, sd, pts, K);
    } else {
      const A = net.forward(TE.X, TE.n);
      out.testRmse = round(Math.sqrt(net.loss(A, TE.Y, TE.n)) * ySd, 5);
      out.testRmseBaseline = round(ySd, 5);
    }
    out.honestLimits =
      "CPU-only pure JavaScript: models up to ~1M parameters / 50,000 samples within the time budget. No convolution layers, GPUs or large-image training. Test data is never used for stopping or tuning.";
    if (i.saveAs) {
      need(
        (/^[\w.-]{1,40}$/.test(i.saveAs) && Object.keys(lib).length < 20) || lib[i.saveAs],
        "saveAs: 1-40 safe characters; at most 20 saved models",
      );
      lib[i.saveAs] = {
        net: net.export(),
        mu,
        sd,
        yMu,
        ySd,
        testAccuracy: out.testAccuracy,
        testRmse: out.testRmse,
        savedAt: ctx.now().toISOString(),
      };
      ctx.ws.put("nn-models", lib);
      saved = i.saveAs;
    }
    out.savedAs = saved;
    return out;
  },
});
