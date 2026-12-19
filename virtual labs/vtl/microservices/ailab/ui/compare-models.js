// Compare registered models side by side on the metrics recorded when each was trained.
import {
  h,
  get,
  mount,
  badge,
  callout,
  card,
  pageHead,
  table,
  empty,
  fmt,
  describeError,
} from "./kit.js";
import { modelList, metricFmt } from "./forms.js";
import { barChart } from "./charts.js";

const LOWER_IS_BETTER = new Set(["log_loss", "brier", "rmse", "mae", "medae", "mape", "smape"]);

export async function compareModelsPage({ query }) {
  const models = await modelList(true);
  const picked = new Set(
    (query.names || "").split(",").filter((n) => models.some((m) => m.name === n)),
  );
  const page = h("div", { class: "page stack" });
  const chooser = h("div");
  const out = h("div");
  const tasks = () => new Set(models.filter((m) => picked.has(m.name)).map((m) => m.task));

  const drawChooser = () =>
    mount(
      chooser,
      card(
        "Models",
        models.length
          ? table(
              [
                {
                  label: "",
                  sortable: false,
                  render: (m) =>
                    h("input", {
                      type: "checkbox",
                      checked: picked.has(m.name),
                      onchange: (e) => {
                        if (e.target.checked) picked.add(m.name);
                        else picked.delete(m.name);
                        drawChooser();
                        drawResult();
                      },
                    }),
                },
                {
                  label: "Model",
                  render: (m) =>
                    h(
                      "a",
                      { href: `#/models/${encodeURIComponent(m.name)}` },
                      h("b", null, m.name),
                    ),
                  key: "name",
                },
                { label: "Task", key: "task" },
                { label: "Algorithm", key: "algorithm" },
                { label: "Latest", render: (m) => `v${m.latest}` },
                {
                  label: "Production",
                  render: (m) => (m.production ? badge(`v${m.production}`, "up") : ""),
                },
              ],
              models,
              { dense: true },
            )
          : empty("No registered models", "Train a model and give it a name first."),
        { flat: models.length > 0 },
      ),
    );

  async function drawResult() {
    const chosen = models.filter((m) => picked.has(m.name));
    if (chosen.length < 2) {
      mount(out, callout("", "Tick two or more models to compare them."));
      return;
    }
    if (tasks().size > 1) {
      mount(
        out,
        callout(
          "warn",
          "These models solve different tasks, so their metrics cannot be compared. Choose models with the same task.",
        ),
      );
      return;
    }
    mount(out, h("p", { class: "muted" }, "Reading the models…"));
    try {
      const details = await Promise.all(
        chosen.map((m) => get(`/models/${encodeURIComponent(m.name)}`)),
      );
      const datasetIds = new Set(
        details.map((d) => d.versions[d.versions.length - 1].datasetId).filter(Boolean),
      );
      const metricNames = [...new Set(chosen.flatMap((m) => Object.keys(m.metrics || {})))].filter(
        (k) => chosen.every((m) => typeof m.metrics?.[k] === "number"),
      );
      const headline =
        chosen[0].task === "regression"
          ? ["r2", "rmse", "mae"]
          : ["f1_macro", "accuracy", "roc_auc", "log_loss"];
      const order = [
        ...headline.filter((k) => metricNames.includes(k)),
        ...metricNames.filter((k) => !headline.includes(k)),
      ];
      mount(
        out,
        h(
          "div",
          { class: "stack" },
          datasetIds.size > 1
            ? callout(
                "warn",
                h("b", null, "Different training data. "),
                "These models were trained on different datasets, so part of any difference comes from the data, not the algorithm.",
              )
            : callout("good", "All of these models were trained on the same dataset."),
          card(
            "Scores",
            table(
              [
                { label: "Metric", render: (k) => h("b", null, k) },
                ...chosen.map((m) => ({
                  label: m.name,
                  render: (k) => {
                    const best = bestOf(k, chosen);
                    return h(
                      "span",
                      { class: m.metrics[k] === best ? "ok" : "" },
                      metricFmt(m.metrics[k]),
                    );
                  },
                })),
              ],
              order,
              { dense: true },
            ),
            { flat: true },
          ),
          h(
            "div",
            { class: "cols c2" },
            order.slice(0, 4).map((k) =>
              card(
                k,
                h(
                  "div",
                  { class: "stack" },
                  barChart({
                    items: chosen.map((m) => ({
                      label: m.name,
                      value: m.metrics[k],
                      color: m.metrics[k] === bestOf(k, chosen) ? undefined : "#b9b3a4",
                    })),
                    format: metricFmt,
                  }),
                  h(
                    "p",
                    { class: "hint" },
                    LOWER_IS_BETTER.has(k) ? "Lower is better." : "Higher is better.",
                  ),
                ),
              ),
            ),
          ),
          card(
            "Versions and settings",
            table(
              [
                { label: "Model", render: (d) => h("b", null, d.name) },
                { label: "Algorithm", render: (d) => d.versions[d.versions.length - 1].algorithm },
                { label: "Versions", render: (d) => d.versions.length },
                {
                  label: "Settings of the latest",
                  render: (d) =>
                    h(
                      "code",
                      { class: "small" },
                      JSON.stringify(d.versions[d.versions.length - 1].params || {}),
                    ),
                },
              ],
              details,
              { dense: true },
            ),
            { flat: true },
          ),
        ),
      );
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  }

  const bestOf = (key, list) =>
    (LOWER_IS_BETTER.has(key) ? Math.min : Math.max)(...list.map((m) => m.metrics[key]));

  page.append(
    pageHead(
      "Compare models",
      "Line up registered models on the metrics from their held-out test sets.",
      [h("a", { class: "btn", href: "#/models" }, "All models")],
    ),
    chooser,
    out,
  );
  drawChooser();
  await drawResult();
  void fmt;
  return page;
}
