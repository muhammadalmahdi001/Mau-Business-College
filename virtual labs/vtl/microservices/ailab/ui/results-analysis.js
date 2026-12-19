// Viewers for explanation, drift, fairness and batch prediction jobs.
import {
  h,
  mount,
  badge,
  callout,
  table,
  fmt,
  card,
  stat,
  kv,
  tabs,
  barList,
  empty,
} from "./kit.js";
import { metricFmt } from "./forms.js";
import { lineChart, barChart, box, colorOf, PALETTE, heatmap } from "./charts.js";

export function analysisResult(job, r) {
  if (job.type === "explain") return explainResult(r);
  if (job.type === "drift") return driftResult(r);
  if (job.type === "fairness") return fairnessResult(r);
  return batchResult(r);
}

// ---------------------------------------------------------------- explain
const METHOD_LABEL = {
  permutation: "Permutation importance",
  shap: "SHAP (global)",
  pdp: "Partial dependence",
  local: "One prediction",
  counterfactual: "What would change it",
  surrogate: "Surrogate tree",
};

function explainResult(r) {
  const present = Object.keys(r.methods).filter((m) => !r.methods[m]?.error);
  const failed = Object.entries(r.methods).filter(([, v]) => v?.error);
  const body = h("div");
  const draw = (m) =>
    mount(
      body,
      { permutation, shap, pdp, local, counterfactual: counterfactualTab, surrogate }[m](r),
    );
  const wrap = h(
    "div",
    { class: "stack" },
    callout(
      "",
      h("b", null, `${r.model.name} v${r.model.version}`),
      ` explained on ${fmt.num(r.rows)} rows, for the class "${r.className}".`,
    ),
    failed.length
      ? callout(
          "warn",
          failed.map(([k, v]) =>
            h("div", null, h("b", null, `${METHOD_LABEL[k] || k}: `), v.error),
          ),
        )
      : null,
  );
  if (!present.length) return wrap;
  wrap.append(
    tabs(
      present.map((m) => [m, METHOD_LABEL[m] || m]),
      present[0],
      draw,
    ),
    body,
  );
  draw(present[0]);
  return wrap;
}

function permutation(r) {
  const p = r.methods.permutation;
  return card(
    "Which columns the model depends on",
    h(
      "div",
      { class: "stack" },
      barChart({
        items: p.importances.slice(0, 20).map((x) => ({
          label: `${x.feature}${x.significant ? "" : " (n.s.)"}`,
          value: x.importance,
          error: x.std,
          color: x.significant ? undefined : "#b9b3a4",
        })),
        format: metricFmt,
        xLabel: `drop in ${p.metric} when shuffled`,
      }),
      h(
        "p",
        { class: "hint" },
        "Shuffling a column breaks its link to the target. The bigger the drop, the more the model needs it. Grey bars are not distinguishable from noise.",
      ),
    ),
  );
}

function shap(r) {
  const s = r.methods.shap;
  return card(
    "Average contribution of each column to the prediction",
    h(
      "div",
      { class: "stack" },
      barChart({
        items: s.ranking.slice(0, 20).map((x) => ({ label: x.feature, value: x.meanAbs })),
        format: metricFmt,
        xLabel: "mean absolute SHAP value",
      }),
      table(
        [
          { label: "Column", key: "feature" },
          { label: "Mean |SHAP|", render: (x) => metricFmt(x.meanAbs) },
          {
            label: "Mean signed",
            render: (x) =>
              h(
                "span",
                { class: x.meanSigned > 0 ? "ok" : x.meanSigned < 0 ? "bad" : "" },
                metricFmt(x.meanSigned),
              ),
          },
        ],
        s.ranking.slice(0, 15),
        { dense: true },
      ),
      h(
        "p",
        { class: "hint" },
        "SHAP shares each prediction out among the columns so the shares add up exactly. A mean signed value near zero with a large mean absolute value means the column pushes in both directions depending on the row.",
      ),
    ),
  );
}

function pdp(r) {
  const items = r.methods.pdp;
  const sel = h(
    "select",
    { "aria-label": "Column" },
    items.map((p, i) =>
      h("option", { value: i }, `${p.name} (effect range ${metricFmt(p.effectRange)})`),
    ),
  );
  const out = h("div");
  const draw = () => {
    const p = items[Number(sel.value)];
    const ice = (p.ice || []).slice(0, 40).map((line, i) => ({
      color: "#b9b3a4",
      points: p.grid.map((g, j) => [g, line[j]]),
      name: i === 0 ? "individual rows" : undefined,
    }));
    mount(
      out,
      h(
        "div",
        { class: "stack" },
        box(
          `Average predicted probability as ${p.name} varies`,
          lineChart({
            series: [
              ...ice,
              {
                name: "average",
                color: PALETTE[0],
                points: p.grid.map((g, j) => [g, p.pd[j]]),
                band: p.pdStd
                  ? p.grid.map((g, j) => [g, p.pd[j] - p.pdStd[j], p.pd[j] + p.pdStd[j]])
                  : undefined,
              },
            ],
            xLabel: `${p.name} (standardised units)`,
            yLabel: "predicted probability",
            height: 300,
            markers: true,
          }),
        ),
        kv([
          ["Effect range", metricFmt(p.effectRange)],
          ["Heterogeneity", metricFmt(p.heterogeneity)],
        ]),
        h(
          "p",
          { class: "hint" },
          "Grey lines are individual rows; the bold line is their average. Lines that cross or fan out mean the column interacts with others, so the average hides different behaviour for different rows.",
        ),
      ),
    );
  };
  sel.addEventListener("change", draw);
  draw();
  return card(
    "Partial dependence",
    h(
      "div",
      { class: "stack" },
      h("label", { class: "field", style: { maxWidth: "340px" } }, "Column", sel),
      out,
    ),
  );
}

function local(r) {
  const l = r.methods.local;
  const shapTop = l.shap.top;
  return h(
    "div",
    { class: "stack" },
    callout(
      "",
      h("b", null, `Row ${l.row}. `),
      `The model predicts ${metricFmt(l.shap.prediction)} for "${r.className}", against an average of ${metricFmt(l.shap.baseValue)} across the data.`,
    ),
    card("The row", kv(Object.entries(l.record).map(([k, v]) => [k, String(v)]))),
    h(
      "div",
      { class: "cols c2" },
      card(
        "SHAP: what moved this prediction",
        h(
          "div",
          { class: "stack" },
          barChart({
            items: shapTop.map((x) => ({
              label: `${x.feature} = ${typeof x.value === "number" ? Number(x.value.toFixed(3)) : x.value}`,
              value: x.contribution,
              color: x.contribution >= 0 ? PALETTE[1] : PALETTE[4],
            })),
            format: metricFmt,
            xLabel: "contribution to the probability",
          }),
          h(
            "p",
            { class: "hint" },
            `Contributions add up to the prediction (gap ${l.shap.additivityGap.toExponential(1)}). Orange pushes toward "${r.className}", blue away.`,
          ),
        ),
      ),
      l.lime
        ? card(
            "LIME: a local linear fit",
            h(
              "div",
              { class: "stack" },
              barChart({
                items: l.lime.terms.map((x) => ({
                  label: x.feature,
                  value: x.weight,
                  color: x.weight >= 0 ? PALETTE[1] : PALETTE[4],
                })),
                format: metricFmt,
              }),
              h(
                "p",
                { class: "hint" },
                `The linear stand-in explains ${(l.lime.localR2 * 100).toFixed(0)}% of the model's local behaviour. If that is low, trust it less.`,
              ),
            ),
          )
        : null,
    ),
    r.methods.counterfactual ? counterfactual(r) : null,
  );
}

function counterfactual(r) {
  const c = r.methods.counterfactual;
  if (c.error) return null;
  return card(
    "What would have to change",
    c.found
      ? h(
          "div",
          { class: "stack" },
          h(
            "p",
            null,
            `Smallest change found that moves the prediction from ${metricFmt(c.original)} to ${metricFmt(c.prediction)}:`,
          ),
          c.changes.length
            ? table(
                [
                  { label: "Column", key: "feature" },
                  {
                    label: "From",
                    render: (x) =>
                      String(typeof x.from === "number" ? Number(x.from.toFixed(3)) : x.from),
                  },
                  {
                    label: "To",
                    render: (x) =>
                      String(typeof x.to === "number" ? Number(x.to.toFixed(3)) : x.to),
                  },
                  {
                    label: "Size of change",
                    render: (x) => `${metricFmt(Math.abs(x.standardised))} standard deviations`,
                  },
                ],
                c.changes,
                { dense: true },
              )
            : h("p", { class: "muted" }, c.note),
          h(
            "p",
            { class: "hint" },
            "Counterfactuals describe what the model responds to, not what is possible or fair to change in real life.",
          ),
        )
      : callout("warn", c.note || "No counterfactual was found within the allowed range."),
  );
}

function counterfactualTab(r) {
  return counterfactual(r) || empty("No counterfactual");
}
function surrogate(r) {
  const s = r.methods.surrogate;
  return card(
    "A small decision tree that imitates the model",
    h(
      "div",
      { class: "stack" },
      callout(
        s.fidelity > 0.9 ? "good" : "warn",
        h("b", null, `Fidelity ${(s.fidelity * 100).toFixed(1)}%. `),
        s.fidelity > 0.9
          ? "The tree agrees with the model on most rows, so reading it tells you something real."
          : "The tree disagrees with the model often; do not rely on it.",
      ),
      h("pre", { class: "code" }, s.text),
      s.importance
        ? h(
            "p",
            { class: "hint" },
            "Splits use standardised values, so thresholds are in standard deviations from the mean.",
          )
        : null,
    ),
  );
}

// ---------------------------------------------------------------- drift
const VERDICT_KIND = {
  stable: "up",
  none: "up",
  moderate: "warn",
  drifted: "down",
  significant: "down",
  high: "down",
  low: "info",
};

function driftResult(r) {
  const cols = r.columns.features;
  return h(
    "div",
    { class: "stack" },
    callout(
      r.verdict === "stable" ? "good" : r.verdict === "drifted" ? "bad" : "warn",
      h("b", null, `Verdict: ${r.verdict}. `),
      r.guidance,
    ),
    h(
      "div",
      { class: "cols c3" },
      stat(fmt.num(r.rows.reference), "reference rows"),
      stat(fmt.num(r.rows.current), "current rows"),
      stat(r.columns.drifted, "columns drifted", r.columns.drifted ? "bad" : ""),
    ),
    card(
      "Column by column",
      h(
        "div",
        { class: "stack" },
        barChart({
          items: cols.map((c) => ({
            label: c.feature,
            value: c.psi,
            color: c.psi >= 0.25 ? PALETTE[1] : c.psi >= 0.1 ? PALETTE[3] : undefined,
          })),
          format: metricFmt,
          xLabel: "population stability index (0.1 moderate, 0.25 large)",
        }),
        table(
          [
            { label: "Column", key: "feature" },
            { label: "Type", key: "type" },
            { label: "PSI", render: (c) => metricFmt(c.psi), key: "psi" },
            {
              label: "Test statistic",
              render: (c) =>
                c.ks !== undefined
                  ? `KS ${metricFmt(c.ks)}`
                  : c.chi2 !== undefined
                    ? `chi-square ${metricFmt(c.chi2)}`
                    : "",
            },
            {
              label: "p-value",
              render: (c) =>
                c.ksP !== undefined
                  ? metricFmt(c.ksP)
                  : c.chi2P !== undefined
                    ? metricFmt(c.chi2P)
                    : "",
            },
            {
              label: "Mean shift (sd)",
              render: (c) => (c.meanShiftSd === undefined ? "" : metricFmt(c.meanShiftSd)),
            },
            {
              label: "Missing ref / cur",
              render: (c) =>
                c.missingRef === undefined
                  ? ""
                  : `${(c.missingRef * 100).toFixed(1)}% / ${(c.missingCur * 100).toFixed(1)}%`,
            },
            {
              label: "New categories",
              render: (c) => (c.newCategories?.length ? c.newCategories.join(", ") : ""),
            },
            { label: "Verdict", render: (c) => badge(c.verdict, VERDICT_KIND[c.verdict]) },
          ],
          cols,
          { dense: true },
        ),
      ),
    ),
    card(
      "Can a classifier tell the two sets apart?",
      h(
        "div",
        { class: "stack" },
        kv([
          ["AUC", metricFmt(r.multivariate.auc)],
          ["Verdict", badge(r.multivariate.verdict, VERDICT_KIND[r.multivariate.verdict])],
        ]),
        r.multivariate.note ? h("p", { class: "hint" }, r.multivariate.note) : null,
        r.multivariate.drivers?.length
          ? barChart({
              items: r.multivariate.drivers.map((d) => ({ label: d.feature, value: d.importance })),
              format: metricFmt,
              title: "What gives them away",
            })
          : null,
      ),
    ),
  );
}

// ---------------------------------------------------------------- fairness
function fairnessResult(r) {
  const reports = r.reports ? Object.entries(r.reports) : [[r.sensitive?.[0] || "group", r.report]];
  const wrap = h(
    "div",
    { class: "stack" },
    callout(
      "",
      h("b", null, `${r.model.name} v${r.model.version}`),
      ` audited on ${fmt.num(r.rows)} rows at threshold ${metricFmt(r.threshold)}. The positive outcome is "${r.positiveClass}".`,
    ),
  );
  for (const [name, rep] of reports) wrap.append(fairnessReport(name, rep, r));
  if (r.mitigation) wrap.append(mitigation(r.mitigation));
  return wrap;
}

export function fairnessReport(name, rep, r) {
  const di = rep.disparateImpact;
  return card(
    `By ${name}`,
    h(
      "div",
      { class: "stack" },
      rep.flags?.length
        ? rep.flags.map((f) =>
            callout(
              f.level === "high" ? "bad" : "warn",
              h("b", null, `${f.code.replace(/_/g, " ")}. `),
              f.message,
            ),
          )
        : callout("good", "No fairness flags were raised for this column."),
      h(
        "div",
        { class: "cols c3" },
        stat(metricFmt(di), "disparate impact ratio", di < 0.8 ? "bad" : ""),
        stat(rep.reference, "reference group"),
        stat(rep.groups.length, "groups"),
      ),
      barChart({
        items: rep.groups.map((g) => ({
          label: `${g.group} (n=${g.n})`,
          value: g.selectionRate,
          color: g.smallSample ? "#b9b3a4" : undefined,
        })),
        format: (v) => `${(v * 100).toFixed(1)}%`,
        title: "Share receiving the positive outcome",
      }),
      table(
        [
          { label: "Group", render: (g) => h("b", null, g.group) },
          { label: "n", key: "n" },
          { label: "Base rate", render: (g) => `${(g.baseRate * 100).toFixed(1)}%` },
          { label: "Selected", render: (g) => `${(g.selectionRate * 100).toFixed(1)}%` },
          { label: "True positive rate", render: (g) => metricFmt(g.tpr) },
          { label: "False positive rate", render: (g) => metricFmt(g.fpr) },
          { label: "Precision", render: (g) => metricFmt(g.ppv) },
          { label: "Accuracy", render: (g) => metricFmt(g.accuracy) },
          { label: "AUC", render: (g) => metricFmt(g.auc) },
        ],
        rep.groups,
        { dense: true },
      ),
      h("h4", null, `Differences from "${rep.reference}"`),
      table(
        [
          { label: "Group", key: "group" },
          { label: "Demographic parity", render: (d) => metricFmt(d.demographicParityDiff) },
          { label: "Equal opportunity", render: (d) => metricFmt(d.equalOpportunityDiff) },
          { label: "False positive rate", render: (d) => metricFmt(d.falsePositiveRateDiff) },
          { label: "Predictive parity", render: (d) => metricFmt(d.predictiveParityDiff) },
          { label: "Selection ratio", render: (d) => metricFmt(d.selectionRatio) },
          { label: "p", render: (d) => metricFmt(d.selectionRateP) },
        ],
        rep.differences,
        { dense: true },
      ),
      rep.caveat ? h("p", { class: "hint" }, rep.caveat) : null,
      void r,
    ),
  );
}

function mitigation(m) {
  const t = m.thresholds;
  return card(
    "Mitigation options",
    h(
      "div",
      { class: "stack" },
      t
        ? h(
            "div",
            { class: "stack" },
            h("h4", null, `Separate thresholds (${t.criterion.replace(/_/g, " ")})`),
            kv([
              ...Object.entries(t.thresholds).map(([g, v]) => [`Threshold for ${g}`, metricFmt(v)]),
              ["Accuracy", `${metricFmt(t.accuracyBefore)} to ${metricFmt(t.accuracyAfter)}`],
              ["Disparity", `${metricFmt(t.disparityBefore)} to ${metricFmt(t.disparityAfter)}`],
            ]),
            m.afterThresholds
              ? callout(
                  "",
                  `After adjusting, the disparate impact ratio would be ${metricFmt(m.afterThresholds.disparateImpact)}.`,
                )
              : null,
          )
        : null,
      m.reweighing
        ? h(
            "div",
            { class: "stack" },
            h("h4", null, "Reweighing"),
            table(
              [
                { label: "Group and outcome", render: (k) => h("code", null, k) },
                { label: "Weight", render: (k) => metricFmt(m.reweighing.table[k]) },
              ],
              Object.keys(m.reweighing.table),
              { dense: true },
            ),
            h("p", { class: "hint" }, m.reweighing.note),
          )
        : null,
    ),
  );
}

// ---------------------------------------------------------------- batch predict
function batchResult(r) {
  const d = r.producedDataset;
  return h(
    "div",
    { class: "stack" },
    callout(
      "good",
      h("b", null, `Scored ${fmt.num(r.rows)} rows with ${r.model.name} v${r.model.version}. `),
      "The predictions were saved as a new dataset next to the original columns.",
    ),
    r.missingInputs?.length
      ? callout(
          "warn",
          `These columns the model expects were missing and were treated as empty: ${r.missingInputs.join(", ")}.`,
        )
      : null,
    d
      ? h(
          "div",
          { class: "btn-row" },
          h("a", { class: "btn primary", href: `#/datasets/${d.id}` }, `Open "${d.name}"`),
        )
      : null,
  );
}
