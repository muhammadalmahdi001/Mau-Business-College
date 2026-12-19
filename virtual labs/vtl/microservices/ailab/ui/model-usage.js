// Model usage: what the request log says about how a model is being used: volume over time, latency, confidence,
// the mix of predicted classes, and how traffic was split between versions and routes.
import {
  h,
  get,
  mount,
  field,
  callout,
  card,
  stat,
  empty,
  fmt,
  describeError,
  kv,
  table,
  badge,
} from "./kit.js";
import { histogram, barChart, lineChart, colorOf, PALETTE } from "./charts.js";
import { metricFmt } from "./forms.js";

const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null;

export async function modelUsageTab(name, model, body) {
  mount(body, h("p", { class: "muted" }, "Reading the request log…"));
  let log;
  try {
    log = (await get(`/models/${encodeURIComponent(name)}/log?limit=500`)).entries;
  } catch (e) {
    mount(body, callout("bad", describeError(e)));
    return;
  }
  if (!log.length) {
    mount(
      body,
      empty(
        "No requests logged yet",
        "Send predictions from the Try it tab, or call the predict endpoint, and the usage shows here.",
      ),
    );
    return;
  }

  const regression = model.task === "regression";
  const bucket = field("Group requests by", {
    type: "select",
    value: "auto",
    options: [
      ["auto", "Automatic"],
      ["60", "Minute"],
      ["3600", "Hour"],
      ["86400", "Day"],
    ],
  });
  const out = h("div");

  const draw = () => {
    const entries = [...log].sort((a, b) => a.ts - b.ts);
    const first = entries[0].ts;
    const last = entries[entries.length - 1].ts;
    const span = Math.max(1, (last - first) / 1000);
    const width =
      bucket.get() === "auto"
        ? span < 3600
          ? 60
          : span < 86400 * 2
            ? 3600
            : 86400
        : Number(bucket.get());
    const slots = new Map();
    for (const e of entries) {
      const k = Math.floor(e.ts / 1000 / width) * width;
      if (!slots.has(k)) slots.set(k, { requests: 0, rows: 0 });
      const s = slots.get(k);
      s.requests += 1;
      s.rows += e.n;
    }
    const series = [...slots.entries()].sort((a, b) => a[0] - b[0]);

    const latencies = entries.map((e) => e.ms).sort((a, b) => a - b);
    const top = Math.max(...latencies);
    const bins = 16;
    const edges = Array.from({ length: bins + 1 }, (_, i) => (top / bins) * i);
    const latencyCounts = new Array(bins).fill(0);
    for (const ms of latencies)
      latencyCounts[Math.min(bins - 1, Math.floor((ms / (top || 1)) * bins))] += 1;

    const rows = entries.reduce((s, e) => s + e.n, 0);
    const byRoute = new Map();
    for (const e of entries) {
      const k = `v${e.version} (${e.role})`;
      byRoute.set(k, (byRoute.get(k) || 0) + 1);
    }

    const parts = [
      h(
        "div",
        { class: "cols c3" },
        stat(fmt.num(entries.length), `requests in the last ${fmt.num(log.length)} logged`),
        stat(fmt.num(rows), "rows predicted"),
        stat(
          `${metricFmt(percentile(latencies, 0.5))} ms`,
          `median latency, p95 ${metricFmt(percentile(latencies, 0.95))} ms`,
        ),
      ),
      card(
        "Requests over time",
        lineChart({
          series: [
            {
              name: "requests",
              color: PALETTE[0],
              points: series.map(([t, s]) => [(t - series[0][0]) / width, s.requests]),
            },
            {
              name: "rows",
              color: PALETTE[2],
              points: series.map(([t, s]) => [(t - series[0][0]) / width, s.rows]),
            },
          ],
          xLabel: `${width === 60 ? "minutes" : width === 3600 ? "hours" : "days"} since the first request`,
          height: 230,
          markers: series.length < 30,
        }),
      ),
      h(
        "div",
        { class: "cols c2" },
        card(
          "Response time",
          h(
            "div",
            { class: "stack" },
            histogram({
              edges,
              groups: [{ name: "requests", counts: latencyCounts }],
              xLabel: "milliseconds",
              height: 200,
            }),
            kv([
              ["p50", `${metricFmt(percentile(latencies, 0.5))} ms`],
              ["p95", `${metricFmt(percentile(latencies, 0.95))} ms`],
              ["p99", `${metricFmt(percentile(latencies, 0.99))} ms`],
              ["Slowest", `${metricFmt(top)} ms`],
            ]),
          ),
        ),
        card(
          "Which version answered",
          barChart({
            items: [...byRoute.entries()].map(([label, value]) => ({ label, value })),
            format: (v) => `${fmt.num(v)} requests`,
          }),
        ),
      ),
    ];

    if (regression) {
      const values = entries
        .flatMap((e) => e.predictions.map((p) => p.value))
        .filter((v) => typeof v === "number");
      if (values.length > 3) {
        const lo = Math.min(...values);
        const hi = Math.max(...values);
        const w = (hi - lo) / 20 || 1;
        const counts = new Array(20).fill(0);
        for (const v of values) counts[Math.min(19, Math.floor((v - lo) / w))] += 1;
        parts.push(
          card(
            "Predicted values",
            histogram({
              edges: Array.from({ length: 21 }, (_, i) => lo + i * w),
              groups: [{ name: "predictions", counts }],
              xLabel: "predicted value",
              height: 200,
            }),
          ),
        );
      }
    } else {
      const preds = entries.flatMap((e) => e.predictions);
      const confidence = preds
        .map((p) => Math.min(1, p.confidence))
        .filter((v) => Number.isFinite(v));
      const counts = new Array(10).fill(0);
      for (const c of confidence) counts[Math.min(9, Math.floor(c * 10))] += 1;
      const classes = new Map();
      for (const p of preds) classes.set(String(p.label), (classes.get(String(p.label)) || 0) + 1);
      const unsure = confidence.filter((c) => c < 0.6).length;
      parts.push(
        h(
          "div",
          { class: "cols c2" },
          card(
            "How confident it was",
            h(
              "div",
              { class: "stack" },
              histogram({
                edges: Array.from({ length: 11 }, (_, i) => i / 10),
                groups: [{ name: "predictions", counts }],
                xLabel: "confidence in the chosen class",
                height: 200,
              }),
              callout(
                unsure / Math.max(1, confidence.length) > 0.3 ? "warn" : "",
                `${fmt.num(unsure)} of ${fmt.num(confidence.length)} predictions (${Math.round((unsure / Math.max(1, confidence.length)) * 100)}%) were under 60% confident.`,
              ),
            ),
          ),
          card(
            "Which classes it predicted",
            h(
              "div",
              { class: "stack" },
              barChart({
                items: [...classes.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([label, value]) => ({ label, value: (value / preds.length) * 100 })),
                format: (v) => `${v.toFixed(1)}%`,
              }),
              h(
                "p",
                { class: "hint" },
                "A sudden change in this mix is often the first visible sign that the incoming data has shifted.",
              ),
            ),
          ),
        ),
      );
    }
    parts.push(
      card(
        "Most recent requests",
        table(
          [
            { label: "When", render: (e) => fmt.time(new Date(e.ts).toISOString()) },
            {
              label: "Route",
              render: (e) => badge(`v${e.version} ${e.role}`, e.role === "primary" ? "" : "info"),
            },
            { label: "Rows", key: "n" },
            { label: "Took", render: (e) => `${e.ms.toFixed(0)} ms` },
          ],
          [...entries].reverse().slice(0, 12),
          { dense: true },
        ),
        { flat: true },
      ),
    );
    mount(out, h("div", { class: "stack" }, ...parts));
  };
  bucket.input.addEventListener("change", draw);
  mount(
    body,
    h("div", { class: "stack" }, h("div", { style: { maxWidth: "240px" } }, bucket.node), out),
  );
  draw();
  void colorOf;
}
