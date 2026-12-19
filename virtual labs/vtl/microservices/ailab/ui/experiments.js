// Experiments and runs: leaderboards, parameter importance, parallel coordinates, and side-by-side run comparison.
import {
  h,
  svg,
  get,
  post,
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
} from "./kit.js";
import {
  lineChart,
  barChart,
  scatterChart,
  colorOf,
  PALETTE,
  niceTicks,
  fmtTick,
} from "./charts.js";
import { metricFmt, duration, jobStatusBadge } from "./forms.js";
import { scatterTab } from "./experiment-scatter.js";

// ---------------------------------------------------------------- list
export async function experimentsPage() {
  const page = h("div", { class: "page stack" });
  const body = h("div");
  const draw = async () => {
    const { experiments } = await get("/experiments");
    mount(
      body,
      card(
        null,
        table(
          [
            {
              label: "Experiment",
              render: (e) =>
                h(
                  "div",
                  null,
                  h("a", { href: `#/experiments/${e.id}` }, h("b", null, e.name)),
                  e.description ? h("div", { class: "muted small" }, e.description) : null,
                ),
              key: "name",
            },
            { label: "Runs", key: "runs" },
            { label: "Tags", render: (e) => (e.tags || []).map((t) => badge(t)), sortable: false },
            { label: "Created", render: (e) => fmt.ago(e.createdAt), key: "createdAt" },
            {
              label: "",
              class: "right",
              sortable: false,
              render: (e) =>
                h(
                  "button",
                  {
                    class: "btn sm danger",
                    type: "button",
                    onclick: async () => {
                      if (
                        !(await confirmDialog(
                          "Delete experiment",
                          `Delete "${e.name}" and its ${e.runs} runs? Registered models are kept.`,
                          { confirmLabel: "Delete", danger: true },
                        ))
                      )
                        return;
                      if (
                        (await attempt(() => del(`/experiments/${e.id}`), {
                          ok: "Experiment deleted",
                        })) !== undefined
                      )
                        draw();
                    },
                  },
                  "Delete",
                ),
            },
          ],
          experiments,
          {
            empty: empty(
              "No experiments yet",
              "Every training job is recorded as a run inside an experiment. Name one when you train to group related runs.",
            ),
          },
        ),
        { flat: true },
      ),
    );
  };
  await draw();
  page.append(
    pageHead("Experiments", "Runs grouped by what you were trying to find out.", [
      h(
        "button",
        { class: "btn primary", type: "button", onclick: newExperiment.bind(null, draw) },
        "New experiment",
      ),
    ]),
    body,
  );
  return page;
}

async function newExperiment(refresh) {
  const name = field("Name", { placeholder: "tree-depth-sweep" });
  const desc = field("Description", { type: "textarea", rows: 2 });
  const tags = field("Tags", { placeholder: "comma separated" });
  dialog({
    title: "New experiment",
    content: h("div", { class: "form-stack" }, name.node, desc.node, tags.node),
    buttons: [
      { label: "Cancel" },
      {
        label: "Create",
        kind: "primary",
        onClick: async () => {
          const r = await attempt(
            () =>
              post("/experiments", {
                name: name.get().trim(),
                description: desc.get(),
                tags: tags
                  .get()
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              }),
            { ok: "Experiment created" },
          );
          if (!r) return false;
          refresh();
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- one experiment
export async function experimentPage({ id }) {
  const exp = await get(`/experiments/${id}`);
  const runs = exp.runs;
  const metricKeys = [...new Set(runs.flatMap((r) => Object.keys(r.last || {})))].sort();
  const preferred =
    ["test_f1_macro", "test_r2", "test_rmse", "cv_f1_macro"].find((m) => metricKeys.includes(m)) ||
    metricKeys[0];
  const state = { metric: preferred, mode: "best", picked: new Set(), tab: "runs" };
  const page = h("div", { class: "page stack" });
  const body = h("div");
  const bar = tabs(
    [
      ["runs", "Runs"],
      ["leaderboard", "Leaderboard"],
      ["importance", "Which settings matter"],
      ["parallel", "Parallel coordinates"],
      ["scatter", "Settings vs scores"],
      ["compare", "Compare runs"],
    ],
    "runs",
    (k) => {
      state.tab = k;
      draw();
    },
  );
  const metricSel = field("Metric", {
    type: "select",
    value: state.metric,
    options: metricKeys.length ? metricKeys : ["(no metrics yet)"],
  });
  metricSel.input.addEventListener("change", () => {
    state.metric = metricSel.get();
    draw();
  });
  const draw = () =>
    ({
      runs: runsTab,
      leaderboard: leaderboardTab,
      importance: importanceTab,
      parallel: parallelTab,
      scatter: () => scatterTab(exp, body),
      compare: compareTab,
    })[state.tab]();

  function runsTab() {
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "row" },
          h("p", { class: "muted grow" }, "Tick two or more runs to compare them side by side."),
          h(
            "button",
            {
              class: "btn primary sm",
              type: "button",
              disabled: state.picked.size < 2,
              onclick: () => {
                state.tab = "compare";
                bar
                  .querySelectorAll("button")
                  .forEach((b) => b.classList.toggle("on", b.textContent === "Compare runs"));
                draw();
              },
            },
            `Compare ${state.picked.size} runs`,
          ),
        ),
        card(
          null,
          table(
            [
              {
                label: "",
                sortable: false,
                render: (r) =>
                  h("input", {
                    type: "checkbox",
                    checked: state.picked.has(r.id),
                    onchange: (e) => {
                      if (e.target.checked) state.picked.add(r.id);
                      else state.picked.delete(r.id);
                      runsTab();
                    },
                  }),
              },
              {
                label: "Run",
                render: (r) => h("a", { href: `#/runs/${r.id}` }, h("b", null, r.name)),
                key: "name",
              },
              {
                label: "Status",
                render: (r) =>
                  badge(
                    r.status,
                    r.status === "finished" ? "up" : r.status === "failed" ? "down" : "info",
                  ),
              },
              { label: "Algorithm", key: "algorithm" },
              {
                label: state.metric,
                render: (r) =>
                  r.last?.[state.metric] === undefined ? "" : metricFmt(r.last[state.metric]),
                sort: (r) => r.last?.[state.metric] ?? -Infinity,
              },
              {
                label: "Model",
                render: (r) =>
                  r.modelRef
                    ? h(
                        "a",
                        { href: `#/models/${encodeURIComponent(r.modelRef.split("@")[0])}` },
                        r.modelRef,
                      )
                    : "",
                sortable: false,
              },
              { label: "Started", render: (r) => fmt.ago(r.startedAt), key: "startedAt" },
              { label: "Took", render: (r) => duration(r.durationMs), key: "durationMs" },
            ],
            runs,
            { dense: true, empty: empty("No runs in this experiment yet") },
          ),
          { flat: true },
        ),
      ),
    );
  }

  async function leaderboardTab() {
    mount(body, h("p", { class: "muted" }, "Ranking…"));
    if (!state.metric) {
      mount(body, empty("No metrics recorded yet"));
      return;
    }
    try {
      const lb = await get(
        `/experiments/${id}/leaderboard?metric=${encodeURIComponent(state.metric)}&mode=${state.mode}`,
      );
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          h(
            "div",
            { class: "row" },
            segmented(
              [
                ["best", "Best value in each run"],
                ["last", "Final value"],
              ],
              state.mode,
              (m) => {
                state.mode = m;
                leaderboardTab();
              },
            ),
            badge(lb.direction === "max" ? "higher is better" : "lower is better"),
          ),
          lb.rows.length
            ? barChart({
                items: lb.rows
                  .slice(0, 15)
                  .map((x) => ({ label: `${x.rank}. ${x.name}`, value: x.value })),
                format: metricFmt,
                xLabel: state.metric,
              })
            : null,
          card(
            null,
            table(
              [
                { label: "Rank", key: "rank" },
                { label: "Run", render: (x) => h("a", { href: `#/runs/${x.id}` }, x.name) },
                { label: "Algorithm", key: "algorithm" },
                { label: state.metric, render: (x) => metricFmt(x.value) },
                {
                  label: "Settings",
                  render: (x) =>
                    h(
                      "span",
                      { class: "small mono" },
                      Object.entries(x.params)
                        .filter(([k]) => k.startsWith("params.") || k.startsWith("cv."))
                        .map(([k, v]) => `${k.replace("params.", "")}=${v}`)
                        .join("  "),
                    ),
                },
              ],
              lb.rows,
              { dense: true, empty: empty("No runs have this metric") },
            ),
            { flat: true },
          ),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  async function importanceTab() {
    mount(body, h("p", { class: "muted" }, "Estimating…"));
    try {
      const r = await get(
        `/experiments/${id}/importance?metric=${encodeURIComponent(state.metric)}`,
      );
      mount(
        body,
        r.importances?.length
          ? h(
              "div",
              { class: "stack" },
              card(
                "How much each setting explains the metric",
                h(
                  "div",
                  { class: "stack" },
                  barChart({
                    items: r.importances.map((x) => ({
                      label: x.param.replace("params.", ""),
                      value: x.importance,
                    })),
                    format: metricFmt,
                    xLabel: "importance (correlation-based)",
                  }),
                  table(
                    [
                      { label: "Setting", render: (x) => x.param },
                      { label: "Importance", render: (x) => metricFmt(x.importance) },
                      { label: "Direction", key: "direction" },
                    ],
                    r.importances,
                    { dense: true },
                  ),
                  h(
                    "p",
                    { class: "hint" },
                    `Estimated from ${r.runs} runs. With few runs this is a hint, not proof; vary one setting at a time to be sure.`,
                  ),
                ),
              ),
            )
          : callout("", r.note || "Not enough runs to estimate importance."),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  async function parallelTab() {
    mount(body, h("p", { class: "muted" }, "Drawing…"));
    try {
      const r = await get(`/experiments/${id}/parallel?metric=${encodeURIComponent(state.metric)}`);
      mount(
        body,
        r.rows.length
          ? card(
              "Every run as a line across its settings",
              h(
                "div",
                { class: "stack" },
                parallelChart(r),
                h(
                  "p",
                  { class: "hint" },
                  "Each vertical axis is a setting, the last is the metric. Darker lines scored higher. Look for where the dark lines bunch together.",
                ),
              ),
            )
          : empty("No runs to draw"),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  async function compareTab() {
    if (state.picked.size < 2) {
      mount(body, empty("Pick runs to compare", "Go back to Runs and tick two or more."));
      return;
    }
    mount(body, h("p", { class: "muted" }, "Comparing…"));
    try {
      mount(body, compareView(await post("/runs/compare", { ids: [...state.picked] })));
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  page.append(
    pageHead(
      exp.name,
      `${runs.length} run${runs.length === 1 ? "" : "s"}${exp.description ? `. ${exp.description}` : ""}`,
      [h("a", { class: "btn", href: "#/experiments" }, "All experiments")],
    ),
    h(
      "div",
      { class: "row", style: { alignItems: "end" } },
      bar,
      h("div", { style: { minWidth: "240px", marginLeft: "auto" } }, metricSel.node),
    ),
    body,
  );
  draw();
  return page;
}

/** Parallel coordinates for rows {id,name,value,values[]} over axes[]; categorical axes are spread evenly. */
function parallelChart({ axes, rows, metric }) {
  const W = 760;
  const H = 320;
  const left = 40;
  const right = 40;
  const top = 34;
  const bottom = 40;
  const all = [...axes, metric];
  const root = svg("svg", {
    class: "chart",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": "Parallel coordinates",
  });
  const x = (i) => left + (i / (all.length - 1)) * (W - left - right);
  const columns = all.map((name, i) => {
    const vals = i < axes.length ? rows.map((r) => r.values[i]) : rows.map((r) => r.value);
    const numeric = vals.every((v) => typeof v === "number");
    if (numeric) {
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      return {
        numeric,
        lo,
        hi,
        pos: (v) => (hi === lo ? 0.5 : (v - lo) / (hi - lo)),
        ticks: niceTicks(lo, hi, 3).filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9),
      };
    }
    const cats = [...new Set(vals.map(String))];
    return {
      numeric: false,
      cats,
      pos: (v) => (cats.length === 1 ? 0.5 : cats.indexOf(String(v)) / (cats.length - 1)),
      ticks: cats,
    };
  });
  const y = (i, v) => top + (1 - columns[i].pos(v)) * (H - top - bottom);
  all.forEach((name, i) => {
    root.append(
      svg("line", { class: "axis", x1: x(i), x2: x(i), y1: top, y2: H - bottom }),
      svg(
        "text",
        { x: x(i), y: top - 12, "text-anchor": "middle", class: "title" },
        String(name).replace("params.", "").slice(0, 18),
      ),
    );
    for (const t of columns[i].ticks)
      root.append(
        svg(
          "text",
          { x: x(i) + 5, y: y(i, t) + 4, class: "small" },
          columns[i].numeric ? fmtTick(t) : String(t).slice(0, 14),
        ),
      );
  });
  const vals = rows.map((r) => r.value);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  for (const r of [...rows].sort((a, b) => a.value - b.value)) {
    const t = hi === lo ? 1 : (r.value - lo) / (hi - lo);
    const pts = all
      .map((_, i) => `${x(i)},${y(i, i < axes.length ? r.values[i] : r.value)}`)
      .join(" ");
    root.append(
      svg(
        "polyline",
        {
          points: pts,
          fill: "none",
          stroke: `rgba(74,63,181,${0.2 + t * 0.75})`,
          "stroke-width": 1.5 + t,
        },
        svg("title", null, `${r.name}: ${metricFmt(r.value)}`),
      ),
    );
  }
  return root;
}

function compareView(c) {
  const keys = c.metrics.map((m) => m.metric);
  const first =
    ["test_f1_macro", "test_r2", "test_accuracy"].find((m) => keys.includes(m)) || keys[0];
  const curveKeys = Object.keys(c.curves);
  const sel = field("Curve", {
    type: "select",
    value: curveKeys.includes("oob_score") ? "oob_score" : curveKeys[0],
    options: curveKeys,
  });
  const chart = h("div");
  const drawCurve = () =>
    mount(
      chart,
      curveKeys.length
        ? lineChart({
            series: c.curves[sel.get()].map((pts, i) => ({
              name: c.runs[i].name,
              color: colorOf(i),
              points: pts,
            })),
            xLabel: "step",
            yLabel: sel.get(),
            height: 260,
          })
        : h("p", { class: "muted" }, "No curves recorded."),
    );
  sel.input.addEventListener("change", drawCurve);
  drawCurve();
  void first;
  return h(
    "div",
    { class: "stack" },
    card(
      "Runs",
      table(
        [
          { label: "Run", render: (r) => h("a", { href: `#/runs/${r.id}` }, r.name) },
          { label: "Algorithm", key: "algorithm" },
          { label: "Status", render: (r) => badge(r.status) },
          { label: "Took", render: (r) => duration(r.durationMs) },
        ],
        c.runs,
        { dense: true },
      ),
      { flat: true },
    ),
    card(
      "Settings that differ",
      c.differingParams.length
        ? table(
            [
              { label: "Setting", render: (p) => h("code", null, p.param) },
              ...c.runs.map((r, i) => ({
                label: r.name,
                render: (p) => h("span", { class: "mono" }, String(p.values[i])),
              })),
            ],
            c.params.filter((p) => p.differs),
            { dense: true },
          )
        : h("p", { class: "muted" }, "The runs used identical settings."),
      { flat: true },
    ),
    card(
      "Metrics (final value, best in brackets)",
      table(
        [
          { label: "Metric", render: (m) => m.metric },
          ...c.runs.map((r, i) => ({
            label: r.name,
            render: (m) => {
              const best = m.last.every((v) => v === null)
                ? ""
                : Math.max(...m.last.filter((v) => v !== null));
              const mine = m.last[i];
              return h(
                "span",
                { class: mine === best && mine !== null ? "ok" : "" },
                `${mine === null ? "–" : metricFmt(mine)}${m.best[i] !== m.last[i] && m.best[i] !== null ? ` (${metricFmt(m.best[i])})` : ""}`,
              );
            },
          })),
        ],
        c.metrics,
        { dense: true },
      ),
      { flat: true },
    ),
    card(
      "Training curves",
      h("div", { class: "stack" }, h("div", { style: { maxWidth: "280px" } }, sel.node), chart),
    ),
  );
}

// ---------------------------------------------------------------- one run
export async function runPage({ id }) {
  const run = await get(`/runs/${id}`);
  const page = h("div", { class: "page stack" });
  const series = (await get(`/runs/${id}/metrics`)).series;
  const keys = Object.keys(series);
  const chosen = new Set(keys.filter((k) => /loss|oob|acc/.test(k)).slice(0, 3));
  if (!chosen.size && keys.length) chosen.add(keys[0]);
  const chartBox = h("div");
  const chips = h("div", { class: "row wrap" });
  const draw = () => {
    mount(
      chips,
      keys.map((k) =>
        h(
          "button",
          {
            type: "button",
            class: `colchip ${chosen.has(k) ? "sel" : ""}`,
            onclick: () => {
              if (chosen.has(k)) chosen.delete(k);
              else chosen.add(k);
              draw();
            },
          },
          k,
        ),
      ),
    );
    mount(
      chartBox,
      chosen.size
        ? lineChart({
            series: [...chosen].map((k, i) => ({ name: k, color: colorOf(i), points: series[k] })),
            xLabel: "step",
            height: 280,
            markers: false,
          })
        : h("p", { class: "muted" }, "Pick a metric to plot."),
    );
  };
  draw();
  const notes = field("Notes", { type: "textarea", rows: 3, value: run.notes });
  const tags = field("Tags", { value: (run.tags || []).join(", ") });
  page.append(
    pageHead(
      run.name,
      h(
        "span",
        null,
        badge(run.status, run.status === "finished" ? "up" : "info"),
        " ",
        run.algorithm || "",
        run.durationMs !== undefined ? ` · ${duration(run.durationMs)}` : "",
      ),
      [
        h("a", { class: "btn", href: `#/experiments/${run.experimentId}` }, "Experiment"),
        run.jobId ? h("a", { class: "btn", href: `#/jobs/${run.jobId}` }, "The job") : null,
        run.modelRef
          ? h(
              "a",
              {
                class: "btn primary",
                href: `#/models/${encodeURIComponent(run.modelRef.split("@")[0])}`,
              },
              `Model ${run.modelRef}`,
            )
          : null,
      ],
    ),
    h(
      "div",
      { class: "cols c2" },
      card(
        "Settings",
        table(
          [
            { label: "Setting", render: ([k]) => h("code", null, k) },
            { label: "Value", render: ([, v]) => h("span", { class: "mono" }, String(v)) },
          ],
          Object.entries(run.params),
          { dense: true },
        ),
        { flat: true },
      ),
      card(
        "Final metrics",
        table(
          [
            { label: "Metric", render: (k) => k },
            { label: "Final", render: (k) => metricFmt(run.last[k]) },
            { label: "Best", render: (k) => metricFmt(run.best?.[k]) },
          ],
          Object.keys(run.last),
          { dense: true, empty: empty("No metrics recorded") },
        ),
        { flat: true },
      ),
    ),
    card("Metric curves", h("div", { class: "stack" }, chips, chartBox)),
    card(
      "Notes and tags",
      h(
        "div",
        { class: "stack" },
        notes.node,
        tags.node,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn primary",
              type: "button",
              onclick: async () => {
                await attempt(
                  () =>
                    patch(`/runs/${id}`, {
                      notes: notes.get(),
                      tags: tags
                        .get()
                        .split(",")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    }),
                  { ok: "Saved" },
                );
              },
            },
            "Save",
          ),
        ),
      ),
    ),
    run.artifacts?.length
      ? card(
          "Artifacts",
          table(
            [
              { label: "Name", key: "name" },
              { label: "Type", key: "type" },
              { label: "Size", render: (a) => fmt.bytes(a.bytes) },
              {
                label: "",
                render: (a) =>
                  h(
                    "button",
                    {
                      class: "btn sm",
                      type: "button",
                      onclick: async () => {
                        const res = await attempt(() =>
                          api(`/runs/${id}/artifacts/${encodeURIComponent(a.name)}`, { raw: true }),
                        );
                        if (res) download(a.name, await res.blob());
                      },
                    },
                    "Download",
                  ),
              },
            ],
            run.artifacts,
            { dense: true },
          ),
          { flat: true },
        )
      : null,
  );
  void stat;
  void scatterChart;
  void barList;
  void promptDialog;
  void toast;
  void kv;
  void jobStatusBadge;
  void PALETTE;
  return page;
}
