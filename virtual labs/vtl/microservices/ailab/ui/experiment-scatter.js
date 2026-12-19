// Experiment scatter: put any setting or metric of an experiment's runs on the axes and see how they relate.
import {
  h,
  get,
  mount,
  field,
  callout,
  card,
  table,
  empty,
  kv,
  describeError,
  badge,
} from "./kit.js";
import { scatterChart, colorOf } from "./charts.js";
import { metricFmt } from "./forms.js";

export async function scatterTab(experiment, body) {
  const runs = experiment.runs;
  if (runs.length < 3) {
    mount(
      body,
      empty(
        "Needs at least three runs",
        "Train a few variations in this experiment, then relate their settings to their scores here.",
      ),
    );
    return;
  }

  // Axes: every metric (last value) and every numeric parameter that varies between runs.
  const metrics = [...new Set(runs.flatMap((r) => Object.keys(r.last || {})))].sort();
  const paramSet = new Set();
  let details;
  try {
    details = await Promise.all(runs.slice(0, 40).map((r) => get(`/runs/${r.id}`)));
  } catch (e) {
    mount(body, callout("bad", describeError(e)));
    return;
  }
  for (const d of details)
    for (const [k, v] of Object.entries(d.params || {})) if (typeof v === "number") paramSet.add(k);
  const varying = [...paramSet].filter(
    (k) => new Set(details.map((d) => d.params?.[k]).filter((v) => v !== undefined)).size > 1,
  );
  const axes = [
    ...varying.map((k) => ({
      key: `param:${k}`,
      label: `setting ${k.replace("params.", "")}`,
      get: (d) => d.params?.[k],
    })),
    ...metrics.map((m) => ({ key: `metric:${m}`, label: `metric ${m}`, get: (d) => d.last?.[m] })),
  ];
  if (axes.length < 2) {
    mount(
      body,
      empty(
        "Nothing varies between these runs",
        "All runs used the same numeric settings and recorded the same metrics.",
      ),
    );
    return;
  }

  const x = field("Horizontal axis", {
    type: "select",
    value: axes.find((a) => a.key.startsWith("param:"))?.key || axes[0].key,
    options: axes.map((a) => [a.key, a.label]),
  });
  const y = field("Vertical axis", {
    type: "select",
    value: axes.find((a) => a.key.startsWith("metric:"))?.key || axes[1].key,
    options: axes.map((a) => [a.key, a.label]),
  });
  const colour = field("Colour by", {
    type: "select",
    options: [
      ["algorithm", "Algorithm"],
      ["status", "Status"],
      ["none", "Nothing"],
    ],
  });
  const out = h("div");

  const draw = () => {
    const ax = axes.find((a) => a.key === x.get());
    const ay = axes.find((a) => a.key === y.get());
    const usable = details.filter(
      (d) => typeof ax.get(d) === "number" && typeof ay.get(d) === "number",
    );
    const groups =
      colour.get() === "none" ? [] : [...new Set(usable.map((d) => d[colour.get()] ?? "unknown"))];
    const points = usable.map((d) => ({
      x: ax.get(d),
      y: ay.get(d),
      c: colour.get() === "none" ? 0 : groups.indexOf(d[colour.get()] ?? "unknown"),
      label: `${d.name}: ${ax.label} ${metricFmt(ax.get(d))}, ${ay.label} ${metricFmt(ay.get(d))}`,
    }));
    if (usable.length < 3) {
      mount(out, empty("Fewer than three runs have both values"));
      return;
    }
    const n = usable.length;
    const mx = points.reduce((s, p) => s + p.x, 0) / n;
    const my = points.reduce((s, p) => s + p.y, 0) / n;
    const cov = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
    const vx = points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
    const vy = points.reduce((s, p) => s + (p.y - my) ** 2, 0);
    const r = cov / Math.sqrt(vx * vy || 1);
    const strength = Math.abs(r) > 0.7 ? "a strong" : Math.abs(r) > 0.4 ? "a moderate" : "little";
    mount(
      out,
      h(
        "div",
        { class: "stack" },
        scatterChart({
          points,
          classNames: groups.length ? groups : null,
          xLabel: ax.label,
          yLabel: ay.label,
          height: 340,
        }),
        callout(
          "",
          h("b", null, `${n} runs, correlation ${metricFmt(r)}. `),
          `That suggests ${strength} ${r >= 0 ? "positive" : "negative"} relationship${Math.abs(r) <= 0.4 ? "" : ""}. With few runs this is a hint, not proof.`,
        ),
        card(
          "The runs behind the points",
          table(
            [
              { label: "Run", render: (d) => h("a", { href: `#/runs/${d.id}` }, d.name) },
              { label: ax.label, render: (d) => metricFmt(ax.get(d)) },
              { label: ay.label, render: (d) => metricFmt(ay.get(d)) },
              { label: "Algorithm", render: (d) => d.algorithm || "" },
            ],
            usable,
            { dense: true },
          ),
          { flat: true },
        ),
      ),
    );
  };
  for (const f of [x, y, colour]) f.input.addEventListener("change", draw);
  mount(
    body,
    h(
      "div",
      { class: "stack" },
      h("div", { class: "form-grid" }, x.node, y.node, colour.node),
      out,
    ),
  );
  draw();
  void kv;
  void badge;
  void colorOf;
}
