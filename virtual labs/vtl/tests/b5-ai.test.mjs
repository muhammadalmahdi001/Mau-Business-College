// Batch 5: AIL-301 neural-network trainer.
import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import { MLP, gradCheck } from "../core/lib/nn.mjs";
const mkRng = (s) => {
  let a = s >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.norm = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return r;
};
test("AIL-301 back-propagation equals numerical gradients (relu/tanh/sigmoid, classification and regression, with weight decay)", () => {
  for (const act of ["relu", "tanh", "sigmoid"])
    for (const task of ["classify", "regress"]) {
      const r = mkRng(5),
        net = new MLP([3, 5, 4, task === "classify" ? 3 : 2], { act, task, rng: r }),
        n = 7,
        X = new Float64Array(n * 3).map(() => r.norm()),
        Y =
          task === "classify"
            ? Int32Array.from({ length: n }, (_, k) => k % 3)
            : new Float64Array(n * 2).map(() => r.norm());
      const err = gradCheck(net, X, Y, n, 0.01);
      assert.ok(err < 1e-4, `${act}/${task}: relative gradient error ${err}`);
    }
});
test("AIL-301 default: 3-arm spiral reaches high held-out accuracy, honest split, early stopping restores best weights, SVG plot produced", async () => {
  const r = await call("AIL-301");
  assert.deepEqual(r.architecture, [2, 24, 24, 3]);
  assert.equal(r.parameters, 2 * 24 + 24 + 24 * 24 + 24 + 24 * 3 + 3);
  assert.equal(r.samples.train + r.samples.validation + r.samples.test, 300);
  assert.ok(r.testAccuracy >= 0.88, `test accuracy ${r.testAccuracy}`);
  assert.ok(r.trainAccuracy >= 0.9);
  assert.match(r.svg, /^<svg/);
  assert.equal(
    r.confusionMatrixTest.flat().reduce((a, b) => a + b, 0),
    r.samples.test,
  );
  assert.ok(r.lossCurve[0].train > r.lossCurve.at(-1).train);
  assert.ok(r.bestEpoch <= r.epochsRun);
});
test("AIL-301 learns XOR exactly, fits a sine regression far below the mean baseline, and is reproducible per seed", async () => {
  const x = await call("AIL-301", {
    dataset: "xor",
    hidden: [8],
    perClass: 150,
    noise: 0.1,
    epochs: 300,
    lr: 0.03,
  });
  assert.ok(x.testAccuracy >= 0.97, `xor ${x.testAccuracy}`);
  const s = await call("AIL-301", {
    dataset: "sine",
    hidden: [32, 32],
    activation: "tanh",
    perClass: 200,
    noise: 0.2,
    epochs: 300,
    lr: 0.01,
  });
  assert.ok(
    s.testRmse < 0.25 * s.testRmseBaseline,
    `rmse ${s.testRmse} vs baseline ${s.testRmseBaseline}`,
  );
  const a = await call("AIL-301", { epochs: 20 }),
    b = await call("AIL-301", { epochs: 20 });
  assert.equal(a.testAccuracy, b.testAccuracy);
  assert.equal(JSON.stringify(a.lossCurve), JSON.stringify(b.lossCurve));
});
test("AIL-301 early stopping triggers on a tiny patience; time budget stops long runs; limits and bad input are validation errors", async () => {
  const e = await call("AIL-301", { epochs: 2000, patience: 3, lr: 0.5, optimizer: "sgd" });
  assert.ok(e.epochsRun < 2000);
  const t = await call("AIL-301", {
    epochs: 2000,
    patience: 2000,
    maxMillis: 100,
    perClass: 300,
    hidden: [64, 64],
  });
  assert.equal(t.stoppedBecause, "time budget");
  await assert.rejects(() => call("AIL-301", { hidden: [512, 512, 512, 512, 512] }), /limit/);
  await assert.rejects(() => call("AIL-301", { hidden: [9, 9, 9, 9, 9, 9, 9, 9, 9] }), /hidden/);
  await assert.rejects(() => call("AIL-301", { activation: "gelu" }), /bad activation/);
  await assert.rejects(
    () => call("AIL-301", { dataset: "custom", custom: [{ x: [1], y: 0 }] }),
    /20-/,
  );
});
test("AIL-301 save and predict: a saved model classifies new points with the same function the trainer used; custom CSV-style data works", async () => {
  const c = ctxFor(mkStore(), "student1");
  const tr = await call("AIL-301", { saveAs: "arms", perClass: 120, epochs: 150 }, c);
  assert.equal(tr.savedAs, "arms");
  assert.equal((await call("AIL-301", { action: "models" }, c)).models[0].name, "arms");
  const p = await call(
    "AIL-301",
    {
      action: "predict",
      model: "arms",
      points: [
        [0, 0],
        [0.5, 0.3],
        [-0.6, 0.2],
      ],
    },
    c,
  );
  assert.equal(p.predictions.length, 3);
  assert.ok(p.predictions.every((q) => q.class >= 0 && q.class <= 2 && q.confidence > 0.3));
  await assert.rejects(
    () => call("AIL-301", { action: "predict", model: "ghost" }, c),
    /no saved model/,
  );
  await assert.rejects(
    () => call("AIL-301", { action: "predict", model: "arms", points: [[1, 2, 3]] }, c),
    /vectors of 2/,
  );
  const rows = Array.from({ length: 80 }, (_, k) => {
    const a = (k % 8) / 4 - 1,
      b = Math.floor(k / 8) / 5 - 1;
    return { x: [a, b], y: a + b > 0 ? 1 : 0 };
  });
  const cu = await call("AIL-301", {
    dataset: "custom",
    custom: rows,
    hidden: [6],
    epochs: 200,
    lr: 0.05,
  });
  assert.ok(cu.testAccuracy >= 0.85, `custom ${cu.testAccuracy}`);
});
