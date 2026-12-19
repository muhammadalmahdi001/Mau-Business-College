// Train studio: one form per job kind (train, tune, automl, compare), sharing a data section and a preprocessing section.
import {
  h,
  mount,
  field,
  badge,
  callout,
  card,
  pageHead,
  table,
  fmt,
  kv,
  segmented,
  toast,
  empty,
  tabs,
} from "./kit.js";
import {
  capabilities,
  datasetPicker,
  columnSelect,
  columnChips,
  paramsForm,
  submitJob,
  noDataNotice,
  datasetList,
} from "./forms.js";

const KINDS = {
  train: {
    job: "train",
    title: "Train one model",
    blurb:
      "Pick an algorithm, set its parameters, and get a leak-free evaluation: metrics with confidence intervals, curves, importance, and a registered model you can serve.",
  },
  tune: {
    job: "tune",
    title: "Tune hyperparameters",
    blurb:
      "Search an algorithm's settings with grid, random, Bayesian (TPE) or successive-halving search. Every trial streams in live, then the best configuration is refit and tested.",
  },
  automl: {
    job: "automl",
    title: "AutoML",
    blurb:
      "Give it a time budget. It cross-validates a slate of algorithms, tunes the promising ones, builds an ensemble, and reports a leaderboard.",
  },
  cv: {
    job: "cv",
    title: "Compare algorithms",
    blurb:
      "Repeated cross-validation across several algorithms with corrected paired tests, so you can tell a real difference from noise.",
  },
};

export async function trainHubPage() {
  await capabilities();
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Train a model",
      "Four ways to turn a dataset into a model. They share the same data preparation, so results are comparable.",
    ),
    h(
      "div",
      { class: "tile-grid" },
      Object.entries(KINDS).map(([k, v]) =>
        h(
          "article",
          { class: "tile" },
          h("h3", null, v.title),
          h("p", { class: "muted" }, v.blurb),
          h(
            "div",
            { class: "foot" },
            h("a", { class: "btn primary sm", href: `#/train/${k}` }, "Set up"),
          ),
        ),
      ),
      h(
        "article",
        { class: "tile" },
        h("h3", null, "Neural network playground"),
        h(
          "p",
          { class: "muted" },
          "Watch a small network learn a 2D problem: loss curves and the decision boundary update every epoch.",
        ),
        h(
          "div",
          { class: "foot" },
          h("a", { class: "btn sm", href: "#/explore/playground" }, "Open playground"),
        ),
      ),
      h(
        "article",
        { class: "tile" },
        h("h3", null, "Language model"),
        h(
          "p",
          { class: "muted" },
          "Train a tiny character-level language model on text you paste, and watch its samples improve.",
        ),
        h(
          "div",
          { class: "foot" },
          h("a", { class: "btn sm", href: "#/explore/language" }, "Open"),
        ),
      ),
    ),
  );
}

/** The data, split and preprocessing sections shared by every supervised job. Returns {node, spec(), meta()}. */
export async function supervisedDataSection({ datasetId, withSplit = true } = {}) {
  const caps = await capabilities();
  const box = h("div", { class: "stack" });
  const ds = await datasetPicker("Dataset", { value: datasetId });
  if (ds.empty) return { node: noDataNotice(), empty: true };
  const inner = h("div", { class: "stack" });
  let meta = ds.meta();
  let target;
  let task;
  let exclude;
  let splitMethod;
  let testSize;
  let timeCol;
  let groupCol;
  let seed;
  let pre = {};

  const draw = () => {
    meta = ds.meta();
    target = columnSelect("Target (what to predict)", meta, { value: meta.target || undefined });
    task = field("Task", {
      type: "select",
      value: meta.task || "auto",
      options: [
        ["auto", "Detect automatically"],
        ["classification", "Classification"],
        ["regression", "Regression"],
      ],
    });
    exclude = columnChips(meta, { selected: [] });
    splitMethod = field("Split", {
      type: "select",
      options: [
        ["random", "Random (stratified for classes)"],
        ["time", "By time: oldest train, newest test"],
        ["group", "By group: no group in both sets"],
      ],
    });
    testSize = field("Share held out for testing", {
      type: "number",
      value: 0.2,
      min: 0.05,
      max: 0.5,
      step: 0.05,
    });
    timeCol = columnSelect("Time column", meta, { allowNone: true, noneLabel: "Choose a column" });
    groupCol = columnSelect("Group column", meta, {
      allowNone: true,
      noneLabel: "Choose a column",
    });
    seed = field("Random seed", {
      value: "ailab",
      hint: "The same seed gives the same split and results",
    });
    const numScale = field("Scale numbers", {
      type: "select",
      options: [
        ["standard", "Standardise"],
        ["minmax", "Min-max to 0..1"],
        ["robust", "Robust (median and IQR)"],
        ["none", "Leave as they are"],
      ],
    });
    const impute = field("Missing numbers", {
      type: "select",
      options: [
        ["median", "Median"],
        ["mean", "Mean"],
        ["zero", "Zero"],
      ],
    });
    const power = field("Yeo-Johnson power transform", { type: "checkbox" });
    const clip = field("Clip outliers to the 1st and 99th percentile", { type: "checkbox" });
    const encode = field("Categories", {
      type: "select",
      options: [
        ["onehot", "One-hot"],
        ["target", "Target encoding (binary or numeric targets)"],
      ],
    });
    const maxCat = field("Maximum categories per column", {
      type: "number",
      value: 20,
      min: 2,
      max: 200,
    });
    const indicators = field("Add a missing-value indicator column", { type: "checkbox" });
    pre = { numScale, impute, power, clip, encode, maxCat, indicators };
    const toggleSplit = () => {
      timeCol.node.hidden = splitMethod.get() !== "time";
      groupCol.node.hidden = splitMethod.get() !== "group";
    };
    splitMethod.input.addEventListener("change", toggleSplit);
    toggleSplit();
    mount(
      inner,
      h("div", { class: "form-grid" }, target.node, task.node),
      h(
        "div",
        null,
        h("h4", null, "Leave these columns out"),
        h(
          "p",
          { class: "hint" },
          "IDs, names, or anything that would not exist when you make a real prediction. The target is excluded automatically.",
        ),
        exclude.node,
      ),
      withSplit
        ? h(
            "div",
            { class: "form-grid" },
            splitMethod.node,
            testSize.node,
            timeCol.node,
            groupCol.node,
            seed.node,
          )
        : h("div", { class: "form-grid" }, seed.node),
      h(
        "details",
        null,
        h("summary", null, "Data preparation"),
        h(
          "p",
          { class: "hint" },
          "Fitted on the training rows only, then applied to the test rows, so nothing leaks.",
        ),
        h(
          "div",
          { class: "form-grid", style: { marginTop: "8px" } },
          numScale.node,
          impute.node,
          encode.node,
          maxCat.node,
        ),
        h(
          "div",
          { class: "stack", style: { gap: "6px", marginTop: "8px" } },
          power.node,
          clip.node,
          indicators.node,
        ),
      ),
    );
  };
  ds.input.addEventListener("change", draw);
  draw();
  mount(box, ds.node, inner);

  const spec = () => {
    const out = { datasetId: ds.get(), target: target.get(), seed: seed.get() };
    if (task.get() !== "auto") out.task = task.get();
    if (exclude.get().length) out.exclude = exclude.get().filter((c) => c !== target.get());
    if (withSplit) {
      out.split = { method: splitMethod.get(), testSize: testSize.get() ?? 0.2 };
      if (splitMethod.get() === "time") out.split.timeColumn = timeCol.get();
      if (splitMethod.get() === "group") out.split.groupColumn = groupCol.get();
    }
    out.preprocessing = {
      numeric: {
        impute: pre.impute.get(),
        scale: pre.numScale.get(),
        power: pre.power.get(),
        clip: pre.clip.get(),
      },
      categorical: { encode: pre.encode.get(), maxCategories: pre.maxCat.get() ?? 20 },
      missingIndicators: pre.indicators.get(),
    };
    return out;
  };
  return {
    node: box,
    spec,
    meta: () => ds.meta(),
    task: () => task.get(),
    targetValue: () => target.get(),
  };
}

/** Algorithm picker that lists only algorithms valid for the task, with a parameter form that follows the choice. */
function algorithmPicker(caps, taskGetter, { initial = "forest", onChange } = {}) {
  const wrap = h("div", { class: "stack" });
  const sup = caps.algorithms.supervised;
  let id = initial;
  let form = null;
  const descr = h("p", { class: "muted" });
  const paramBox = h("div");
  const sel = h("select", { "aria-label": "Algorithm" });
  const drawOptions = () => {
    const task = taskGetter();
    const ok = sup.filter((a) => task === "auto" || a.tasks.includes(task));
    if (!ok.some((a) => a.id === id)) id = ok[0]?.id;
    mount(
      sel,
      ok.map((a) => h("option", { value: a.id, selected: a.id === id }, `${a.name} (${a.family})`)),
    );
    drawParams();
  };
  const drawParams = () => {
    const a = sup.find((x) => x.id === id);
    descr.textContent = a?.description || "";
    form = paramsForm(a?.params || {});
    mount(paramBox, form.node);
    onChange?.(a);
  };
  sel.addEventListener("change", () => {
    id = sel.value;
    drawParams();
  });
  mount(
    wrap,
    h("label", { class: "field" }, "Algorithm", sel),
    descr,
    h(
      "details",
      { open: false },
      h("summary", null, "Algorithm settings"),
      h("div", { style: { marginTop: "8px" } }, paramBox),
    ),
  );
  drawOptions();
  return {
    node: wrap,
    id: () => id,
    params: () => form.get(),
    refresh: drawOptions,
    algo: () => sup.find((x) => x.id === id),
  };
}

export async function trainFormPage({ kind, query }) {
  const K = KINDS[kind];
  if (!K)
    return h(
      "div",
      { class: "page" },
      callout("warn", "Unknown training kind. ", h("a", { href: "#/train" }, "Back")),
    );
  const caps = await capabilities();
  const data = await supervisedDataSection({ datasetId: query.dataset, withSplit: kind !== "cv" });
  const page = h("div", { class: "page stack" });
  page.append(
    pageHead(K.title, K.blurb, [h("a", { class: "btn", href: "#/train" }, "All options")]),
  );
  if (data.empty) {
    page.append(data.node);
    return page;
  }

  const metricNames = Object.keys(caps.metrics);
  const metricFor = () =>
    metricNames.filter((m) => {
      const t = caps.metrics[m].task;
      return (
        t === "any" ||
        !data.task ||
        data.task() === "auto" ||
        t === data.task() ||
        (t === "regression" && data.task() === "regression")
      );
    });
  const metric = field("Metric to optimise", {
    type: "select",
    options: [
      ["", "Default for the task"],
      ...metricNames.map((m) => [m, `${m} (${caps.metrics[m].task})`]),
    ],
  });
  void metricFor;

  const dataCard = card("Data", data.node);
  const taskGetter = () => data.task();
  const body = h("div", { class: "stack" });

  if (kind === "train") {
    const algo = algorithmPicker(caps, taskGetter);
    data.node.querySelector("select")?.addEventListener("change", () => algo.refresh());
    const regName = field("Register the model as", {
      value: "",
      placeholder: "leave blank to skip registering",
      hint: "Letters, digits, dots, dashes and underscores",
    });
    const exp = field("Experiment", { value: "", placeholder: "optional: group related runs" });
    const cvOn = field("Cross-validate the training split", { type: "checkbox" });
    const cvK = field("Folds", { type: "number", value: 5, min: 2, max: 10 });
    const calibrate = field("Calibrate probabilities (binary)", { type: "checkbox" });
    const thr = field("Choose a decision threshold (binary)", {
      type: "select",
      options: [
        ["", "Use 0.5"],
        ["f1", "Maximise F1"],
        ["youden", "Youden's J"],
        ["cost", "Minimise a cost"],
      ],
    });
    const fp = field("Cost of a false positive", { type: "number", value: 1, min: 0 });
    const fn = field("Cost of a false negative", { type: "number", value: 5, min: 0 });
    const conformal = field("Prediction intervals for regression (conformal)", {
      type: "checkbox",
    });
    const learning = field("Learning curve", {
      type: "checkbox",
      value: true,
      hint: "Does more data help?",
    });
    const importance = field("Permutation importance", { type: "checkbox", value: true });
    const use = field("Intended use (goes on the model card)", {
      type: "textarea",
      rows: 2,
      placeholder: "Rank loan applications for manual review. Not for automated decisions.",
    });
    const costRow = h("div", { class: "form-grid two" }, fp.node, fn.node);
    const syncCost = () => {
      costRow.hidden = thr.get() !== "cost";
    };
    thr.input.addEventListener("change", syncCost);
    syncCost();
    body.append(
      card("Algorithm", algo.node),
      card(
        "Evaluation",
        h(
          "div",
          { class: "stack" },
          metric.node,
          h("div", { class: "row wrap" }, cvOn.node, cvK.node),
          h(
            "div",
            { class: "stack", style: { gap: "6px" } },
            calibrate.node,
            conformal.node,
            learning.node,
            importance.node,
          ),
          thr.node,
          costRow,
        ),
      ),
      card(
        "Registry",
        h(
          "div",
          { class: "stack" },
          h("div", { class: "form-grid two" }, regName.node, exp.node),
          use.node,
        ),
      ),
    );
    page.append(
      dataCard,
      body,
      submitBar("Start training", async () => {
        const spec = {
          ...data.spec(),
          algorithm: algo.id(),
          params: algo.params(),
          learningCurve: learning.get(),
          importance: importance.get(),
        };
        if (metric.get()) spec.metric = metric.get();
        if (cvOn.get()) spec.cv = { k: cvK.get() || 5 };
        if (calibrate.get()) spec.calibrate = true;
        if (conformal.get()) spec.conformal = { alpha: 0.1 };
        if (thr.get())
          spec.threshold =
            thr.get() === "cost"
              ? { criterion: "cost", cost: { fp: fp.get() ?? 1, fn: fn.get() ?? 5 } }
              : { criterion: thr.get() };
        if (use.get().trim()) spec.intendedUse = use.get().trim();
        const extra = {};
        if (regName.get().trim()) extra.register = { name: regName.get().trim() };
        if (exp.get().trim()) extra.experiment = exp.get().trim();
        return submitJob("train", spec, extra);
      }),
    );
  } else if (kind === "tune") {
    const algo = algorithmPicker(caps, taskGetter, { initial: "tree" });
    data.node.querySelector("select")?.addEventListener("change", () => algo.refresh());
    const method = field("Search method", {
      type: "select",
      value: "tpe",
      options: [
        ["tpe", "Bayesian (TPE): learns where good settings are"],
        ["random", "Random search"],
        ["grid", "Grid over the default search space"],
        ["halving", "Successive halving: many cheap trials, few full ones"],
      ],
    });
    const budget = field("Trials (3 to 80)", { type: "number", value: 20, min: 3, max: 80 });
    const k = field("Cross-validation folds per trial", {
      type: "number",
      value: 3,
      min: 2,
      max: 5,
    });
    const refit = field("Refit the best settings and test them", { type: "checkbox", value: true });
    const regName = field("Register the refit model as", { placeholder: "optional" });
    const hintBox = h(
      "p",
      { class: "hint" },
      "Settings you change in the algorithm panel stay fixed during the search. The search space itself is the algorithm's built-in default.",
    );
    body.append(
      card("Algorithm to tune", h("div", { class: "stack" }, algo.node, hintBox)),
      card(
        "Search",
        h(
          "div",
          { class: "stack" },
          h("div", { class: "form-grid" }, method.node, budget.node, k.node, metric.node),
          refit.node,
          regName.node,
        ),
      ),
    );
    page.append(
      dataCard,
      body,
      submitBar("Start the search", async () => {
        const spec = {
          ...data.spec(),
          algorithm: algo.id(),
          method: method.get(),
          budget: budget.get() || 20,
          k: k.get() || 3,
          refit: refit.get(),
          fixed: algo.params(),
        };
        if (metric.get()) spec.metric = metric.get();
        const extra = regName.get().trim() ? { register: { name: regName.get().trim() } } : {};
        return submitJob("tune", spec, extra);
      }),
    );
  } else if (kind === "automl") {
    const budget = field("Time budget (seconds)", {
      type: "number",
      value: 60,
      min: 5,
      max: 600,
      hint: "The service caps this at 70% of your job time limit",
    });
    const k = field("Cross-validation folds", { type: "number", value: 5, min: 2, max: 10 });
    const tune = field("Tune the most promising algorithms", { type: "checkbox", value: true });
    const ens = field("Build a greedy ensemble", { type: "checkbox", value: true });
    const stack = field("Also try a stacked ensemble", { type: "checkbox" });
    const picks = new Set();
    const algoBox = h("div", { class: "row wrap" });
    const drawAlgos = () =>
      mount(
        algoBox,
        caps.algorithms.supervised
          .filter((a) => a.id !== "dummy")
          .map((a) =>
            h(
              "button",
              {
                type: "button",
                class: `colchip ${picks.has(a.id) ? "sel" : ""}`,
                title: a.description,
                onclick: () => {
                  if (picks.has(a.id)) picks.delete(a.id);
                  else picks.add(a.id);
                  drawAlgos();
                },
              },
              a.id,
            ),
          ),
      );
    drawAlgos();
    const regName = field("Register the winner as", { placeholder: "optional" });
    body.append(
      card(
        "Budget",
        h(
          "div",
          { class: "stack" },
          h("div", { class: "form-grid" }, budget.node, k.node, metric.node),
          h("div", { class: "stack", style: { gap: "6px" } }, tune.node, ens.node, stack.node),
        ),
      ),
      card(
        "Which algorithms",
        h(
          "div",
          { class: "stack" },
          h("p", { class: "hint" }, "Choose none to let AutoML try everything that fits the task."),
          algoBox,
          regName.node,
        ),
      ),
    );
    page.append(
      dataCard,
      body,
      submitBar("Start AutoML", async () => {
        const spec = {
          ...data.spec(),
          budgetSeconds: budget.get() || 60,
          k: k.get() || 5,
          tune: tune.get(),
          ensemble: ens.get(),
          stack: stack.get(),
        };
        if (picks.size) spec.algorithms = [...picks];
        if (metric.get()) spec.metric = metric.get();
        return submitJob(
          "automl",
          spec,
          regName.get().trim() ? { register: { name: regName.get().trim() } } : {},
        );
      }),
    );
  } else {
    const k = field("Folds", { type: "number", value: 5, min: 2, max: 10 });
    const repeats = field("Repeats", {
      type: "number",
      value: 1,
      min: 1,
      max: 5,
      hint: "More repeats make the comparison steadier",
    });
    const picks = new Set(["dummy", "logistic", "tree", "forest", "gbm"]);
    const box = h("div", { class: "row wrap" });
    const drawAlgos = () =>
      mount(
        box,
        caps.algorithms.supervised.map((a) =>
          h(
            "button",
            {
              type: "button",
              class: `colchip ${picks.has(a.id) ? "sel" : ""}`,
              title: a.description,
              onclick: () => {
                if (picks.has(a.id)) picks.delete(a.id);
                else if (picks.size < 10) picks.add(a.id);
                else toast("At most 10 algorithms.", "err");
                drawAlgos();
              },
            },
            a.id,
          ),
        ),
      );
    drawAlgos();
    body.append(
      card(
        "Algorithms to compare (up to 10)",
        h(
          "div",
          { class: "stack" },
          box,
          h(
            "p",
            { class: "hint" },
            'Algorithms that do not fit the task are reported as skipped. Include "dummy" so every result is judged against doing nothing clever.',
          ),
        ),
      ),
      card("Cross-validation", h("div", { class: "form-grid" }, k.node, repeats.node, metric.node)),
    );
    page.append(
      dataCard,
      body,
      submitBar("Compare", async () => {
        const spec = {
          ...data.spec(),
          algorithms: [...picks],
          k: k.get() || 5,
          repeats: repeats.get() || 1,
        };
        if (metric.get()) spec.metric = metric.get();
        if (!picks.size) {
          toast("Choose at least one algorithm.", "err");
          return null;
        }
        return submitJob("cv", spec);
      }),
    );
  }
  void kv;
  void segmented;
  void table;
  void empty;
  void tabs;
  void badge;
  void fmt;
  void columnChips;
  void datasetList;
  return page;
}

function submitBar(label, fn) {
  const btn = h(
    "button",
    {
      class: "btn primary",
      type: "button",
      onclick: async () => {
        btn.disabled = true;
        try {
          await fn();
        } finally {
          btn.disabled = false;
        }
      },
    },
    label,
  );
  return h(
    "div",
    {
      class: "btn-row",
      style: { position: "sticky", bottom: 0, padding: "10px 0", background: "var(--ground)" },
    },
    btn,
    h(
      "span",
      { class: "hint" },
      "The job runs on the service. You can leave this page; progress is on the Jobs screen.",
    ),
  );
}
