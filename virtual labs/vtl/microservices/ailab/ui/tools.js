// Tools: stand-alone calculators that run on numbers you paste, and the notebook for code cells.
import {
  h,
  post,
  mount,
  field,
  badge,
  callout,
  card,
  pageHead,
  table,
  fmt,
  tabs,
  kv,
  stat,
  describeError,
  toast,
  empty,
} from "./kit.js";
import { metricFmt, submitJob, datasetPicker, capabilities } from "./forms.js";
import {
  heatmap,
  curveChart,
  calibrationChart,
  barChart,
  box,
  lineChart,
  histogram,
} from "./charts.js";
import { fairnessReport } from "./results-analysis.js";

const parseList = (text) =>
  text
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const toNumbers = (text) => parseList(text).map(Number);

export async function toolsPage({ query }) {
  const page = h("div", { class: "page stack" });
  const body = h("div");
  let tab = query.tab || "metrics";
  const draw = () => mount(body, { metrics, compare, series, fairness, notebook }[tab]());
  const bar = tabs(
    [
      ["metrics", "Score predictions"],
      ["compare", "Compare two samples"],
      ["series", "Time-series diagnostics"],
      ["fairness", "Group fairness"],
      ["notebook", "Notebook"],
    ],
    tab,
    (k) => {
      tab = k;
      draw();
    },
  );
  page.append(
    pageHead(
      "Tools",
      "Calculators that work on numbers you paste, using the same code the training jobs use, and a notebook for your own code.",
    ),
    bar,
    body,
  );
  draw();
  return page;
}

function run(btn, out, fn) {
  btn.addEventListener("click", async () => {
    mount(out, h("p", { class: "muted" }, "Working…"));
    try {
      mount(out, await fn());
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  });
  return btn;
}

// ---------------------------------------------------------------- metrics
function metrics() {
  const task = field("Task", {
    type: "select",
    options: [
      ["classification", "Classification"],
      ["regression", "Regression"],
    ],
  });
  const yTrue = field("True values", {
    type: "textarea",
    rows: 3,
    value: "a, b, a, b, a, a, b, b, a, b",
    hint: "Separated by commas, spaces or new lines",
  });
  const yPred = field("Predicted values", {
    type: "textarea",
    rows: 3,
    value: "a, b, b, b, a, a, a, b, a, b",
  });
  const proba = field("Probability of the second class (optional)", {
    type: "textarea",
    rows: 2,
    value: "0.2, 0.7, 0.6, 0.9, 0.1, 0.3, 0.45, 0.8, 0.25, 0.75",
    hint: "One number per row. Enables the ROC curve and calibration.",
  });
  const out = h("div");
  const sync = () => {
    proba.node.hidden = task.get() !== "classification";
  };
  task.input.addEventListener("change", () => {
    sync();
    if (task.get() === "regression") {
      yTrue.set("3.1, 4.8, 6.2, 7.9, 10.4");
      yPred.set("3.0, 5.2, 6.0, 8.4, 9.8");
    } else {
      yTrue.set("a, b, a, b, a, a, b, b, a, b");
      yPred.set("a, b, b, b, a, a, a, b, a, b");
    }
  });
  sync();
  const go = run(h("button", { class: "btn primary", type: "button" }, "Score"), out, async () => {
    const reg = task.get() === "regression";
    const body = {
      task: task.get(),
      yTrue: reg ? toNumbers(yTrue.get()) : parseList(yTrue.get()),
      yPred: reg ? toNumbers(yPred.get()) : parseList(yPred.get()),
    };
    if (!reg && proba.get().trim()) body.proba = toNumbers(proba.get());
    const r = await post("/tools/metrics", body);
    if (reg || !r.report)
      return card(
        "Metrics",
        h(
          "div",
          { class: "kvgrid" },
          Object.entries(r.report || r)
            .filter(([, v]) => typeof v === "number")
            .map(([k, v]) =>
              h("div", { class: "metric" }, h("b", null, metricFmt(v)), h("span", null, k)),
            ),
        ),
      );
    return h(
      "div",
      { class: "stack" },
      card(
        "Summary",
        h(
          "div",
          { class: "kvgrid" },
          ["macro", "weighted", "micro"].map((k) =>
            h(
              "div",
              { class: "metric" },
              h("b", null, metricFmt(r.report[k].f1)),
              h("span", null, `${k} F1`),
              h(
                "small",
                null,
                `precision ${metricFmt(r.report[k].precision)}, recall ${metricFmt(r.report[k].recall)}`,
              ),
            ),
          ),
        ),
      ),
      card(
        "Per class",
        table(
          [
            { label: "Class", key: "label" },
            { label: "Precision", render: (c) => metricFmt(c.precision) },
            { label: "Recall", render: (c) => metricFmt(c.recall) },
            { label: "F1", render: (c) => metricFmt(c.f1) },
            { label: "Support", key: "support" },
            { label: "TP / FP / FN", render: (c) => `${c.tp} / ${c.fp} / ${c.fn}` },
          ],
          r.report.perClass,
          { dense: true },
        ),
        { flat: true },
      ),
      h(
        "div",
        { class: "cols c2" },
        card(
          "Confusion matrix",
          heatmap({
            rows: r.report.confusion.labels,
            cols: r.report.confusion.labels,
            values: r.report.confusion.matrix,
            rowTitle: "actual",
            colTitle: "predicted",
            cell: 56,
          }),
        ),
        r.roc
          ? box(
              null,
              curveChart({
                curves: [{ name: "ROC", points: r.roc.fpr.map((x, i) => [x, r.roc.tpr[i]]) }],
                title: "ROC curve",
                xLabel: "false positive rate",
                yLabel: "true positive rate",
              }),
            )
          : null,
      ),
      r.calibration ? box("Calibration", calibrationChart({ bins: r.calibration.bins })) : null,
    );
  });
  return h(
    "div",
    { class: "stack" },
    h("div", { class: "form-grid two" }, task.node),
    h("div", { class: "cols c2" }, yTrue.node, yPred.node),
    proba.node,
    h("div", { class: "btn-row" }, go),
    out,
  );
}

// ---------------------------------------------------------------- compare two samples
function compare() {
  const a = field("Reference sample", {
    type: "textarea",
    rows: 5,
    value: Array.from({ length: 30 }, (_, i) => (10 + Math.sin(i) * 2).toFixed(2)).join(", "),
    hint: "At least 10 numbers",
  });
  const b = field("Current sample", {
    type: "textarea",
    rows: 5,
    value: Array.from({ length: 30 }, (_, i) => (11.2 + Math.sin(i) * 2).toFixed(2)).join(", "),
  });
  const out = h("div");
  const go = run(
    h("button", { class: "btn primary", type: "button" }, "Compare"),
    out,
    async () => {
      const r = await post("/tools/compare-samples", {
        reference: toNumbers(a.get()),
        current: toNumbers(b.get()),
      });
      const psiKind = r.psi >= 0.25 ? "bad" : r.psi >= 0.1 ? "warn" : "good";
      return h(
        "div",
        { class: "stack" },
        callout(
          psiKind,
          h("b", null, `Population stability index ${metricFmt(r.psi)}. `),
          r.psi >= 0.25
            ? "A large shift."
            : r.psi >= 0.1
              ? "A moderate shift worth watching."
              : "No meaningful shift.",
        ),
        h(
          "div",
          { class: "cols c2" },
          card(
            "Kolmogorov-Smirnov",
            kv([
              ["Statistic", metricFmt(r.ks.statistic ?? r.ks.d)],
              ["p-value", metricFmt(r.ks.p ?? r.ks.pValue)],
            ]),
          ),
          card(
            "Welch t-test (means)",
            kv(
              Object.entries(r.welch)
                .filter(([, v]) => typeof v === "number")
                .map(([k, v]) => [k, metricFmt(v)]),
            ),
          ),
        ),
        card(
          "Distance between the distributions",
          h(
            "div",
            null,
            h("b", null, metricFmt(r.wasserstein)),
            " (Wasserstein-1, in the units of the data: how far you would have to move probability mass).",
          ),
        ),
      );
    },
  );
  return h(
    "div",
    { class: "stack" },
    h("div", { class: "cols c2" }, a.node, b.node),
    h("div", { class: "btn-row" }, go),
    out,
  );
}

// ---------------------------------------------------------------- time series
function series() {
  const values = field("Series values in time order", {
    type: "textarea",
    rows: 6,
    value: Array.from({ length: 72 }, (_, i) =>
      (Math.sin(i / 3) * 5 + i / 6 + ((i * 7) % 5) / 5).toFixed(2),
    ).join(", "),
    hint: "At least 20 numbers",
  });
  const out = h("div");
  const go = run(
    h("button", { class: "btn primary", type: "button" }, "Analyse"),
    out,
    async () => {
      const vals = toNumbers(values.get());
      const r = await post("/tools/series", { values: vals });
      const bound = 1.96 / Math.sqrt(vals.length);
      return h(
        "div",
        { class: "stack" },
        box(
          "The series",
          lineChart({
            series: [{ name: "value", points: vals.map((v, i) => [i, v]) }],
            xLabel: "time step",
            height: 220,
          }),
        ),
        h(
          "div",
          { class: "cols c2" },
          card(
            "Autocorrelation (ACF)",
            barChart({
              items: r.acf.slice(1, 25).map((v, i) => ({ label: `lag ${i + 1}`, value: v })),
              format: (v) => v.toFixed(2),
            }),
          ),
          card(
            "Partial autocorrelation (PACF)",
            barChart({
              items: r.pacf.slice(1, 20).map((v, i) => ({ label: `lag ${i + 1}`, value: v })),
              format: (v) => v.toFixed(2),
            }),
          ),
        ),
        callout(
          "",
          `Bars beyond about ±${bound.toFixed(2)} are significant for ${vals.length} points.`,
        ),
        card(
          "Stationarity (augmented Dickey-Fuller)",
          h(
            "div",
            { class: "stack" },
            callout(r.adf.stationary ? "good" : "warn", r.adf.note),
            kv(
              Object.entries(r.adf)
                .filter(([, v]) => typeof v === "number")
                .map(([k, v]) => [k, metricFmt(v)]),
            ),
          ),
        ),
      );
    },
  );
  return h("div", { class: "stack" }, values.node, h("div", { class: "btn-row" }, go), out);
}

// ---------------------------------------------------------------- group fairness
function fairness() {
  const yTrue = field("Actual outcomes (0 or 1)", {
    type: "textarea",
    rows: 3,
    value: "1,0,1,1,0,0,1,0,1,0,1,1,0,0,1,0",
  });
  const yPred = field("Predicted outcomes (0 or 1)", {
    type: "textarea",
    rows: 3,
    value: "1,0,1,0,0,0,1,0,1,0,0,1,0,0,0,0",
  });
  const groups = field("Group of each row", {
    type: "textarea",
    rows: 3,
    value: "a,a,a,a,a,a,a,a,b,b,b,b,b,b,b,b",
  });
  const out = h("div");
  const go = run(h("button", { class: "btn primary", type: "button" }, "Check"), out, async () => {
    const t = toNumbers(yTrue.get());
    const p = toNumbers(yPred.get());
    const g = parseList(groups.get());
    if (t.length !== p.length || t.length !== g.length)
      throw new Error(
        `The three lists must be the same length: ${t.length}, ${p.length} and ${g.length} values.`,
      );
    return fairnessReport(
      "group",
      await post("/tools/fairness", { yTrue: t, yPred: p, groups: g }),
      {},
    );
  });
  return h(
    "div",
    { class: "stack" },
    h("div", { class: "cols c3" }, yTrue.node, yPred.node, groups.node),
    h("div", { class: "btn-row" }, go),
    out,
  );
}

// ---------------------------------------------------------------- notebook
const SNIPPETS = {
  frame: `// Read a dataset and summarise a column
const f = ai.data.frame('DATASET_ID');
console.log('columns:', f.columns.join(', '));
console.log('rows:', f.rows);
const first = f.columns[0];
const values = f.column(first).filter((v) => typeof v === 'number');
const mean = values.reduce((a, b) => a + b, 0) / values.length;
console.log(first, 'mean =', mean.toFixed(3));
return { rows: f.rows, mean };`,
  tensor: `// Fit a line with gradient descent on the tensor library
const rng = new ai.Rng('demo');
const xs = Array.from({ length: 50 }, () => rng.normal());
const ys = xs.map((x) => 3 * x + 1 + rng.normal() * 0.3);
let w = 0; let b = 0;
for (let step = 0; step < 200; step++) {
  let gw = 0; let gb = 0;
  for (let i = 0; i < xs.length; i++) { const e = w * xs[i] + b - ys[i]; gw += e * xs[i]; gb += e; }
  w -= 0.05 * gw / xs.length; b -= 0.05 * gb / xs.length;
  if (step % 40 === 0) { ai.metric('slope', w, step); ai.progress(step / 200, 'fitting'); }
}
console.log('slope', w.toFixed(3), 'intercept', b.toFixed(3));
return { w, b };`,
  models: `// List the algorithms available to code
console.log(ai.models.algorithms.join(', '));
return ai.models.algorithms.length;`,
};

function notebook() {
  const out = h("div", { class: "stack" });
  const code = field("Cell", { type: "textarea", rows: 16, value: SNIPPETS.models });
  code.input.style.minHeight = "300px";
  code.input.spellcheck = false;
  const snippet = field("Start from an example", {
    type: "select",
    options: [
      ["models", "List the algorithms"],
      ["frame", "Read a dataset"],
      ["tensor", "Gradient descent with the tensor library"],
    ],
  });
  snippet.input.addEventListener("change", () => code.set(SNIPPETS[snippet.get()]));
  const idBox = h("div");
  datasetPicker("Insert a dataset id", {}).then((ds) => {
    if (ds.empty) return;
    mount(
      idBox,
      h(
        "div",
        { class: "row", style: { alignItems: "end" } },
        h("div", { class: "grow" }, ds.node),
        h(
          "button",
          {
            class: "btn",
            type: "button",
            onclick: () => {
              code.set(code.get().replace(/DATASET_ID|ds_[0-9a-f]{10}/, ds.get()));
            },
          },
          "Use this id",
        ),
      ),
    );
  });
  capabilities().then((c) => {
    if (!c.notebook)
      mount(
        out,
        callout(
          "warn",
          "Notebook cells are switched off on this service, so running one will be refused.",
        ),
      );
  });
  return h(
    "div",
    { class: "split", style: { gridTemplateColumns: "1fr 320px" } },
    h(
      "div",
      { class: "stack" },
      code.node,
      h(
        "div",
        { class: "btn-row" },
        h(
          "button",
          {
            class: "btn primary",
            type: "button",
            onclick: () => submitJob("notebook", { code: code.get() }),
          },
          "Run the cell",
        ),
      ),
      out,
    ),
    h(
      "div",
      { class: "stack" },
      card("Examples", h("div", { class: "stack" }, snippet.node, idBox)),
      card(
        "What the cell can use",
        h(
          "div",
          { class: "stack small" },
          h("p", null, "Everything lives on the ", h("code", null, "ai"), " object:"),
          h(
            "ul",
            { style: { margin: 0, paddingLeft: "18px" } },
            h("li", null, h("code", null, "ai.data.frame(id)"), " reads one of your datasets"),
            h(
              "li",
              null,
              h("code", null, "ai.tensor"),
              ", ",
              h("code", null, "ai.nn"),
              ", ",
              h("code", null, "ai.optim"),
              " for numerics and networks",
            ),
            h("li", null, h("code", null, "ai.models"), " the estimators the jobs use"),
            h(
              "li",
              null,
              h("code", null, "ai.metric(name, value, step)"),
              " and ",
              h("code", null, "ai.progress(fraction, text)"),
              " stream live",
            ),
            h(
              "li",
              null,
              h("code", null, "console.log"),
              " prints; ",
              h("code", null, "return"),
              " sets the result",
            ),
          ),
          h(
            "p",
            { class: "hint" },
            "Cells run in a restricted context with a time limit and no network. Output streams to the job page.",
          ),
        ),
      ),
    ),
  );
}
