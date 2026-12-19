// Evaluate: explain a registered model, check two datasets for drift, audit fairness, and score a whole dataset.
import { h, mount, field, callout, card, pageHead, toast, badge } from "./kit.js";
import {
  datasetPicker,
  modelPicker,
  columnChips,
  columnSelect,
  submitJob,
  noDataNotice,
  modelList,
  datasetList,
} from "./forms.js";

const KINDS = {
  explain: {
    title: "Explain a model",
    blurb:
      "Why does a registered model predict what it does? Permutation importance, SHAP, partial dependence, a single row's reasons, counterfactuals and a readable surrogate tree.",
  },
  drift: {
    title: "Check for drift",
    blurb:
      "Compare a reference dataset with newer data column by column and with a classifier that tries to tell them apart.",
  },
  fairness: {
    title: "Audit fairness",
    blurb:
      "Compare selection, error rates and precision across groups, test the four-fifths rule, and see what thresholds or reweighing would change.",
  },
  batch: {
    title: "Score a dataset",
    blurb:
      "Run a registered model over every row of a dataset and save the predictions as a new dataset.",
  },
};

export async function evaluateHubPage() {
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Evaluate",
      "Look hard at a model after it is trained: what it relies on, whether the data has moved, and who it treats differently.",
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
            h("a", { class: "btn primary sm", href: `#/evaluate/${k}` }, "Set up"),
          ),
        ),
      ),
    ),
  );
}

const bar = (label, fn) => {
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
  );
};

const noModels = () =>
  callout(
    "warn",
    "You have no registered models yet. ",
    h("a", { href: "#/train/train" }, "Train one and give it a name"),
    " first.",
  );

/** Model dropdown plus a version/stage chooser. */
async function modelRef(query) {
  const picker = await modelPicker("Model", { value: query?.model });
  if (picker.empty) return { empty: true };
  const models = await modelList();
  const version = field("Which version", {
    type: "select",
    options: [
      ["", "Latest"],
      ["production", "The production version"],
      ["staging", "The staging version"],
    ],
  });
  return {
    picker,
    version,
    node: h("div", { class: "form-grid two" }, picker.node, version.node),
    ref: () => ({ name: picker.get(), ...(version.get() ? { stage: version.get() } : {}) }),
    meta: () => models.find((m) => m.name === picker.get()),
  };
}

export async function evaluateFormPage({ kind, query }) {
  const K = KINDS[kind];
  if (!K)
    return h(
      "div",
      { class: "page" },
      callout("warn", "Unknown screen. ", h("a", { href: "#/evaluate" }, "Back")),
    );
  const page = h(
    "div",
    { class: "page stack" },
    pageHead(K.title, K.blurb, [h("a", { class: "btn", href: "#/evaluate" }, "All of Evaluate")]),
  );
  const make = { explain, drift, fairness, batch }[kind];
  page.append(...(await make(query)));
  return page;
}

// ---------------------------------------------------------------- explain
async function explain(query) {
  const m = await modelRef(query);
  if (m.empty) return [noModels()];
  const ds = await datasetPicker("Data to explain on", { value: query.dataset });
  if (ds.empty) return [noDataNotice()];
  const methods = new Set(["permutation", "shap", "pdp", "surrogate"]);
  const methodDefs = [
    ["permutation", "Permutation importance"],
    ["shap", "SHAP values"],
    ["pdp", "Partial dependence"],
    ["local", "Explain one row"],
    ["counterfactual", "Counterfactual for one row"],
    ["surrogate", "Surrogate decision tree"],
  ];
  const mbox = h("div", { class: "row wrap" });
  const drawM = () =>
    mount(
      mbox,
      methodDefs.map(([k, l]) =>
        h(
          "button",
          {
            type: "button",
            class: `colchip ${methods.has(k) ? "sel" : ""}`,
            onclick: () => {
              if (methods.has(k)) methods.delete(k);
              else methods.add(k);
              drawM();
              sync();
            },
          },
          l,
        ),
      ),
    );
  const rows = field("Rows to use (30 to 1000)", {
    type: "number",
    value: 200,
    min: 30,
    max: 1000,
    hint: "More rows are steadier but slower",
  });
  const row = field("Row number to explain", {
    type: "number",
    value: 0,
    min: 0,
    hint: "Zero-based position in the dataset",
  });
  const classIndex = field("Class to explain (classification)", {
    type: "number",
    value: 1,
    min: 0,
    hint: "For a two-class model, 1 is the positive class",
  });
  const direction = field("Counterfactual goal", {
    type: "select",
    options: [
      ["above", "Push the prediction above the threshold"],
      ["below", "Push it below the threshold"],
    ],
  });
  const threshold = field("Decision threshold", {
    type: "number",
    value: 0.5,
    min: 0.01,
    max: 0.99,
    step: 0.01,
  });
  const maxChanges = field("Most columns the counterfactual may change", {
    type: "number",
    value: 3,
    min: 1,
    max: 6,
  });
  const rowBox = h(
    "div",
    { class: "stack" },
    h("div", { class: "form-grid" }, row.node),
    h("div", { class: "form-grid" }, direction.node, threshold.node, maxChanges.node),
  );
  const sync = () => {
    rowBox.hidden = !(methods.has("local") || methods.has("counterfactual"));
  };
  drawM();
  sync();
  return [
    card("Model and data", h("div", { class: "stack" }, m.node, ds.node)),
    card(
      "Methods",
      h(
        "div",
        { class: "stack" },
        mbox,
        h("div", { class: "form-grid" }, rows.node, classIndex.node),
        rowBox,
      ),
    ),
    bar("Explain", () => {
      if (!methods.size) {
        toast("Choose at least one method.", "err");
        return null;
      }
      const spec = {
        model: m.ref(),
        datasetId: ds.get(),
        methods: [...methods],
        rows: rows.get() || 200,
        classIndex: classIndex.get() ?? 1,
      };
      if (methods.has("local") || methods.has("counterfactual")) {
        spec.row = row.get() ?? 0;
        spec.direction = direction.get();
        spec.threshold = threshold.get();
        spec.maxChanges = maxChanges.get();
      }
      return submitJob("explain", spec);
    }),
  ];
}

// ---------------------------------------------------------------- drift
async function drift(query) {
  const all = await datasetList();
  if (all.length < 1) return [noDataNotice()];
  const ref = await datasetPicker("Reference dataset (what the model was built on)", {
    value: query.dataset,
  });
  // Offer the dataset that shares the most columns with the reference as the default "current" data.
  const sharedWith = (other) => {
    const mine = new Set(
      (all.find((d) => d.id === (query.dataset || all[0].id))?.schema || []).map((c) => c.name),
    );
    return other.schema.filter((c) => mine.has(c.name)).length;
  };
  const closest = [...all]
    .filter((d) => d.id !== (query.dataset || all[0].id))
    .sort((a, b) => sharedWith(b) - sharedWith(a))[0];
  const cur = await datasetPicker("Current dataset (newer data)", {
    value: (closest && sharedWith(closest) > 0
      ? closest
      : all.find((d) => d.id === (query.dataset || all[0].id))
    )?.id,
  });
  const colBox = h("div");
  let cols;
  const draw = () => {
    cols = columnChips(ref.meta(), { selected: [] });
    mount(
      colBox,
      h(
        "div",
        null,
        h("h4", null, "Columns to compare"),
        h("p", { class: "hint" }, "Leave empty to compare every column the two datasets share."),
        cols.node,
      ),
    );
  };
  ref.input.addEventListener("change", draw);
  draw();
  const target = columnSelect("Target column to leave out (optional)", ref.meta(), {
    allowNone: true,
    noneLabel: "None",
  });
  return [
    card(
      "Datasets",
      h(
        "div",
        { class: "stack" },
        h("div", { class: "form-grid two" }, ref.node, cur.node),
        callout(
          "",
          'Comparing a dataset with itself is a good way to see what "no drift" looks like.',
        ),
      ),
    ),
    card("Columns", h("div", { class: "stack" }, colBox, target.node)),
    bar("Compare", () => {
      const spec = { referenceDatasetId: ref.get(), currentDatasetId: cur.get() };
      if (cols.get().length) spec.columns = cols.get();
      if (target.get()) spec.target = target.get();
      return submitJob("drift", spec);
    }),
  ];
}

// ---------------------------------------------------------------- fairness
async function fairness(query) {
  const m = await modelRef(query);
  if (m.empty) return [noModels()];
  const ds = await datasetPicker("Dataset with the group columns", { value: query.dataset });
  if (ds.empty) return [noDataNotice()];
  const sens = h("div");
  let chips;
  const draw = () => {
    chips = columnChips(ds.meta(), {
      selected: [],
      filter: (c) => c.type === "categorical" || c.type === "boolean",
    });
    mount(sens, chips.node);
  };
  ds.input.addEventListener("change", draw);
  draw();
  const threshold = field("Decision threshold", {
    type: "number",
    value: 0.5,
    min: 0.01,
    max: 0.99,
    step: 0.01,
    hint: "Probability above which the model gives the positive outcome",
  });
  const criterion = field("Fairness goal for the threshold suggestion", {
    type: "select",
    options: [
      ["equal_opportunity", "Equal opportunity: same true positive rate"],
      ["demographic_parity", "Demographic parity: same selection rate"],
      ["equalized_odds", "Equalised odds: same true and false positive rates"],
    ],
  });
  const reference = field("Reference group (optional)", {
    placeholder: "defaults to the largest group",
  });
  return [
    card("Model and data", h("div", { class: "stack" }, m.node, ds.node)),
    card(
      "Groups to compare",
      h(
        "div",
        { class: "stack" },
        h(
          "p",
          { class: "hint" },
          "Pick one or more categorical columns such as gender, region or age band. Each is audited separately. Using a column to audit does not mean the model was allowed to use it.",
        ),
        sens,
      ),
    ),
    card(
      "Settings",
      h("div", { class: "form-grid" }, threshold.node, criterion.node, reference.node),
    ),
    bar("Run the audit", () => {
      if (!chips.get().length) {
        toast("Pick at least one group column.", "err");
        return null;
      }
      const spec = {
        model: m.ref(),
        datasetId: ds.get(),
        sensitive: chips.get(),
        threshold: threshold.get() ?? 0.5,
        criterion: criterion.get(),
      };
      if (reference.get().trim()) spec.reference = reference.get().trim();
      return submitJob("fairness", spec);
    }),
  ];
}

// ---------------------------------------------------------------- batch
async function batch(query) {
  const m = await modelRef(query);
  if (m.empty) return [noModels()];
  const ds = await datasetPicker("Dataset to score", { value: query.dataset });
  if (ds.empty) return [noDataNotice()];
  const out = field("Name for the scored dataset", { value: "" });
  const nameFor = () => out.set(`${ds.meta().name}-scored`);
  ds.input.addEventListener("change", nameFor);
  nameFor();
  const threshold = field("Decision threshold (binary models)", {
    type: "number",
    min: 0.01,
    max: 0.99,
    step: 0.01,
    placeholder: "use the model's own",
  });
  return [
    card("Model and data", h("div", { class: "stack" }, m.node, ds.node)),
    card("Output", h("div", { class: "form-grid two" }, out.node, threshold.node)),
    bar("Score every row", () => {
      const spec = { model: m.ref(), datasetId: ds.get(), outputName: out.get().trim() };
      if (threshold.get() !== null) spec.threshold = threshold.get();
      return submitJob("batch_predict", spec);
    }),
  ];
}
