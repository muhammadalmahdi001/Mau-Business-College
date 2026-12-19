import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
import { sigmoid } from "../../core/lib/ml.mjs";
const DATA = {
  xor: [
    [[0, 0], 0],
    [[0, 1], 1],
    [[1, 0], 1],
    [[1, 1], 0],
  ],
  and: [
    [[0, 0], 0],
    [[0, 1], 0],
    [[1, 0], 0],
    [[1, 1], 1],
  ],
  or: [
    [[0, 0], 0],
    [[0, 1], 1],
    [[1, 0], 1],
    [[1, 1], 1],
  ],
};
const train = (data, H, lr, epochs, seed) => {
  const r = rng(seed),
    W1 = Array.from({ length: H }, () => [r.norm(), r.norm()]),
    b1 = Array(H).fill(0),
    W2 = Array.from({ length: H }, () => r.norm());
  let b2 = 0;
  const loss = [];
  for (let e = 0; e < epochs; e++) {
    let L = 0;
    for (const [x, t] of data) {
      const h = W1.map((w, j) => sigmoid(w[0] * x[0] + w[1] * x[1] + b1[j])),
        o = sigmoid(h.reduce((s, v, j) => s + v * W2[j], 0) + b2),
        d2 = (o - t) * o * (1 - o);
      L += (o - t) ** 2;
      for (let j = 0; j < H; j++) {
        const d1 = d2 * W2[j] * h[j] * (1 - h[j]);
        W2[j] -= lr * d2 * h[j];
        W1[j][0] -= lr * d1 * x[0];
        W1[j][1] -= lr * d1 * x[1];
        b1[j] -= lr * d1;
      }
      b2 -= lr * d2;
    }
    loss.push(L / data.length);
  }
  const pred = (x) =>
    sigmoid(
      W1.map((w, j) => sigmoid(w[0] * x[0] + w[1] * x[1] + b1[j])).reduce(
        (s, v, j) => s + v * W2[j],
        0,
      ) + b2,
    );
  return { loss, pred };
};
export default svc({
  id: "AIL-108",
  lab: "AILAB",
  title: "Neural network from scratch: backpropagation on XOR, with multi-seed reliability",
  summary:
    "Trains a one-hidden-layer sigmoid network by backpropagation on a logic gate, shows the loss curve and predictions, then repeats with many random seeds to measure how often training succeeds (local minima), and shows a single neuron cannot learn XOR.",
  fields: [
    f("gate", "text", "xor", "", Object.keys(DATA)),
    f("hiddenUnits", "number", 3),
    f("learningRate", "number", 1.0),
    f("epochs", "number", 4000),
    f("seed", "text", "nn-1"),
    f("seedsToTry", "number", 12),
  ],
  run(i) {
    const D = DATA[i.gate];
    need(D, "unknown gate");
    need(
      i.hiddenUnits >= 1 &&
        i.hiddenUnits <= 16 &&
        i.epochs >= 10 &&
        i.epochs <= 20000 &&
        i.seedsToTry >= 1 &&
        i.seedsToTry <= 40,
      "hiddenUnits 1-16, epochs 10-20000, seedsToTry 1-40",
    );
    const ok = (m) => D.every(([x, t]) => (m.pred(x) >= 0.5 ? 1 : 0) === t),
      main = train(D, i.hiddenUnits, i.learningRate, i.epochs, i.seed),
      runs = Array.from({ length: i.seedsToTry }, (_, k) => {
        const m = train(D, i.hiddenUnits, i.learningRate, i.epochs, `${i.seed}#${k}`);
        return { seed: k, solved: ok(m), finalLoss: round(m.loss.at(-1), 5) };
      }),
      single = train(D, 1, i.learningRate, i.epochs, i.seed + "single"); // 1 hidden unit ~ near-linear separator
    return {
      predictions: D.map(([x, t]) => ({
        input: x,
        target: t,
        output: round(main.pred(x), 3),
        class: main.pred(x) >= 0.5 ? 1 : 0,
      })),
      solved: ok(main),
      finalLoss: round(main.loss.at(-1), 6),
      reliability: {
        seedsTried: runs.length,
        solved: runs.filter((r) => r.solved).length,
        successRatePct: round((runs.filter((r) => r.solved).length / runs.length) * 100, 0),
        failures: runs.filter((r) => !r.solved),
      },
      singleHiddenUnit: {
        solved: ok(single),
        finalLoss: round(single.loss.at(-1), 4),
        note:
          i.gate === "xor"
            ? "XOR is not linearly separable: one hidden unit cannot represent it."
            : "AND/OR are linearly separable.",
      },
      lesson:
        "Training outcome depends on random initialisation: always report results over several seeds, never one lucky run.",
      svg: lineChart({
        title: "MSE loss",
        xs: main.loss
          .filter((_, k) => k % Math.ceil(main.loss.length / 40) === 0)
          .map((_, k) => k * Math.ceil(main.loss.length / 40)),
        series: [
          {
            name: "loss",
            values: main.loss.filter((_, k) => k % Math.ceil(main.loss.length / 40) === 0),
          },
        ],
      }),
    };
  },
});
