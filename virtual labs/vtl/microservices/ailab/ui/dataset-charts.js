// Dataset charts: draw histograms, bar charts, scatter plots, box plots and lines from the rows of a dataset.
// Rows are read through the preview endpoint, which serves at most 500 per request, so this reads the first rows in order.
import {
  h,
  get,
  mount,
  field,
  callout,
  card,
  kv,
  fmt,
  describeError,
  empty,
  segmented,
  toast,
} from "./kit.js";
import {
  histogram,
  barChart,
  scatterChart,
  lineChart,
  boxPlot,
  colorOf,
  PALETTE,
} from "./charts.js";
import { metricFmt } from "./forms.js";

const SAMPLE_SIZES = [
  ["500", "First 500 rows"],
  ["1000", "First 1,000 rows"],
  ["2000", "First 2,000 rows"],
];
const KINDS = [
  ["hist", "Histogram"],
  ["bar", "Category counts"],
  ["scatter", "Scatter"],
  ["box", "Box plot"],
  ["line", "Line"],
];

export function datasetChartsTab(meta, body) {
  const numeric = meta.schema.filter((c) => c.type === "numeric");
  const categorical = meta.schema.filter((c) => c.type === "categorical" || c.type === "boolean");
  const state = { kind: numeric.length ? "hist" : "bar", rows: null, loadedCount: 0 };
  const controls = h("div", { class: "stack" });
  const out = h("div");

  async function ensureRows(count) {
    const want = Math.min(count, meta.rows);
    if (state.rows && state.loadedCount >= want) return state.rows.slice(0, want);
    const rows = state.rows || [];
    while (rows.length < want) {
      const page = await get(
        `/datasets/${meta.id}/preview?offset=${rows.length}&limit=${Math.min(500, want - rows.length)}`,
      );
      if (!page.rows.length) break;
      rows.push(...page.rows);
    }
    state.rows = rows;
    state.loadedCount = rows.length;
    return rows.slice(0, want);
  }

  const numbers = (rows, name) =>
    rows.map((r) => r[name]).filter((v) => typeof v === "number" && Number.isFinite(v));
  const unique = (rows, name) => [
    ...new Set(rows.map((r) => (r[name] === null ? "(missing)" : String(r[name])))),
  ];

  function drawControls() {
    const sample = field("Rows to read", { type: "select", value: "500", options: SAMPLE_SIZES });
    const fields = {};
    const grid = h("div", { class: "form-grid" }, sample.node);
    const add = (key, f) => {
      fields[key] = f;
      grid.append(f.node);
    };

    if (state.kind === "hist") {
      add("x", field("Column", { type: "select", options: numeric.map((c) => c.name) }));
      add("bins", field("Bins", { type: "number", value: 24, min: 4, max: 80 }));
      add(
        "by",
        field("Split by", {
          type: "select",
          options: [["", "Nothing"], ...categorical.map((c) => c.name)],
        }),
      );
    } else if (state.kind === "bar") {
      add(
        "x",
        field("Column", {
          type: "select",
          options: meta.schema.filter((c) => c.type !== "numeric").map((c) => c.name),
        }),
      );
      add("top", field("Most common to show", { type: "number", value: 15, min: 3, max: 40 }));
    } else if (state.kind === "scatter") {
      add("x", field("Horizontal axis", { type: "select", options: numeric.map((c) => c.name) }));
      add(
        "y",
        field("Vertical axis", {
          type: "select",
          value: numeric[1]?.name,
          options: numeric.map((c) => c.name),
        }),
      );
      add(
        "by",
        field("Colour by", {
          type: "select",
          value: meta.target && categorical.some((c) => c.name === meta.target) ? meta.target : "",
          options: [["", "Nothing"], ...categorical.map((c) => c.name)],
        }),
      );
    } else if (state.kind === "box") {
      add("y", field("Numeric column", { type: "select", options: numeric.map((c) => c.name) }));
      add("by", field("Group by", { type: "select", options: categorical.map((c) => c.name) }));
    } else if (state.kind === "line") {
      add("y", field("Column", { type: "select", options: numeric.map((c) => c.name) }));
      add(
        "window",
        field("Smoothing window (rows)", {
          type: "number",
          value: 1,
          min: 1,
          max: 200,
          hint: "1 draws the raw values",
        }),
      );
    }

    const draw = h(
      "button",
      { class: "btn primary", type: "button", onclick: () => render(sample, fields) },
      "Draw",
    );
    mount(
      controls,
      h(
        "div",
        { class: "stack" },
        segmented(KINDS, state.kind, (k) => {
          state.kind = k;
          drawControls();
          mount(out, "");
        }),
        grid,
        h("div", { class: "btn-row" }, draw),
      ),
    );
  }

  async function render(sample, f) {
    mount(out, h("p", { class: "muted" }, "Reading rows…"));
    try {
      const rows = await ensureRows(Number(sample.get()));
      const note =
        rows.length < meta.rows
          ? h(
              "p",
              { class: "hint" },
              `Drawn from the first ${fmt.num(rows.length)} of ${fmt.num(meta.rows)} rows. If the file is sorted, that is not a random sample.`,
            )
          : null;
      const chart = await build(rows, f);
      mount(out, h("div", { class: "stack" }, chart, note));
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  }

  async function build(rows, f) {
    switch (state.kind) {
      case "hist":
        return histogramFor(rows, f);
      case "bar":
        return barsFor(rows, f);
      case "scatter":
        return scatterFor(rows, f);
      case "box":
        return boxFor(rows, f);
      default:
        return lineFor(rows, f);
    }
  }

  // ---------------------------------------------------------------- the five charts
  function edgesFor(values, bins) {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const width = (hi - lo) / bins || 1;
    return { lo, hi, edges: Array.from({ length: bins + 1 }, (_, i) => lo + i * width), width };
  }

  function countInto(values, e, bins) {
    const counts = new Array(bins).fill(0);
    for (const v of values) counts[Math.min(bins - 1, Math.floor((v - e.lo) / e.width))] += 1;
    return counts;
  }

  function histogramFor(rows, f) {
    const name = f.x.get();
    const bins = Math.max(4, Math.min(80, f.bins.get() || 24));
    const all = numbers(rows, name);
    if (all.length < 2) return empty("Not enough numeric values in this column");
    const e = edgesFor(all, bins);
    const by = f.by.get();
    const groups = by
      ? unique(rows, by)
          .slice(0, 6)
          .map((label, i) => ({
            name: `${by} = ${label}`,
            color: colorOf(i),
            counts: countInto(
              numbers(
                rows.filter((r) => String(r[by]) === label),
                name,
              ),
              e,
              bins,
            ),
          }))
      : [{ name, counts: countInto(all, e, bins) }];
    const mean = all.reduce((s, v) => s + v, 0) / all.length;
    const sd = Math.sqrt(
      all.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, all.length - 1),
    );
    return card(
      `Distribution of ${name}`,
      h(
        "div",
        { class: "stack" },
        histogram({
          edges: e.edges,
          groups,
          xLabel: name,
          height: 260,
          normalise: groups.length > 1,
        }),
        kv([
          ["Values drawn", fmt.num(all.length)],
          ["Mean", metricFmt(mean)],
          ["Standard deviation", metricFmt(sd)],
          ["Range", `${metricFmt(e.lo)} to ${metricFmt(e.hi)}`],
          ["Bin width", metricFmt(e.width)],
        ]),
      ),
    );
  }

  function barsFor(rows, f) {
    const name = f.x.get();
    const top = f.top.get() || 15;
    const counts = new Map();
    for (const r of rows) {
      const k = r[name] === null ? "(missing)" : String(r[name]);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return card(
      `Values of ${name}`,
      h(
        "div",
        { class: "stack" },
        barChart({
          items: sorted.slice(0, top).map(([label, value]) => ({ label, value })),
          format: (v) => fmt.num(v),
          xLabel: "rows",
        }),
        sorted.length > top
          ? h("p", { class: "hint" }, `${sorted.length - top} less common values are not shown.`)
          : null,
      ),
    );
  }

  function scatterFor(rows, f) {
    const x = f.x.get();
    const y = f.y.get();
    const by = f.by.get();
    const labels = by ? unique(rows, by).slice(0, 8) : [];
    const points = rows
      .filter((r) => typeof r[x] === "number" && typeof r[y] === "number")
      .map((r) => ({
        x: r[x],
        y: r[y],
        c: by ? Math.max(0, labels.indexOf(String(r[by]))) : 0,
        label: by ? `${by}: ${r[by]}` : undefined,
      }));
    if (points.length < 2) return empty("Not enough rows with both values");
    const n = points.length;
    const mx = points.reduce((s, p) => s + p.x, 0) / n;
    const my = points.reduce((s, p) => s + p.y, 0) / n;
    const cov = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
    const vx = points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    const vy = points.reduce((s, p) => s + (p.y - my) ** 2, 0);
    const r = cov / Math.sqrt(vx * vy || 1);
    return card(
      `${y} against ${x}`,
      h(
        "div",
        { class: "stack" },
        scatterChart({ points, classNames: by ? labels : null, xLabel: x, yLabel: y, height: 340 }),
        kv([
          ["Points", fmt.num(n)],
          ["Pearson correlation", metricFmt(r)],
          ["R squared of a straight line", metricFmt(r * r)],
        ]),
      ),
    );
  }

  function boxFor(rows, f) {
    const y = f.y.get();
    const by = f.by.get();
    if (!by) return empty("Choose a category to group by");
    const groups = unique(rows, by)
      .slice(0, 12)
      .map((label) => ({
        label,
        values: numbers(
          rows.filter((r) => String(r[by]) === label),
          y,
        ),
      }));
    return card(
      `${y} by ${by}`,
      h(
        "div",
        { class: "stack" },
        boxPlot({ groups, yLabel: y, height: 320 }),
        h(
          "p",
          { class: "hint" },
          "The box covers the middle half of the values, the dark bar is the median, whiskers reach the furthest value within 1.5 box heights, and circles are beyond that.",
        ),
      ),
    );
  }

  function lineFor(rows, f) {
    const y = f.y.get();
    const w = Math.max(1, f.window.get() || 1);
    const values = rows.map((r) => (typeof r[y] === "number" ? r[y] : null));
    const smooth = values.map((_, i) => {
      const slice = values.slice(Math.max(0, i - w + 1), i + 1).filter((v) => v !== null);
      return slice.length ? slice.reduce((s, v) => s + v, 0) / slice.length : null;
    });
    const series = [
      {
        name: w > 1 ? `${y} (${w}-row average)` : y,
        color: PALETTE[0],
        points: smooth.map((v, i) => [i, v]).filter(([, v]) => v !== null),
      },
    ];
    if (w > 1)
      series.unshift({
        name: "raw",
        color: "#cfcadd",
        points: values.map((v, i) => [i, v]).filter(([, v]) => v !== null),
      });
    return card(`${y} in row order`, lineChart({ series, xLabel: "row", yLabel: y, height: 300 }));
  }

  if (!numeric.length && !categorical.length) {
    mount(body, empty("Nothing to chart", "This dataset has no numeric or categorical columns."));
    return;
  }
  drawControls();
  mount(
    body,
    h(
      "div",
      { class: "stack" },
      callout(
        "",
        "Charts are drawn in your browser from the dataset rows. Use the Profile tab for statistics over every row.",
      ),
      controls,
      out,
    ),
  );
  void toast;
}
