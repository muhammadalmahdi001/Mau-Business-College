// Notebook cells: learner-written JavaScript evaluated in a fresh vm context inside a worker thread, with the lab's
// numerical libraries exposed as `ai`. The context has no require / import / process / fs / network, string-eval is
// disabled, there is a hard CPU timeout and an output cap. This is a convenience boundary, NOT a security boundary:
// a determined attacker can escape a Node vm context. It is therefore disabled in production unless an operator opts in,
// and the worker runs without environment secrets. For untrusted code use the terminal service's OS-level sandbox.
import vm from "node:vm";
import { Rng } from "./rng.mjs";
import * as linalg from "./linalg.mjs";
import * as T from "./tensor.mjs";
import * as layers from "./layers.mjs";
import * as optim from "./optim.mjs";
import * as metrics from "./metrics.mjs";
import * as special from "./special.mjs";
import * as timeseries from "./timeseries.mjs";
import * as nlp from "./nlp.mjs";
import { Estimator, ALGORITHMS } from "./models.mjs";
import { DecisionTree, RandomForest, GradientBoosting } from "./trees.mjs";
import { KMeans } from "./cluster.mjs";
import { PCA } from "./decomp.mjs";
import { DataError } from "./dataset.mjs";
import { fitPlan } from "./preprocess.mjs";

export async function runNotebook(spec, ctx) {
  const code = String(spec.code || "");
  if (!code.trim()) throw new DataError("The cell is empty");
  if (code.length > 50000) throw new DataError("A cell may contain at most 50,000 characters");
  if (!ctx.cfg.notebook) throw new DataError("Notebook cells are disabled on this server.");
  const limit = ctx.cfg.notebookOutputKb * 1024;
  const lines = [];
  let bytes = 0;
  let truncated = false;
  const emit = (...args) => {
    const text = args.map((a) => (typeof a === "string" ? a : safeInspect(a))).join(" ");
    if (bytes + text.length > limit) {
      if (!truncated) {
        lines.push("… output truncated …");
        truncated = true;
      }
      return;
    }
    bytes += text.length + 1;
    lines.push(text);
    ctx.event("notebook.output", { text });
  };
  const frameApi = (id) => {
    const f = ctx.frame(id);
    return {
      columns: f.names,
      rows: f.nrows,
      records: (n = 100) => f.records(n),
      column: (name) => Array.from(f.col(name).values),
      matrix: (names, opts = {}) => {
        const fit = fitPlan(f.select(names), {
          numeric: { scale: opts.scale || "none" },
          categorical: { encode: "onehot" },
          missingIndicators: false,
        });
        return { X: fit.X.map((r) => Array.from(r)), names: fit.featureNames };
      },
    };
  };
  const ai = Object.freeze({
    tensor: T,
    nn: layers,
    optim,
    linalg,
    metrics,
    special,
    timeseries,
    nlp,
    Rng,
    models: {
      Estimator,
      algorithms: Object.keys(ALGORITHMS),
      DecisionTree,
      RandomForest,
      GradientBoosting,
      KMeans,
      PCA,
    },
    data: { frame: frameApi },
    print: emit,
    progress: (f, m) => ctx.progress(Math.max(0, Math.min(1, Number(f) || 0)), String(m || "")),
    metric: (k, v, s) => ctx.metric(String(k), Number(v), s),
    cancelled: () => ctx.cancelled(),
  });
  const sandbox = {
    ai,
    console: { log: emit, info: emit, warn: emit, error: emit },
    result: undefined,
  };
  const context = vm.createContext(sandbox, {
    name: "ailab-cell",
    codeGeneration: { strings: false, wasm: false },
  });
  const wrapped = `(async () => {\n${code}\n})()`;
  const started = Date.now();
  let value;
  let error = null;
  try {
    const script = new vm.Script(wrapped, { filename: "cell.js" });
    const pending = script.runInContext(context, {
      timeout: ctx.cfg.notebookTimeoutMs,
      displayErrors: false,
    });
    value = await Promise.race([
      pending,
      new Promise((_, rej) =>
        setTimeout(
          () => rej(new Error(`The cell exceeded ${ctx.cfg.notebookTimeoutMs} ms`)),
          ctx.cfg.notebookTimeoutMs,
        ),
      ),
    ]);
  } catch (e) {
    error = {
      name: e?.name || "Error",
      message: String(e?.message || e),
      line: (String(e?.stack || "").match(/cell\.js:(\d+)/) || [])[1]
        ? Number(String(e.stack).match(/cell\.js:(\d+)/)[1]) - 1
        : null,
    };
  }
  return {
    ok: !error,
    output: lines.join("\n"),
    truncated,
    value: safeValue(value ?? sandbox.result),
    error,
    elapsedMs: Date.now() - started,
  };
}

function safeInspect(v) {
  try {
    if (v === undefined) return "undefined";
    if (ArrayBuffer.isView(v))
      return `[${Array.from(v.slice(0, 20))
        .map((x) => (Number.isInteger(x) ? x : x.toFixed(4)))
        .join(", ")}${v.length > 20 ? ", …" : ""}] (${v.constructor.name}[${v.length}])`;
    if (v && v.data && v.shape && v.size !== undefined)
      return `Tensor(shape=[${v.shape}], data=[${Array.from(v.data.slice(0, 12))
        .map((x) => x.toFixed(4))
        .join(", ")}${v.size > 12 ? ", …" : ""}])`;
    const s = JSON.stringify(
      v,
      (k, x) =>
        typeof x === "number" && !Number.isFinite(x)
          ? String(x)
          : ArrayBuffer.isView(x)
            ? Array.from(x)
            : x,
      2,
    );
    return s && s.length > 4000 ? `${s.slice(0, 4000)}…` : String(s);
  } catch {
    return String(v);
  }
}

function safeValue(v) {
  if (v === undefined) return null;
  try {
    return JSON.parse(
      JSON.stringify(v, (k, x) =>
        typeof x === "number" && !Number.isFinite(x)
          ? String(x)
          : ArrayBuffer.isView(x)
            ? Array.from(x).slice(0, 2000)
            : x,
      ) ?? "null",
    );
  } catch {
    return String(v).slice(0, 2000);
  }
}

export const NOTEBOOK_TASKS = {
  notebook: {
    run: runNotebook,
    description:
      "Run a JavaScript cell with the lab libraries (tensors, layers, optimisers, models, datasets).",
  },
};
export { vm };
