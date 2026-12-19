// Algorithm browser: every algorithm the service offers, straight from its capabilities, with its settings
// and a one-click comparison on one of your own datasets.
import {
  h,
  mount,
  field,
  badge,
  callout,
  card,
  pageHead,
  table,
  empty,
  tabs,
  kv,
  toast,
} from "./kit.js";
import { capabilities, datasetPicker, columnSelect, submitJob, noDataNotice } from "./forms.js";

const FAMILY_LABEL = {
  linear: "Linear models",
  tree: "Trees",
  ensemble: "Ensembles",
  neighbours: "Nearest neighbours",
  bayes: "Probabilistic",
  kernel: "Kernel methods",
  neural: "Neural networks",
  baseline: "Baselines",
  clustering: "Clustering",
  density: "Density estimation",
  reduction: "Dimension reduction",
  anomaly: "Anomaly detection",
};

const rangeText = (p) =>
  p.type === "enum" ? p.choices.join(" | ") : p.min !== undefined ? `${p.min} to ${p.max}` : p.type;
const defaultText = (p) =>
  Array.isArray(p.default)
    ? `[${p.default.join(", ")}]`
    : p.default === null || p.default === undefined
      ? "none"
      : String(p.default);

export async function algorithmsPage() {
  const caps = await capabilities();
  const sup = caps.algorithms.supervised;
  const unsup = caps.algorithms.unsupervised;
  const page = h("div", { class: "page stack" });
  const body = h("div");
  const state = {
    group: "supervised",
    task: "all",
    family: "all",
    text: "",
    picks: new Set(["dummy", "logistic", "tree", "forest"]),
  };

  const draw = () => {
    const list = state.group === "supervised" ? sup : unsup;
    const tasks = [...new Set(list.flatMap((a) => a.tasks))];
    const families = [...new Set(list.map((a) => a.family))];
    const search = field("Search", {
      type: "search",
      value: state.text,
      placeholder: "Name or description",
    });
    search.input.addEventListener("input", () => {
      state.text = search.get();
      drawList();
    });
    const task = field("Task", {
      type: "select",
      value: state.task,
      options: [["all", "Any"], ...tasks],
    });
    task.input.addEventListener("change", () => {
      state.task = task.get();
      drawList();
    });
    const family = field("Family", {
      type: "select",
      value: state.family,
      options: [["all", "Any"], ...families.map((f) => [f, FAMILY_LABEL[f] || f])],
    });
    family.input.addEventListener("change", () => {
      state.family = family.get();
      drawList();
    });
    const listBox = h("div", { class: "stack" });
    const drawList = () => {
      const q = state.text.trim().toLowerCase();
      const rows = list.filter(
        (a) =>
          (state.task === "all" || a.tasks.includes(state.task)) &&
          (state.family === "all" || a.family === state.family) &&
          (!q || `${a.id} ${a.name} ${a.description}`.toLowerCase().includes(q)),
      );
      mount(
        listBox,
        rows.length ? rows.map(algorithmCard) : empty("No algorithm matches", "Clear a filter."),
      );
    };
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        tabs(
          [
            ["supervised", `Supervised (${sup.length})`],
            ["unsupervised", `Unsupervised (${unsup.length})`],
          ],
          state.group,
          (k) => {
            state.group = k;
            state.task = "all";
            state.family = "all";
            draw();
          },
        ),
        h("div", { class: "filters" }, search.node, task.node, family.node),
        state.group === "supervised" ? compareCard() : null,
        listBox,
      ),
    );
    drawList();
  };

  function algorithmCard(a) {
    const params = Object.entries(a.params || {});
    const picked = state.picks.has(a.id);
    return h(
      "section",
      { class: "card" },
      h(
        "div",
        { class: "card-h" },
        h("h3", null, a.name),
        badge(FAMILY_LABEL[a.family] || a.family),
        ...a.tasks.map((t) => badge(t, "info")),
        h("code", { class: "small muted" }, a.id),
        state.group === "supervised"
          ? h(
              "label",
              { class: "check" },
              h("input", {
                type: "checkbox",
                checked: picked,
                onchange: (e) => {
                  if (e.target.checked) state.picks.add(a.id);
                  else state.picks.delete(a.id);
                  drawPicks();
                },
              }),
              "compare",
            )
          : null,
      ),
      h(
        "div",
        { class: "card-b stack" },
        h("p", null, a.description),
        params.length
          ? h(
              "details",
              null,
              h("summary", null, `${params.length} setting${params.length === 1 ? "" : "s"}`),
              table(
                [
                  { label: "Setting", render: ([k]) => h("code", null, k) },
                  { label: "Type", render: ([, p]) => p.type },
                  { label: "Default", render: ([, p]) => h("code", null, defaultText(p)) },
                  { label: "Allowed", render: ([, p]) => rangeText(p) },
                  { label: "What it does", render: ([, p]) => p.description || "" },
                ],
                params,
                { dense: true },
              ),
            )
          : h("p", { class: "hint" }, "No settings."),
        a.searchSpace
          ? h("p", { class: "hint" }, `Tuned over: ${Object.keys(a.searchSpace).join(", ")}.`)
          : null,
      ),
    );
  }

  const picksBox = h("div", { class: "row wrap" });
  const drawPicks = () =>
    mount(
      picksBox,
      state.picks.size
        ? [...state.picks].map((id) => h("span", { class: "colchip sel" }, id))
        : h("span", { class: "muted" }, 'Tick "compare" on the algorithms below.'),
    );

  function compareCard() {
    drawPicks();
    const holder = h("div");
    datasetPicker("Dataset", {}).then((ds) => {
      if (ds.empty) {
        mount(holder, noDataNotice());
        return;
      }
      let target;
      const targetBox = h("div");
      const drawTarget = () => {
        target = columnSelect("Target column", ds.meta(), { value: ds.meta().target || undefined });
        mount(targetBox, target.node);
      };
      ds.input.addEventListener("change", drawTarget);
      drawTarget();
      mount(
        holder,
        h(
          "div",
          { class: "stack" },
          h("div", { class: "form-grid two" }, ds.node, targetBox),
          h(
            "div",
            { class: "btn-row" },
            h(
              "button",
              {
                class: "btn primary",
                type: "button",
                onclick: () => {
                  if (!state.picks.size) {
                    toast("Tick at least one algorithm to compare.", "err");
                    return;
                  }
                  submitJob("cv", {
                    datasetId: ds.get(),
                    target: target.get(),
                    algorithms: [...state.picks],
                    k: 5,
                    repeats: 1,
                  });
                },
              },
              "Compare these on my data",
            ),
          ),
        ),
      );
    });
    return card(
      "Which one works best on your data?",
      h(
        "div",
        { class: "stack" },
        h(
          "p",
          { class: "muted" },
          "There is no best algorithm in general. Pick a few below and run a cross-validated comparison on one of your datasets; the result says which differences are real.",
        ),
        picksBox,
        holder,
      ),
    );
  }

  page.append(
    pageHead(
      "Algorithms",
      "Everything the service can train, with every setting. Read from the live service, so this list is always what a job will accept.",
    ),
    body,
  );
  draw();
  void kv;
  return page;
}
