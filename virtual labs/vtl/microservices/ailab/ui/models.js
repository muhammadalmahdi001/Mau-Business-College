// Model registry and serving: versions and stages, live prediction from a schema-driven form, monitoring, routing, model card, lineage.
import {
  h,
  svg,
  get,
  post,
  put,
  patch,
  del,
  api,
  mount,
  field,
  badge,
  callout,
  table,
  fmt,
  card,
  stat,
  pageHead,
  empty,
  tabs,
  kv,
  attempt,
  describeError,
  confirmDialog,
  promptDialog,
  dialog,
  download,
  toast,
  barList,
  segmented,
  copyText,
} from "./kit.js";
import { barChart, lineChart, colorOf, PALETTE } from "./charts.js";
import { metricFmt, modelList, invalidateCatalogues, duration } from "./forms.js";
import { scoreCsvCard } from "./score-csv.js";
import { modelUsageTab } from "./model-usage.js";

const STAGE_KIND = { production: "up", staging: "info", archived: "warn", none: "" };
const stageBadge = (s) => badge(s || "none", STAGE_KIND[s || "none"]);

// ---------------------------------------------------------------- list
export async function modelsPage() {
  const page = h("div", { class: "page stack" });
  const body = h("div");
  const draw = async () => {
    const list = await modelList(true);
    mount(
      body,
      card(
        null,
        table(
          [
            {
              label: "Model",
              render: (m) =>
                h("a", { href: `#/models/${encodeURIComponent(m.name)}` }, h("b", null, m.name)),
              key: "name",
            },
            { label: "Task", key: "task" },
            { label: "Algorithm", key: "algorithm" },
            {
              label: "Versions",
              render: (m) => `${m.versions} (latest v${m.latest})`,
              key: "versions",
            },
            {
              label: "Production",
              render: (m) => (m.production ? badge(`v${m.production}`, "up") : badge("none")),
              sortable: false,
            },
            {
              label: "Staging",
              render: (m) => (m.staging ? badge(`v${m.staging}`, "info") : ""),
              sortable: false,
            },
            {
              label: "Score",
              render: (m) => {
                const k = m.task === "regression" ? "r2" : "f1_macro";
                return m.metrics?.[k] === undefined ? "" : `${k} ${metricFmt(m.metrics[k])}`;
              },
              sortable: false,
            },
            { label: "Updated", render: (m) => fmt.ago(m.updatedAt), key: "updatedAt" },
          ],
          list,
          {
            empty: empty(
              "No registered models",
              'Train a model and give it a name in "Register the model as". Models are versioned: training under the same name adds a version.',
            ),
          },
        ),
        { flat: true },
      ),
    );
  };
  await draw();
  const file = h("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
    onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      let doc;
      try {
        doc = JSON.parse(await f.text());
      } catch {
        toast("That file is not valid JSON.", "err");
        return;
      }
      const name = await promptDialog("Import model", {
        label: "Name to register it under (optional)",
        value: "",
      });
      if (name === null) return;
      if (
        await attempt(
          () =>
            post("/models/import", {
              document: doc,
              ...(name.trim() ? { name: name.trim() } : {}),
            }),
          { ok: "Model imported" },
        )
      ) {
        invalidateCatalogues();
        draw();
      }
    },
  });
  page.append(
    pageHead(
      "Models",
      "Everything you registered. Each name holds versions; stages say which one serves.",
      [
        file,
        h(
          "button",
          { class: "btn", type: "button", onclick: () => file.click() },
          "Import an exported model",
        ),
        h("a", { class: "btn primary", href: "#/train/train" }, "Train a model"),
      ],
    ),
    body,
  );
  return page;
}

// ---------------------------------------------------------------- one model
export async function modelPage({ name, query }) {
  let model = await get(`/models/${encodeURIComponent(name)}`);
  const page = h("div", { class: "page stack" });
  const body = h("div");
  const head = h("div");
  let tab = query.tab || "versions";
  const latest = () => model.versions[model.versions.length - 1];
  const servingVersion = () => model.versions.find((v) => v.stage === "production") || latest();

  const drawHead = () =>
    mount(
      head,
      pageHead(
        model.name,
        h(
          "span",
          null,
          badge(model.task, "info"),
          " ",
          latest().algorithm,
          ` · ${model.versions.length} version${model.versions.length === 1 ? "" : "s"}`,
        ),
        [
          h("a", { class: "btn", href: "#/models" }, "All models"),
          h("button", { class: "btn", type: "button", onclick: exportModel }, "Export"),
          h("button", { class: "btn danger", type: "button", onclick: remove }, "Delete"),
        ],
      ),
    );

  async function reload() {
    model = await get(`/models/${encodeURIComponent(name)}`);
    invalidateCatalogues();
    drawHead();
    draw();
  }
  async function exportModel() {
    const res = await attempt(() =>
      api(`/models/${encodeURIComponent(name)}/export`, { raw: true }),
    );
    if (res) download(`${name}.model.json`, await res.blob(), "application/json");
  }
  async function remove() {
    if (
      !(await confirmDialog(
        "Delete model",
        `Delete "${name}" with all ${model.versions.length} versions, its routing and request log?`,
        { confirmLabel: "Delete", danger: true },
      ))
    )
      return;
    if (
      (await attempt(() => del(`/models/${encodeURIComponent(name)}`), { ok: "Model deleted" })) !==
      undefined
    ) {
      invalidateCatalogues();
      location.hash = "#/models";
    }
  }

  const bar = tabs(
    [
      ["versions", "Versions"],
      ["serve", "Try it"],
      ["monitor", "Monitoring"],
      ["usage", "Usage"],
      ["routing", "Routing"],
      ["card", "Model card"],
      ["lineage", "Lineage"],
    ],
    tab,
    (k) => {
      tab = k;
      draw();
    },
  );
  const draw = () =>
    ({
      versions,
      serve,
      monitor,
      usage: () => modelUsageTab(name, model, body),
      routing,
      card: modelCard,
      lineage,
    })[tab]();

  // -------- versions
  function versions() {
    const pick = { a: null, b: null };
    const out = h("div");
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        card(
          null,
          table(
            [
              {
                label: "Version",
                render: (v) => h("b", null, `v${model.versions.indexOf(v) + 1}`),
              },
              { label: "Stage", render: (v) => stageBadge(v.stage) },
              { label: "Algorithm", key: "algorithm" },
              {
                label: "Score",
                render: (v) => {
                  const k = v.task === "regression" ? "r2" : "f1_macro";
                  return v.metrics?.[k] === undefined ? "" : `${k} ${metricFmt(v.metrics[k])}`;
                },
              },
              { label: "Created", render: (v) => fmt.ago(v.createdAt) },
              { label: "Notes", render: (v) => h("span", { class: "small muted" }, v.notes) },
              {
                label: "",
                class: "right nowrap",
                render: (v) =>
                  h(
                    "div",
                    { class: "btn-row", style: { justifyContent: "flex-end" } },
                    h(
                      "select",
                      {
                        class: "btn sm",
                        style: { width: "auto" },
                        "aria-label": "Move to stage",
                        onchange: (e) => {
                          const s = e.target.value;
                          e.target.value = "";
                          if (s) transition(model.versions.indexOf(v) + 1, s);
                        },
                      },
                      h("option", { value: "" }, "Move to…"),
                      ["staging", "production", "archived", "none"]
                        .filter((s) => s !== (v.stage || "none"))
                        .map((s) => h("option", { value: s }, s)),
                    ),
                    h(
                      "button",
                      {
                        class: "btn sm",
                        type: "button",
                        onclick: () => annotate(model.versions.indexOf(v) + 1, v),
                      },
                      "Notes",
                    ),
                  ),
              },
            ],
            model.versions,
            { dense: true },
          ),
          { flat: true },
        ),
        model.versions.length > 1
          ? card(
              "Compare two versions",
              h(
                "div",
                { class: "stack" },
                h(
                  "div",
                  { class: "form-grid two" },
                  ...(() => {
                    const opts = model.versions.map((_, i) => [String(i + 1), `v${i + 1}`]);
                    const a = field("Version A", { type: "select", options: opts, value: "1" });
                    const b = field("Version B", {
                      type: "select",
                      options: opts,
                      value: String(model.versions.length),
                    });
                    pick.a = a;
                    pick.b = b;
                    return [a.node, b.node];
                  })(),
                ),
                h(
                  "div",
                  { class: "btn-row" },
                  h(
                    "button",
                    { class: "btn", type: "button", onclick: () => compare(pick, out) },
                    "Compare",
                  ),
                ),
                out,
              ),
            )
          : null,
        card(
          "Stage history",
          table(
            [
              { label: "When", render: (e) => fmt.time(e.at) },
              { label: "Version", key: "v" },
              { label: "To", render: (e) => stageBadge(e.stage) },
              { label: "By", key: "by" },
              { label: "Why", key: "reason" },
            ],
            model.versions
              .flatMap((v, i) => (v.history || []).map((e) => ({ ...e, v: `v${i + 1}` })))
              .sort((a, b) => (a.at < b.at ? 1 : -1)),
            { dense: true },
          ),
          { flat: true },
        ),
      ),
    );
  }

  async function transition(v, stage) {
    const reason = await promptDialog(`Move v${v} to ${stage}`, {
      label: "Reason (kept in the history)",
      confirmLabel: "Move",
    });
    if (reason === null) return;
    if (
      await attempt(
        () => post(`/models/${encodeURIComponent(name)}/versions/${v}/stage`, { stage, reason }),
        { ok: `v${v} is now ${stage}` },
      )
    )
      reload();
  }

  async function annotate(v, rec) {
    const notes = field("Notes", { type: "textarea", rows: 3, value: rec.notes });
    const tags = field("Tags", { value: (rec.tags || []).join(", ") });
    dialog({
      title: `Notes for v${v}`,
      content: h("div", { class: "form-stack" }, notes.node, tags.node),
      buttons: [
        { label: "Cancel" },
        {
          label: "Save",
          kind: "primary",
          onClick: async () => {
            const r = await attempt(
              () =>
                patch(`/models/${encodeURIComponent(name)}/versions/${v}`, {
                  notes: notes.get(),
                  tags: tags
                    .get()
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                }),
              { ok: "Saved" },
            );
            if (!r) return false;
            reload();
          },
        },
      ],
    });
  }

  async function compare(pick, out) {
    mount(out, h("p", { class: "muted" }, "Comparing…"));
    try {
      const c = await get(
        `/models/${encodeURIComponent(name)}/compare?a=${pick.a.get()}&b=${pick.b.get()}`,
      );
      mount(
        out,
        h(
          "div",
          { class: "stack" },
          callout(
            c.sameDataset ? "" : "warn",
            c.sameDataset
              ? "Both versions were trained on the same dataset, so the metrics are directly comparable."
              : "These versions were trained on different datasets. Differences may come from the data, not the model.",
          ),
          table(
            [
              { label: "Metric", key: "metric" },
              { label: `v${c.versions[0]}`, render: (m) => metricFmt(m.a) },
              { label: `v${c.versions[1]}`, render: (m) => metricFmt(m.b) },
              {
                label: "Change",
                render: (m) =>
                  h(
                    "span",
                    { class: m.delta > 0 ? "ok" : m.delta < 0 ? "bad" : "" },
                    `${m.delta > 0 ? "+" : ""}${metricFmt(m.delta)}`,
                  ),
              },
            ],
            c.metrics,
            { dense: true },
          ),
          c.params.length
            ? table(
                [
                  { label: "Setting", key: "param" },
                  { label: `v${c.versions[0]}`, render: (p) => String(p.a) },
                  { label: `v${c.versions[1]}`, render: (p) => String(p.b) },
                ],
                c.params,
                { dense: true },
              )
            : h("p", { class: "muted" }, "Same algorithm settings."),
        ),
      );
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  }

  // -------- try it
  async function serve() {
    mount(body, h("p", { class: "muted" }, "Reading the model schema…"));
    let schema;
    try {
      schema = await get(`/models/${encodeURIComponent(name)}/schema`);
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
      return;
    }
    const controls = {};
    const grid = h("div", { class: "params" });
    for (const inp of schema.inputs) {
      let f;
      if (inp.kind === "numeric")
        f = field(inp.name, {
          type: "number",
          step: "any",
          value: schema.example?.[inp.name] ?? "",
          hint: inp.trainingRange
            ? `Seen in training: ${metricFmt(inp.trainingRange[0])} to ${metricFmt(inp.trainingRange[1])}`
            : "",
        });
      else if (inp.kind === "boolean")
        f = field(inp.name, {
          type: "select",
          value: String(schema.example?.[inp.name] ?? "false"),
          options: ["true", "false"],
        });
      else
        f = field(inp.name, {
          type: inp.values?.length ? "select" : "text",
          value: schema.example?.[inp.name] ?? "",
          options: inp.values || [],
          hint: inp.values?.length ? "" : "Text or category",
        });
      controls[inp.name] = { f, inp };
      grid.append(f.node);
    }
    const explainOn = field("Explain the prediction", {
      type: "checkbox",
      hint: "Shapley estimate of what drove it",
    });
    const version = field("Which version", {
      type: "select",
      options: [
        ["", "Whatever routing says (production by default)"],
        ...model.versions.map((v, i) => [String(i + 1), `v${i + 1} (${v.stage || "none"})`]),
      ],
    });
    const out = h("div");
    const record = () =>
      Object.fromEntries(
        Object.entries(controls).map(([k, { f, inp }]) => {
          const v = f.get();
          return [
            k,
            inp.kind === "numeric"
              ? v === null
                ? null
                : v
              : inp.kind === "boolean"
                ? v === "true"
                : v === ""
                  ? null
                  : v,
          ];
        }),
      );
    const jsonMode = h("textarea", {
      rows: 6,
      class: "mono",
      placeholder: '[{"x1": 0.4, "x2": 0.1}, {"x1": -1, "x2": 0.8}]',
    });
    const jsonOut = h("div");
    mount(
      body,
      h(
        "div",
        { class: "split", style: { gridTemplateColumns: "1fr 1fr" } },
        h(
          "div",
          { class: "stack" },
          card(
            "One record",
            h(
              "div",
              { class: "stack" },
              grid,
              h("div", { class: "form-grid two" }, version.node, explainOn.node),
              h(
                "div",
                { class: "btn-row" },
                h(
                  "button",
                  {
                    class: "btn primary",
                    type: "button",
                    onclick: () =>
                      predict([record()], out, { version, explain: explainOn.get() }, schema),
                  },
                  "Predict",
                ),
                h(
                  "button",
                  {
                    class: "btn",
                    type: "button",
                    onclick: () => {
                      for (const [k, { f }] of Object.entries(controls))
                        f.set(schema.example?.[k] ?? "");
                    },
                  },
                  "Reset to the typical row",
                ),
              ),
            ),
          ),
          scoreCsvCard({ name, schema: { ...schema, task: model.task }, versions: model.versions }),
          card(
            "Many records as JSON",
            h(
              "div",
              { class: "stack" },
              jsonMode,
              h(
                "div",
                { class: "btn-row" },
                h(
                  "button",
                  {
                    class: "btn",
                    type: "button",
                    onclick: () => {
                      let recs;
                      try {
                        recs = JSON.parse(jsonMode.value);
                      } catch {
                        toast("That is not valid JSON.", "err");
                        return;
                      }
                      predict(
                        Array.isArray(recs) ? recs : [recs],
                        jsonOut,
                        { version, explain: false },
                        schema,
                      );
                    },
                  },
                  "Predict all",
                ),
              ),
              jsonOut,
            ),
          ),
        ),
        h(
          "div",
          { class: "stack" },
          out,
          card(
            "Call it from code",
            h(
              "div",
              { class: "stack" },
              h(
                "pre",
                { class: "code" },
                `POST /api/v1/ailab/models/${name}/predict\nAuthorization: Bearer <token>\nContent-Type: application/json\n\n${JSON.stringify({ records: [schema.example] }, null, 2)}`,
              ),
              h(
                "button",
                {
                  class: "btn sm",
                  type: "button",
                  onclick: () => copyText(JSON.stringify({ records: [schema.example] }, null, 2)),
                },
                "Copy the example body",
              ),
            ),
          ),
        ),
      ),
    );
  }

  async function predict(records, out, { version, explain }, schema) {
    mount(out, h("p", { class: "muted" }, "Predicting…"));
    try {
      const body = { records, explain };
      if (version.get()) body.version = Number(version.get());
      const r = await post(`/models/${encodeURIComponent(name)}/predict`, body);
      mount(out, predictionView(r, records, schema));
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  }

  function predictionView(r, records, schema) {
    const reg = r.task === "regression";
    const wrap = h(
      "div",
      { class: "stack" },
      callout(
        "",
        h("b", null, `${r.model.name} v${r.model.version}`),
        ` (${r.model.stage || "no stage"}), served through the ${r.route} route.`,
      ),
      ...(r.warnings || []).map((w) =>
        callout("warn", typeof w === "string" ? w : w.message || JSON.stringify(w)),
      ),
    );
    r.predictions.forEach((p, i) => {
      const exp = r.explanations?.[i];
      wrap.append(
        card(
          records.length > 1 ? `Record ${i + 1}` : "Prediction",
          h(
            "div",
            { class: "stack" },
            reg
              ? h(
                  "div",
                  null,
                  h("div", { style: { fontSize: "30px", fontWeight: 600 } }, metricFmt(p.value)),
                  p.interval
                    ? h(
                        "div",
                        { class: "muted" },
                        `${Math.round((p.coverage || 0.9) * 100)}% interval: ${metricFmt(p.interval[0])} to ${metricFmt(p.interval[1])}`,
                      )
                    : null,
                )
              : h(
                  "div",
                  null,
                  h("div", { style: { fontSize: "30px", fontWeight: 600 } }, String(p.label)),
                  h(
                    "div",
                    { class: "muted" },
                    `${(Math.min(1, p.confidence) * 100).toFixed(1)}% confident`,
                  ),
                ),
            !reg && p.probabilities
              ? barChart({
                  items: Object.entries(p.probabilities).map(([k, v]) => ({
                    label: k,
                    value: Math.min(1, v) * 100,
                    color: k === String(p.label) ? undefined : "#b9b3a4",
                  })),
                  format: (v) => `${v.toFixed(1)}%`,
                })
              : null,
            exp
              ? h(
                  "div",
                  null,
                  h("h4", null, "What drove it"),
                  barChart({
                    items: exp.top.map((x) => ({
                      label: `${x.feature} = ${typeof x.value === "number" ? Number(x.value.toFixed(3)) : x.value}`,
                      value: x.contribution,
                      color: x.contribution >= 0 ? PALETTE[1] : PALETTE[4],
                    })),
                    format: metricFmt,
                  }),
                  h("p", { class: "hint" }, exp.method),
                )
              : null,
          ),
        ),
      );
    });
    if (!reg) wrap.append(feedbackCard(r, records, schema));
    return wrap;
  }

  function feedbackCard(r, records, schema) {
    const actual = field("What the true labels turned out to be", {
      placeholder: `one per record, comma separated, from: ${(schema.classes || []).join(", ")}`,
    });
    const msg = h("div");
    return card(
      "Tell the monitor what really happened",
      h(
        "div",
        { class: "stack" },
        h(
          "p",
          { class: "hint" },
          "Feeding back true outcomes lets the Monitoring tab track live accuracy.",
        ),
        actual.node,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn",
              type: "button",
              onclick: async () => {
                const labels = actual
                  .get()
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean);
                if (labels.length !== records.length) {
                  toast(
                    `Give exactly ${records.length} label${records.length === 1 ? "" : "s"}.`,
                    "err",
                  );
                  return;
                }
                const res = await attempt(
                  () =>
                    post(`/models/${encodeURIComponent(name)}/feedback`, {
                      requestId: r.requestId,
                      actual: labels,
                    }),
                  { ok: "Feedback recorded" },
                );
                if (res)
                  mount(
                    msg,
                    callout(
                      "good",
                      `Live accuracy so far: ${res.live?.accuracy === undefined ? "not enough data" : `${(res.live.accuracy * 100).toFixed(1)}%`} on ${res.live?.labelled ?? 0} labelled rows.`,
                    ),
                  );
              },
            },
            "Send feedback",
          ),
        ),
        msg,
      ),
    );
  }

  // -------- monitoring
  async function monitor() {
    mount(body, h("p", { class: "muted" }, "Reading live statistics…"));
    try {
      const [m, log] = await Promise.all([
        get(`/models/${encodeURIComponent(name)}/monitor`),
        get(`/models/${encodeURIComponent(name)}/log?limit=30`),
      ]);
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          m.alerts.length
            ? m.alerts.map((a) =>
                callout(
                  a.level === "critical" || a.level === "error" ? "bad" : "warn",
                  h("b", null, `${a.code || a.type || "alert"}. `),
                  a.message || JSON.stringify(a),
                ),
              )
            : callout("good", "No alerts. Latency, errors and drift are within limits."),
          h(
            "div",
            { class: "cols c3" },
            stat(fmt.num(m.totals.requests), "requests served"),
            stat(fmt.num(m.totals.rows), "rows predicted"),
            stat(m.totals.errors, "errors", m.totals.errors ? "bad" : ""),
          ),
          card(
            "By version",
            table(
              [
                { label: "Version", render: (v) => h("b", null, `v${v.version}`) },
                { label: "Requests", key: "requests" },
                { label: "Error rate", render: (v) => `${(v.errorRate * 100).toFixed(1)}%` },
                {
                  label: "Latency p50 / p95 / p99",
                  render: (v) =>
                    v.latencyMs
                      ? `${v.latencyMs.p50.toFixed(0)} / ${v.latencyMs.p95.toFixed(0)} / ${v.latencyMs.p99.toFixed(0)} ms`
                      : "–",
                },
                {
                  label: "Live accuracy",
                  render: (v) =>
                    v.live?.labelled
                      ? `${(v.live.accuracy * 100).toFixed(1)}% on ${v.live.labelled} rows`
                      : h("span", { class: "muted" }, "no feedback yet"),
                },
                {
                  label: "Input drift",
                  render: (v) =>
                    v.drift?.ready
                      ? badge(
                          v.drift.verdict || "checked",
                          v.drift.verdict === "stable" ? "up" : "warn",
                        )
                      : h(
                          "span",
                          { class: "muted small" },
                          `needs ${v.drift?.need ?? 50} rows, has ${v.drift?.rows ?? 0}`,
                        ),
                },
              ],
              m.versions,
              { dense: true },
            ),
            { flat: true },
          ),
          card(
            "Recent requests",
            table(
              [
                { label: "When", render: (e) => fmt.time(new Date(e.ts).toISOString()) },
                { label: "Version", render: (e) => `v${e.version}` },
                {
                  label: "Route",
                  render: (e) => badge(e.role, e.role === "primary" ? "" : "info"),
                },
                { label: "Rows", key: "n" },
                { label: "Took", render: (e) => `${e.ms.toFixed(0)} ms` },
                {
                  label: "Outputs",
                  render: (e) =>
                    h(
                      "span",
                      { class: "small mono" },
                      e.predictions
                        .slice(0, 4)
                        .map((p) =>
                          p.label !== undefined
                            ? `${p.label} ${Math.round(Math.min(1, p.confidence) * 100)}%`
                            : metricFmt(p.value),
                        )
                        .join(", ") + (e.predictions.length > 4 ? " …" : ""),
                    ),
                },
              ],
              log.entries,
              { dense: true, empty: empty("No requests yet", "Use the Try it tab to send some.") },
            ),
            { flat: true },
          ),
          h(
            "div",
            { class: "btn-row" },
            h("button", { class: "btn", type: "button", onclick: monitor }, "Refresh"),
          ),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  // -------- routing
  async function routing() {
    mount(body, h("p", { class: "muted" }, "Reading routing…"));
    let r;
    try {
      r = await get(`/models/${encodeURIComponent(name)}/routing`);
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
      return;
    }
    const opts = model.versions.map((v, i) => [String(i + 1), `v${i + 1} (${v.stage || "none"})`]);
    const mode = field("Routing mode", {
      type: "select",
      value: r.mode,
      options: [
        ["single", "Single: the production version answers everything"],
        ["ab", "A/B: split traffic by weight between versions"],
        ["shadow", "Shadow: production answers, another version runs silently for comparison"],
        ["canary", "Canary: send a small share to a new version, roll back if it misbehaves"],
      ],
    });
    const form = h("div", { class: "stack" });
    const ctl = {};
    const draw = () => {
      for (const k of Object.keys(ctl)) delete ctl[k];
      const m = mode.get();
      if (m === "ab") {
        ctl.a = field("Version A", { type: "select", options: opts, value: "1" });
        ctl.wa = field("Weight A", { type: "number", value: 50, min: 1 });
        ctl.b = field("Version B", {
          type: "select",
          options: opts,
          value: String(model.versions.length),
        });
        ctl.wb = field("Weight B", { type: "number", value: 50, min: 1 });
      }
      if (m === "shadow")
        ctl.shadow = field("Shadow version", {
          type: "select",
          options: opts,
          value: String(model.versions.length),
        });
      if (m === "canary") {
        ctl.canary = field("Canary version", {
          type: "select",
          options: opts,
          value: String(model.versions.length),
        });
        ctl.percent = field("Share of traffic (1 to 50)", {
          type: "number",
          value: 10,
          min: 1,
          max: 50,
        });
        ctl.maxErrorRate = field("Roll back above this error rate", {
          type: "number",
          value: 0.05,
          min: 0,
          max: 1,
          step: 0.01,
        });
        ctl.minRequests = field("Judge after this many requests", {
          type: "number",
          value: 20,
          min: 1,
        });
        ctl.maxP95Ms = field("Roll back above this p95 latency (ms)", {
          type: "number",
          value: 2000,
          min: 1,
        });
      }
      mount(
        form,
        h(
          "div",
          { class: "form-grid" },
          Object.values(ctl).map((c) => c.node),
        ),
      );
    };
    mode.input.addEventListener("change", draw);
    draw();
    mount(
      body,
      h(
        "div",
        { class: "split", style: { gridTemplateColumns: "1fr 1fr" } },
        card(
          "Change routing",
          h(
            "div",
            { class: "stack" },
            mode.node,
            form,
            h(
              "div",
              { class: "btn-row" },
              h(
                "button",
                {
                  class: "btn primary",
                  type: "button",
                  onclick: async () => {
                    const m = mode.get();
                    const spec = { mode: m };
                    if (m === "ab")
                      spec.candidates = [
                        { version: Number(ctl.a.get()), weight: ctl.wa.get() },
                        { version: Number(ctl.b.get()), weight: ctl.wb.get() },
                      ];
                    if (m === "shadow") spec.shadow = { version: Number(ctl.shadow.get()) };
                    if (m === "canary")
                      spec.canary = {
                        version: Number(ctl.canary.get()),
                        percent: ctl.percent.get(),
                        maxErrorRate: ctl.maxErrorRate.get(),
                        minRequests: ctl.minRequests.get(),
                        maxP95Ms: ctl.maxP95Ms.get(),
                      };
                    if (
                      await attempt(
                        () => put(`/models/${encodeURIComponent(name)}/routing`, spec),
                        { ok: "Routing updated" },
                      )
                    )
                      routing();
                  },
                },
                "Apply routing",
              ),
            ),
          ),
        ),
        card(
          "Current routing",
          h(
            "div",
            { class: "stack" },
            badge(r.mode, r.mode === "single" ? "" : "info"),
            h("pre", { class: "code" }, JSON.stringify(r, null, 2)),
            h(
              "p",
              { class: "hint" },
              "Requests to the predict endpoint are routed like this. The Monitoring tab shows each route's latency, errors and agreement.",
            ),
          ),
        ),
      ),
    );
  }

  // -------- model card
  async function modelCard() {
    mount(body, h("p", { class: "muted" }, "Reading the card…"));
    try {
      const c = await get(`/models/${encodeURIComponent(name)}/card`);
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          card(
            c.model,
            kv([
              ["Task", c.task],
              ["Algorithm", c.algorithm],
              ["Stage", c.stage],
              ["Created", fmt.time(c.createdAt)],
              ["Checksum", h("code", { class: "small" }, c.checksum.slice(0, 24))],
            ]),
          ),
          card("Intended use", h("p", null, c.intendedUse)),
          h(
            "div",
            { class: "cols c2" },
            card(
              "Trained on",
              kv([
                ["Dataset", h("code", null, c.training.datasetId)],
                ["Target", c.training.target],
                ["Classes", (c.training.classes || []).join(", ")],
              ]),
            ),
            card(
              "Inputs",
              table(
                [
                  { label: "Column", key: "name" },
                  { label: "Kind", render: (i) => badge(i.kind) },
                ],
                c.inputs,
                { dense: true },
              ),
              { flat: true },
            ),
          ),
          card(
            "How well it performs",
            h(
              "div",
              { class: "kvgrid" },
              Object.entries(c.evaluation.metrics)
                .filter(([, v]) => typeof v === "number")
                .map(([k, v]) =>
                  h("div", { class: "metric" }, h("b", null, metricFmt(v)), h("span", null, k)),
                ),
            ),
          ),
          c.topFeatures?.length
            ? card(
                "What it relies on most",
                barChart({
                  items: c.topFeatures.map((f) => ({
                    label: f.feature,
                    value: f.importance ?? f.score ?? 0,
                  })),
                  format: metricFmt,
                }),
              )
            : null,
          card(
            "Limitations",
            h(
              "ul",
              { style: { margin: 0, paddingLeft: "18px" } },
              c.limitations.map((l) => h("li", null, l)),
            ),
          ),
          c.fairness
            ? card(
                "Fairness audit",
                h("pre", { class: "code" }, JSON.stringify(c.fairness, null, 2)),
              )
            : callout("", "No fairness audit is attached to this version. Run one from Evaluate."),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  // -------- lineage
  async function lineage() {
    mount(body, h("p", { class: "muted" }, "Tracing…"));
    try {
      const g = await get(`/models/${encodeURIComponent(name)}/lineage`);
      const kinds = ["dataset", "job", "run", "model"];
      const cols = kinds.map((k) => g.nodes.filter((n) => n.kind === k));
      const W = 760;
      const rowH = 70;
      const H = Math.max(...cols.map((c) => c.length), 1) * rowH + 40;
      const root = svg("svg", { class: "chart", viewBox: `0 0 ${W} ${H}` });
      const pos = {};
      cols.forEach((col, ci) =>
        col.forEach((n, ri) => {
          pos[n.id] = { x: 90 + ci * ((W - 180) / (kinds.length - 1)), y: 40 + ri * rowH };
        }),
      );
      for (const e of g.edges) {
        const a = pos[e.from];
        const b = pos[e.to];
        if (a && b)
          root.append(
            svg("line", {
              x1: a.x + 60,
              y1: a.y,
              x2: b.x - 60,
              y2: b.y,
              stroke: "#9d9ab0",
              "stroke-width": 1.5,
            }),
            svg(
              "text",
              {
                x: (a.x + b.x) / 2,
                y: (a.y + b.y) / 2 - 4,
                "text-anchor": "middle",
                class: "small",
              },
              e.label,
            ),
          );
      }
      for (const n of g.nodes) {
        const p = pos[n.id];
        if (!p) continue;
        const colour = colorOf(kinds.indexOf(n.kind));
        root.append(
          svg("rect", {
            x: p.x - 60,
            y: p.y - 18,
            width: 120,
            height: 36,
            rx: 8,
            fill: "#fffdf9",
            stroke: colour,
            "stroke-width": 2,
          }),
          svg(
            "text",
            { x: p.x, y: p.y - 2, "text-anchor": "middle", style: "font-weight:600" },
            String(n.label).slice(0, 18),
          ),
          svg("text", { x: p.x, y: p.y + 11, "text-anchor": "middle", class: "small" }, n.kind),
        );
      }
      mount(
        body,
        card(
          "Where this model came from",
          h(
            "div",
            { class: "stack" },
            root,
            h(
              "p",
              { class: "hint" },
              "From the data it was trained on, through the job and run that produced it, to the registered version. Checksums on the model and the dataset fingerprint make it possible to prove which data built which model.",
            ),
          ),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  drawHead();
  page.append(head, bar, body);
  draw();
  void servingVersion;
  void lineChart;
  void barList;
  void segmented;
  void duration;
  return page;
}
