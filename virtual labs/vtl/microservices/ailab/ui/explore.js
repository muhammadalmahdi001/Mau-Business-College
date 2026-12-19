// Explore: unsupervised learning, forecasting, text, reinforcement learning, and the neural-network and language-model playgrounds.
import { h, mount, field, badge, callout, card, pageHead, fmt, toast } from "./kit.js";
import {
  capabilities,
  datasetPicker,
  columnSelect,
  columnChips,
  paramsForm,
  submitJob,
  noDataNotice,
} from "./forms.js";

const KINDS = {
  cluster: {
    title: "Cluster",
    blurb:
      "Group rows by similarity with k-means, Gaussian mixtures, DBSCAN or hierarchical clustering. Picks k for you if you ask, and says what makes each cluster different.",
  },
  embed: {
    title: "Embed and project",
    blurb:
      "Squash many columns into two dimensions with PCA, MDS or t-SNE to see structure in the data.",
  },
  anomaly: {
    title: "Find anomalies",
    blurb:
      "Score every row for how unusual it is with an isolation forest, a Gaussian mixture or an autoencoder, and see why the strangest rows were flagged.",
  },
  forecast: {
    title: "Forecast",
    blurb:
      "Backtest naive, seasonal, Holt-Winters and ARIMA methods on your series and forecast with the winner, with intervals and diagnostics.",
  },
  nlp: {
    title: "Text analysis",
    blurb:
      "Classify, search, keyphrase, embed words, build n-gram language models and learn byte-pair encodings from a text column.",
  },
  rl: {
    title: "Reinforcement learning",
    blurb: "Q-learning on a grid world, bandit strategies compared by regret, and DQN on CartPole.",
  },
  playground: {
    title: "Neural network playground",
    blurb:
      "Train a small network on a 2D problem and watch the decision boundary and loss move every epoch.",
  },
  language: {
    title: "Language model",
    blurb: "Train a small transformer on text you provide and watch its samples improve.",
  },
};

export async function exploreHubPage() {
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Explore",
      "Learning without a target column, and the playgrounds for neural networks, text and agents.",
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
            h("a", { class: "btn primary sm", href: `#/explore/${k}` }, "Set up"),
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
    h("span", { class: "hint" }, "Runs on the service; progress streams on the next screen."),
  );
};

export async function exploreFormPage({ kind, query }) {
  const K = KINDS[kind];
  if (!K)
    return h(
      "div",
      { class: "page" },
      callout("warn", "Unknown screen. ", h("a", { href: "#/explore" }, "Back")),
    );
  const page = h(
    "div",
    { class: "page stack" },
    pageHead(K.title, K.blurb, [h("a", { class: "btn", href: "#/explore" }, "All of Explore")]),
  );
  const build = { cluster, embed, anomaly, forecast, nlp, rl, playground, language }[kind];
  page.append(...(await build(query)));
  return page;
}

// ---------------------------------------------------------------- shared: numeric column selection
async function dataStep(query, { filter } = {}) {
  const ds = await datasetPicker("Dataset", { value: query.dataset, filter });
  if (ds.empty) return { empty: true, node: noDataNotice() };
  const box = h("div", { class: "stack" });
  const state = {};
  const draw = () => {
    const meta = ds.meta();
    state.cols = columnChips(meta, {
      selected: [],
      filter: (c) => c.type === "numeric" || c.type === "categorical" || c.type === "boolean",
    });
    mount(
      box,
      h(
        "div",
        null,
        h("h4", null, "Columns to use"),
        h(
          "p",
          { class: "hint" },
          "Leave all unselected to use every numeric and categorical column. Categories are one-hot encoded and numbers standardised.",
        ),
        state.cols.node,
      ),
    );
  };
  ds.input.addEventListener("change", draw);
  draw();
  return {
    ds,
    state,
    node: h("div", { class: "stack" }, ds.node, box),
    columns: () => state.cols.get(),
  };
}

// ---------------------------------------------------------------- cluster
async function cluster(query) {
  const caps = await capabilities();
  const data = await dataStep(query);
  if (data.empty) return [data.node];
  const algos = caps.algorithms.unsupervised.filter((a) => a.tasks.includes("clustering"));
  const sel = field("Algorithm", { type: "select", options: algos.map((a) => [a.id, a.name]) });
  const descr = h("p", { class: "muted" });
  const paramBox = h("div");
  let form;
  const choose = field("Search for the number of clusters", {
    type: "checkbox",
    value: true,
    hint: "Tries a range of k and reports silhouette and elbow",
  });
  const kmin = field("Smallest k", { type: "number", value: 2, min: 2, max: 20 });
  const kmax = field("Largest k", { type: "number", value: 8, min: 2, max: 20 });
  const scale = field("Standardise columns first", { type: "checkbox", value: true });
  const drawParams = () => {
    const a = algos.find((x) => x.id === sel.get());
    descr.textContent = a.description;
    form = paramsForm(a.params);
    mount(paramBox, form.node);
    const ranged = "k" in a.params;
    choose.node.hidden = !ranged;
    kmin.node.hidden = kmax.node.hidden = !ranged || !choose.get();
  };
  sel.input.addEventListener("change", drawParams);
  choose.input.addEventListener("change", drawParams);
  drawParams();
  return [
    card("Data", data.node),
    card(
      "Algorithm",
      h(
        "div",
        { class: "stack" },
        sel.node,
        descr,
        paramBox,
        choose.node,
        h("div", { class: "form-grid two" }, kmin.node, kmax.node),
        scale.node,
      ),
    ),
    bar("Find the clusters", () => {
      const spec = {
        datasetId: data.ds.get(),
        algorithm: sel.get(),
        params: form.get(),
        scale: scale.get(),
      };
      if (data.columns().length) spec.columns = data.columns();
      if (choose.get() && !choose.node.hidden)
        spec.chooseK = { min: kmin.get() || 2, max: kmax.get() || 8 };
      return submitJob("cluster", spec);
    }),
  ];
}

// ---------------------------------------------------------------- embed
async function embed(query) {
  const caps = await capabilities();
  const data = await dataStep(query);
  if (data.empty) return [data.node];
  const method = field("Method", {
    type: "select",
    options: [
      ["pca", "PCA: linear, fast, keeps global structure"],
      ["mds", "MDS: preserves pairwise distances"],
      ["tsne", "t-SNE: reveals local clusters, distances between them are not meaningful"],
    ].filter(([k]) => caps.exploreMethods.embed.includes(k)),
  });
  const dims = field("Dimensions", { type: "select", value: "2", options: ["2", "3"] });
  const color = columnSelect("Colour points by", data.ds.meta(), {
    allowNone: true,
    noneLabel: "Nothing",
  });
  data.ds.input.addEventListener("change", () => {
    const fresh = columnSelect("Colour points by", data.ds.meta(), {
      allowNone: true,
      noneLabel: "Nothing",
    });
    color.node.replaceWith(fresh.node);
    color.get = fresh.get;
  });
  const perplexity = field("t-SNE perplexity", { type: "number", value: 30, min: 2, max: 100 });
  const iterations = field("t-SNE iterations", { type: "number", value: 400, min: 50, max: 2000 });
  const maxPoints = field("Most points to project", {
    type: "number",
    value: 1000,
    min: 50,
    max: 5000,
  });
  const sync = () => {
    perplexity.node.hidden = iterations.node.hidden = method.get() !== "tsne";
  };
  method.input.addEventListener("change", sync);
  sync();
  return [
    card("Data", data.node),
    card(
      "Projection",
      h(
        "div",
        { class: "stack" },
        h("div", { class: "form-grid" }, method.node, dims.node, color.node, maxPoints.node),
        h("div", { class: "form-grid two" }, perplexity.node, iterations.node),
      ),
    ),
    bar("Project", () => {
      const spec = {
        datasetId: data.ds.get(),
        method: method.get(),
        dims: Number(dims.get()),
        maxPoints: maxPoints.get() || 1000,
      };
      if (data.columns().length) spec.columns = data.columns();
      if (color.get()) spec.colorBy = color.get();
      if (method.get() === "tsne") {
        spec.perplexity = perplexity.get();
        spec.iterations = iterations.get();
      }
      return submitJob("embed", spec);
    }),
  ];
}

// ---------------------------------------------------------------- anomaly
async function anomaly(query) {
  const caps = await capabilities();
  const data = await dataStep(query);
  if (data.empty) return [data.node];
  const algos = caps.algorithms.unsupervised.filter((a) => a.tasks.includes("anomaly"));
  const sel = field("Detector", { type: "select", options: algos.map((a) => [a.id, a.name]) });
  const descr = h("p", { class: "muted" });
  const paramBox = h("div");
  let form;
  const top = field("Rows to explain", { type: "number", value: 25, min: 1, max: 100 });
  const truth = columnSelect("Known anomaly column (optional)", data.ds.meta(), {
    allowNone: true,
    noneLabel: "None, I do not have labels",
  });
  const drawParams = () => {
    const a = algos.find((x) => x.id === sel.get());
    descr.textContent = a.description;
    form = paramsForm(a.params);
    mount(paramBox, form.node);
  };
  sel.input.addEventListener("change", drawParams);
  drawParams();
  return [
    card("Data", data.node),
    card(
      "Detector",
      h(
        "div",
        { class: "stack" },
        sel.node,
        descr,
        paramBox,
        top.node,
        h(
          "p",
          { class: "hint" },
          "If you do have a column marking known anomalies, pick it and the result will report how well the detector recovered them. It is not used for training.",
        ),
        truth.node,
      ),
    ),
    bar("Score the rows", () => {
      const spec = {
        datasetId: data.ds.get(),
        algorithm: sel.get(),
        top: top.get() || 25,
        ...form.get(),
      };
      if (data.columns().length) spec.columns = data.columns();
      if (truth.get()) spec.truth = truth.get();
      return submitJob("anomaly", spec);
    }),
  ];
}

// ---------------------------------------------------------------- forecast
async function forecast(query) {
  const caps = await capabilities();
  const ds = await datasetPicker("Dataset", {
    value: query.dataset,
    filter: (d) => d.schema.some((c) => c.type === "numeric"),
  });
  if (ds.empty) return [noDataNotice()];
  const box = h("div", { class: "stack" });
  let value;
  let time;
  const horizon = field("Steps to forecast", { type: "number", value: 12, min: 1, max: 200 });
  const level = field("Interval level", {
    type: "select",
    value: "0.95",
    options: [
      ["0.8", "80%"],
      ["0.9", "90%"],
      ["0.95", "95%"],
    ],
  });
  const period = field("Seasonal period (optional)", {
    type: "number",
    min: 2,
    placeholder: "detected automatically",
    hint: "For example 12 for monthly data with a yearly cycle",
  });
  const picks = new Set();
  const methodBox = h("div", { class: "row wrap" });
  const drawMethods = () =>
    mount(
      methodBox,
      caps.forecastMethods.map((m) =>
        h(
          "button",
          {
            type: "button",
            class: `colchip ${picks.has(m) ? "sel" : ""}`,
            onclick: () => {
              if (picks.has(m)) picks.delete(m);
              else picks.add(m);
              drawMethods();
            },
          },
          m,
        ),
      ),
    );
  drawMethods();
  const draw = () => {
    value = columnSelect("Series to forecast", ds.meta(), { filter: (c) => c.type === "numeric" });
    time = columnSelect("Time column (optional)", ds.meta(), {
      allowNone: true,
      noneLabel: "Rows are already in time order",
      filter: (c) => c.type === "datetime" || c.type === "numeric",
    });
    mount(box, h("div", { class: "form-grid two" }, value.node, time.node));
  };
  ds.input.addEventListener("change", draw);
  draw();
  return [
    card("Series", h("div", { class: "stack" }, ds.node, box)),
    card(
      "Forecast",
      h(
        "div",
        { class: "stack" },
        h("div", { class: "form-grid" }, horizon.node, level.node, period.node),
        h("h4", null, "Methods to backtest"),
        h("p", { class: "hint" }, "Choose none to try them all and use the winner."),
        methodBox,
      ),
    ),
    bar("Forecast", () => {
      const spec = {
        datasetId: ds.get(),
        valueColumn: value.get(),
        horizon: horizon.get() || 12,
        level: Number(level.get()),
      };
      if (time.get()) spec.timeColumn = time.get();
      if (period.get()) spec.period = period.get();
      if (picks.size) spec.methods = [...picks];
      return submitJob("forecast", spec);
    }),
  ];
}

// ---------------------------------------------------------------- nlp
async function nlp() {
  const ds = await datasetPicker("Dataset with a text column", {
    filter: (d) => d.schema.some((c) => c.type === "text" || c.type === "categorical"),
  });
  if (ds.empty) return [noDataNotice()];
  const op = field("What to do", {
    type: "select",
    options: [
      ["classify", "Classify text into categories"],
      ["search", "Search the documents"],
      ["keyphrases", "Extract keyphrases"],
      ["embeddings", "Learn word vectors"],
      ["ngram", "N-gram language model"],
      ["bpe", "Byte-pair encoding"],
    ],
  });
  const box = h("div", { class: "stack" });
  const opts = h("div", { class: "stack" });
  let text;
  let label;
  const textual = (c) => c.type === "text" || c.type === "categorical";
  const draw = () => {
    text = columnSelect("Text column", ds.meta(), { filter: textual });
    label = columnSelect("Label column", ds.meta(), {
      filter: (c) => c.type === "categorical" || c.type === "boolean",
    });
    mount(
      box,
      h("div", { class: "form-grid two" }, text.node, op.get() === "classify" ? label.node : ""),
    );
  };
  const extras = {};
  const drawOp = () => {
    draw();
    for (const k of Object.keys(extras)) delete extras[k];
    const o = op.get();
    if (o === "search") {
      extras.queries = field("Queries, one per line", {
        type: "textarea",
        rows: 3,
        value: "great service\nslow delivery",
      });
      extras.k = field("Hits per query", { type: "number", value: 5, min: 1, max: 20 });
    }
    if (o === "embeddings") {
      extras.words = field("Find neighbours of these words", { value: "good, bad" });
      extras.dim = field("Vector size", { type: "number", value: 20, min: 4, max: 100 });
      extras.window = field("Context window", { type: "number", value: 3, min: 1, max: 8 });
    }
    if (o === "ngram") {
      extras.orders = field("Orders to compare", { value: "1, 2, 3" });
      extras.prefix = field("Show likely next words after", { value: "the" });
    }
    if (o === "bpe") {
      extras.vocabSize = field("Vocabulary size", {
        type: "number",
        value: 200,
        min: 50,
        max: 2000,
      });
      extras.sample = field("Encode this sample", { value: "great service" });
    }
    if (o === "classify") {
      extras.maxFeatures = field("Most features to keep", {
        type: "number",
        value: 2000,
        min: 50,
        max: 20000,
      });
      extras.ngrams = field("Include word pairs", { type: "checkbox", value: true });
    }
    mount(
      opts,
      Object.values(extras).map((f) => f.node),
    );
  };
  ds.input.addEventListener("change", drawOp);
  op.input.addEventListener("change", drawOp);
  drawOp();
  return [
    card("Data", h("div", { class: "stack" }, ds.node, op.node, box)),
    card("Options", opts),
    bar("Run", () => {
      const o = op.get();
      const spec = { op: o, datasetId: ds.get(), textColumn: text.get() };
      if (o === "classify") {
        spec.labelColumn = label.get();
        spec.maxFeatures = extras.maxFeatures.get();
        spec.ngrams = extras.ngrams.get() ? 2 : 1;
      }
      if (o === "search") {
        spec.queries = extras.queries
          .get()
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean);
        spec.k = extras.k.get() || 5;
        if (!spec.queries.length) {
          toast("Enter at least one query.", "err");
          return null;
        }
      }
      if (o === "embeddings") {
        spec.words = extras.words
          .get()
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        spec.dim = extras.dim.get();
        spec.window = extras.window.get();
      }
      if (o === "ngram") {
        spec.orders = extras.orders
          .get()
          .split(",")
          .map((x) => Number(x.trim()))
          .filter((x) => x >= 1 && x <= 5);
        spec.prefix = extras.prefix.get();
      }
      if (o === "bpe") {
        spec.vocabSize = extras.vocabSize.get();
        spec.sample = extras.sample.get();
      }
      return submitJob("nlp", spec);
    }),
  ];
}

// ---------------------------------------------------------------- reinforcement learning
async function rl() {
  const env = field("Environment", {
    type: "select",
    options: [
      ["gridworld", "Grid world: tabular Q-learning, SARSA and Dyna planning"],
      ["bandit", "Multi-armed bandit: compare exploration strategies"],
      ["cartpole", "CartPole: deep Q-network balancing a pole"],
    ],
  });
  const episodes = field("Episodes (pulls for a bandit)", {
    type: "number",
    value: 400,
    min: 10,
    max: 5000,
  });
  const opts = h("div", { class: "stack" });
  const f = {};
  const draw = () => {
    for (const k of Object.keys(f)) delete f[k];
    const e = env.get();
    if (e === "gridworld") {
      f.algorithm = field("Algorithm", {
        type: "select",
        options: [
          ["q-learning", "Q-learning"],
          ["sarsa", "SARSA"],
          ["expected-sarsa", "Expected SARSA"],
        ],
      });
      f.alpha = field("Learning rate", {
        type: "number",
        value: 0.2,
        min: 0.01,
        max: 1,
        step: 0.01,
      });
      f.gamma = field("Discount", {
        type: "number",
        value: 0.95,
        min: 0.1,
        max: 0.999,
        step: 0.01,
      });
      f.slip = field("Chance a move slips sideways", {
        type: "number",
        value: 0,
        min: 0,
        max: 0.5,
        step: 0.05,
      });
      f.stepCost = field("Cost of each step", { type: "number", value: -0.04, max: 0, step: 0.01 });
      f.planning = field("Planning steps per move (Dyna)", {
        type: "number",
        value: 0,
        min: 0,
        max: 50,
        hint: "Replays remembered transitions to learn faster from the same experience",
      });
      f.layout = field("Layout (optional)", {
        type: "textarea",
        rows: 4,
        value: "",
        placeholder: "S..#\n.#..\n...T\n#..G",
        hint: "S start, G goal, T trap, # wall. Rows must be the same length.",
      });
    } else if (e === "bandit") {
      f.arms = field("True arm payoff probabilities", {
        value: "0.2, 0.45, 0.6, 0.7",
        hint: "Comma separated, between 0 and 1",
      });
    } else {
      f.hint = {
        node: h(
          "p",
          { class: "muted" },
          "A small deep Q-network learns to balance the pole. With few episodes it will not solve the task; the learning curve is the point.",
        ),
        get: () => null,
      };
    }
    mount(
      opts,
      Object.values(f).map((x) => x.node),
    );
    episodes.input.value = e === "gridworld" ? 400 : e === "bandit" ? 1000 : 150;
  };
  env.input.addEventListener("change", draw);
  draw();
  return [
    card("Environment", h("div", { class: "stack" }, env.node, episodes.node)),
    card("Settings", opts),
    bar("Train the agent", () => {
      const e = env.get();
      const spec = {
        env: e,
        ...(e === "bandit"
          ? { steps: episodes.get() || 1000 }
          : { episodes: episodes.get() || 100 }),
      };
      if (e === "gridworld") {
        for (const k of ["algorithm", "alpha", "gamma", "slip", "stepCost", "planning"])
          spec[k] = f[k].get();
        if (f.layout.get().trim())
          spec.layout = f.layout
            .get()
            .trim()
            .split("\n")
            .map((x) => x.trim());
      }
      if (e === "bandit") {
        spec.arms = f.arms
          .get()
          .split(",")
          .map((x) => Number(x.trim()))
          .filter((x) => x >= 0 && x <= 1);
        if (spec.arms.length < 2) {
          toast("Give at least two arm probabilities between 0 and 1.", "err");
          return null;
        }
      }
      return submitJob("rl", spec);
    }),
  ];
}

// ---------------------------------------------------------------- playground
async function playground() {
  const caps = await capabilities();
  const gen = caps.generators.filter((g) => g.task === "classification");
  const dataset = field("Problem", {
    type: "select",
    options: ["moons", "circles", "spirals", "xor", "blobs"]
      .filter((k) => gen.some((g) => g.kind === k))
      .map((k) => [k, k]),
  });
  const n = field("Points", { type: "number", value: 300, min: 50, max: 2000 });
  const noise = field("Noise", { type: "number", value: 0.2, min: 0, max: 1, step: 0.05 });
  const hidden = field("Hidden layers (sizes)", {
    value: "8, 8",
    hint: "Comma separated, for example 8, 8. Use 2 or 3 and watch it fail on spirals.",
  });
  const activation = field("Activation", {
    type: "select",
    value: "tanh",
    options: caps.activations,
  });
  const optimizer = field("Optimiser", { type: "select", value: "adam", options: caps.optimizers });
  const schedule = field("Learning-rate schedule", {
    type: "select",
    value: "cosine",
    options: caps.schedules,
  });
  const lr = field("Learning rate", {
    type: "number",
    value: 0.03,
    min: 0.0001,
    max: 1,
    step: 0.005,
  });
  const epochs = field("Epochs", { type: "number", value: 150, min: 5, max: 400 });
  const l2 = field("Weight decay", { type: "number", value: 0, min: 0, max: 0.1, step: 0.001 });
  return [
    card("Problem", h("div", { class: "form-grid" }, dataset.node, n.node, noise.node)),
    card(
      "Network",
      h(
        "div",
        { class: "stack" },
        hidden.node,
        h(
          "div",
          { class: "form-grid" },
          activation.node,
          optimizer.node,
          schedule.node,
          lr.node,
          epochs.node,
          l2.node,
        ),
      ),
    ),
    bar("Train and watch", () => {
      const sizes = hidden
        .get()
        .split(",")
        .map((x) => Number(x.trim()))
        .filter((x) => Number.isInteger(x) && x > 0);
      if (!sizes.length) {
        toast("Give at least one hidden layer size.", "err");
        return null;
      }
      return submitJob("playground", {
        dataset: dataset.get(),
        n: n.get(),
        noise: noise.get(),
        hidden: sizes,
        activation: activation.get(),
        optimizer: optimizer.get(),
        schedule: schedule.get(),
        lr: lr.get(),
        epochs: epochs.get(),
        l2: l2.get(),
      });
    }),
  ];
}

// ---------------------------------------------------------------- language model
async function language() {
  const text = field("Text to learn from", {
    type: "textarea",
    rows: 8,
    value: "the cat sat on the mat. the dog sat on the log. ".repeat(10),
    hint: "At least a few hundred characters. A longer, more varied text gives a more interesting model.",
  });
  const prompt = field("Prompt for the samples", { value: "the " });
  const steps = field("Training steps", { type: "number", value: 300, min: 10, max: 3000 });
  const layers = field("Transformer layers", { type: "number", value: 2, min: 1, max: 4 });
  const dim = field("Width", { type: "number", value: 32, min: 8, max: 128 });
  const heads = field("Attention heads", { type: "number", value: 2, min: 1, max: 8 });
  const block = field("Context length", { type: "number", value: 32, min: 8, max: 128 });
  const lr = field("Learning rate", {
    type: "number",
    value: 0.003,
    min: 0.0001,
    max: 0.1,
    step: 0.0005,
  });
  const tok = field("Tokeniser", {
    type: "select",
    options: [
      ["char", "Characters"],
      ["bpe", "Byte-pair encoding"],
    ],
  });
  return [
    card("Training text", h("div", { class: "stack" }, text.node, prompt.node)),
    card(
      "Model",
      h(
        "div",
        { class: "form-grid" },
        steps.node,
        layers.node,
        dim.node,
        heads.node,
        block.node,
        lr.node,
        tok.node,
      ),
    ),
    bar("Train", () =>
      submitJob("train_lm", {
        text: text.get(),
        prompt: prompt.get(),
        config: {
          steps: steps.get(),
          layers: layers.get(),
          dim: dim.get(),
          heads: heads.get(),
          blockSize: block.get(),
          lr: lr.get(),
          tokenizer: tok.get(),
        },
      }),
    ),
  ];
}
