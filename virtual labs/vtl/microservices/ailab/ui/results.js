// Result viewers. renderResult(job, result) picks the right viewer for the job type; the viewers for supervised learning live here.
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
  segmented,
} from "./kit.js";
import { metricFmt, duration } from "./forms.js";
import {
  lineChart,
  barChart,
  scatterChart,
  heatmap,
  histogram,
  curveChart,
  calibrationChart,
  box,
  colorOf,
  PALETTE,
} from "./charts.js";

export async function renderResult(job, result) {
  switch (job.type) {
    case "train":
      return supervisedResult(result, job);
    case "tune":
      return tuneResult(result, job);
    case "automl":
      return automlResult(result, job);
    case "cv":
      return cvResult(result, job);
    case "explain":
    case "drift":
    case "fairness":
    case "batch_predict":
      return (await import("./results-analysis.js")).analysisResult(job, result);
    default:
      return (await import("./results-explore.js")).exploreResult(job, result);
  }
}

const METRIC_LABEL = {
  accuracy: "Accuracy",
  balanced_accuracy: "Balanced accuracy",
  f1_macro: "F1 (macro)",
  f1_weighted: "F1 (weighted)",
  f1_micro: "F1 (micro)",
  precision_macro: "Precision (macro)",
  recall_macro: "Recall (macro)",
  mcc: "Matthews correlation",
  kappa: "Cohen's kappa",
  roc_auc: "ROC AUC",
  average_precision: "Average precision",
  log_loss: "Log loss",
  brier: "Brier score",
  rmse: "RMSE",
  mae: "MAE",
  r2: "R²",
  medae: "Median abs. error",
  mape: "MAPE",
  smape: "sMAPE",
};
const LOWER_IS_BETTER = new Set(["log_loss", "brier", "rmse", "mae", "medae", "mape", "smape"]);

export const metricGrid = (metrics, headline) =>
  h(
    "div",
    { class: "kvgrid" },
    Object.entries(metrics)
      .filter(([, v]) => typeof v === "number")
      .map(([k, v]) =>
        h(
          "div",
          {
            class: "metric",
            style:
              k === headline
                ? { borderColor: "var(--signal)", background: "var(--signal-wash)" }
                : null,
          },
          h("b", null, metricFmt(v)),
          h("span", null, METRIC_LABEL[k] || k),
          LOWER_IS_BETTER.has(k) ? h("small", null, "lower is better") : null,
        ),
      ),
  );

// ---------------------------------------------------------------- one trained model
export function supervisedResult(r, job) {
  const ev = r.evaluation;
  const wrap = h("div", { class: "stack" });
  const isClass = r.task === "classification";
  const head = [];
  head.push(
    h(
      "div",
      { class: "cols c3" },
      stat(
        metricFmt(r.headline.value),
        `${METRIC_LABEL[r.headline.metric] || r.headline.metric} on ${fmt.num(r.split?.test)} held-out rows`,
      ),
      stat(r.algorithm, `${r.task}, ${r.features.length} input columns after preparation`),
      stat(duration(r.trainMillis), `${fmt.num(r.split?.train)} training rows`),
    ),
  );
  if (r.registered)
    head.push(
      callout(
        "good",
        h("b", null, "Registered. "),
        `Saved as `,
        h(
          "a",
          { href: `#/models/${encodeURIComponent(r.registered.name)}` },
          `${r.registered.name} v${r.registered.version}`,
        ),
        ". Open it to serve predictions, read its model card or compare versions.",
      ),
    );
  else if (r.registerHint)
    head.push(
      callout(
        "",
        "This model was not registered, so it cannot be served. Run again with a model name to keep it.",
      ),
    );
  for (const w of r.warnings || [])
    head.push(callout("warn", typeof w === "string" ? w : w.message || JSON.stringify(w)));
  wrap.append(...head);

  const sections = [["overview", "Performance"]];
  sections.push([isClass ? "errors" : "residuals", isClass ? "Errors and curves" : "Residuals"]);
  if (r.importance || r.nativeImportance) sections.push(["importance", "What drives it"]);
  if (isClass && ev.calibration) sections.push(["calibration", "Calibration and threshold"]);
  if (r.cv) sections.push(["cv", "Cross-validation"]);
  if (r.learningCurve) sections.push(["learning", "Learning curve"]);
  sections.push(["model", "Model and data"]);
  const body = h("div");
  const draw = (k) =>
    mount(
      body,
      (
        {
          overview,
          errors: () => classErrors(r),
          residuals: () => regressionResiduals(r),
          importance: () => importanceView(r),
          calibration: () => calibrationView(r),
          cv: () => cvFolds(r.cv),
          learning: () => learningView(r.learningCurve),
          model: () => modelView(r),
        }[k] || overview
      )(r),
    );
  const bar = tabs(sections, "overview", draw);
  wrap.append(bar, body);
  draw("overview");
  return wrap;

  function overview() {
    return overviewView(r);
  }
}

function overviewView(r) {
  const ev = r.evaluation;
  const out = h(
    "div",
    { class: "stack" },
    card(
      "Test-set metrics",
      h(
        "div",
        { class: "stack" },
        metricGrid(ev.metrics, r.headline.metric),
        ev.accuracyCI
          ? h(
              "p",
              { class: "hint" },
              `Accuracy ${metricFmt(ev.accuracyCI.estimate)}, 95% bootstrap interval ${metricFmt(ev.accuracyCI.lower)} to ${metricFmt(ev.accuracyCI.upper)} (${ev.accuracyCI.iterations} resamples). Treat differences smaller than this as noise.`,
            )
          : null,
        ev.rmseCI
          ? h(
              "p",
              { class: "hint" },
              `RMSE ${metricFmt(ev.rmseCI.estimate)}, 95% bootstrap interval ${metricFmt(ev.rmseCI.lower)} to ${metricFmt(ev.rmseCI.upper)}.`,
            )
          : null,
      ),
    ),
  );
  if (r.task === "classification") {
    out.append(
      card(
        "Per class",
        table(
          [
            { label: "Class", render: (c) => h("b", null, c.label) },
            { label: "Precision", render: (c) => metricFmt(c.precision) },
            { label: "Recall", render: (c) => metricFmt(c.recall) },
            { label: "F1", render: (c) => metricFmt(c.f1) },
            { label: "Specificity", render: (c) => metricFmt(c.specificity) },
            { label: "Support", key: "support" },
            { label: "TP / FP / FN", render: (c) => `${c.tp} / ${c.fp} / ${c.fn}` },
          ],
          ev.report.perClass,
          { dense: true },
        ),
        { flat: true },
      ),
    );
    if (ev.operatingPoint)
      out.append(
        card(
          "At the chosen threshold",
          h(
            "div",
            { class: "stack" },
            h(
              "p",
              { class: "muted" },
              `Threshold ${metricFmt(ev.operatingPoint.threshold)}${ev.operatingPoint.calibrated ? " on calibrated probabilities" : ""}.`,
            ),
            h(
              "div",
              { class: "kvgrid" },
              ["precision", "recall", "f1", "specificity", "accuracy", "selectionRate"].map((k) =>
                h(
                  "div",
                  { class: "metric" },
                  h("b", null, metricFmt(ev.operatingPoint[k])),
                  h("span", null, k.replace(/([A-Z])/g, " $1").toLowerCase()),
                ),
              ),
            ),
            kv([
              ["True positives", ev.operatingPoint.tp],
              ["False positives", ev.operatingPoint.fp],
              ["True negatives", ev.operatingPoint.tn],
              ["False negatives", ev.operatingPoint.fn],
            ]),
          ),
        ),
      );
  } else {
    const res = ev.report.residuals;
    out.append(
      card(
        "Error summary",
        kv([
          ["Mean absolute error", metricFmt(ev.report.mae)],
          ["Median absolute error", metricFmt(ev.report.medianAE)],
          ["Worst error", metricFmt(ev.report.maxError)],
          ["Explained variance", metricFmt(ev.report.explainedVariance)],
          ["Adjusted R²", metricFmt(ev.report.adjustedR2)],
          ["Residual mean", metricFmt(res.mean)],
          ["Residual std", metricFmt(res.std)],
          ["Durbin-Watson", metricFmt(res.durbinWatson)],
          ["Normality test p", metricFmt(res.normalityP)],
        ]),
      ),
    );
    if (ev.conformal)
      out.append(
        callout(
          Math.abs(ev.conformal.observedCoverage - ev.conformal.targetCoverage) < 0.08
            ? "good"
            : "warn",
          h("b", null, "Prediction intervals. "),
          `Predictions come with ± ${metricFmt(ev.conformal.halfWidth)}. That should cover ${Math.round(ev.conformal.targetCoverage * 100)}% of cases; on the test rows it covered ${(ev.conformal.observedCoverage * 100).toFixed(1)}%.`,
        ),
      );
  }
  return out;
}

function classErrors(r) {
  const ev = r.evaluation;
  const rep = ev.report;
  const out = h("div", { class: "stack" });
  out.append(
    card(
      "Confusion matrix",
      h(
        "div",
        { class: "stack" },
        heatmap({
          rows: rep.confusion.labels,
          cols: rep.confusion.labels,
          values: rep.confusion.matrix,
          rowTitle: "actual",
          colTitle: "predicted",
          format: (v) => String(v),
          cell: 56,
        }),
        h(
          "p",
          { class: "hint" },
          "Rows are the true class, columns what the model predicted. Everything off the diagonal is a mistake.",
        ),
      ),
    ),
  );
  const cols = h("div", { class: "cols c2" });
  if (ev.roc)
    cols.append(
      box(
        null,
        curveChart({
          curves: [
            { name: "ROC", auc: ev.roc.auc, points: ev.roc.fpr.map((x, i) => [x, ev.roc.tpr[i]]) },
          ],
          title: "ROC curve",
          xLabel: "false positive rate",
          yLabel: "true positive rate",
        }),
      ),
    );
  if (ev.pr)
    cols.append(
      box(
        null,
        curveChart({
          curves: [
            {
              name: "Precision-recall",
              auc: ev.pr.ap,
              points: ev.pr.recall.map((x, i) => [x, ev.pr.precision[i]]),
            },
          ],
          title: "Precision-recall curve",
          xLabel: "recall",
          yLabel: "precision",
          diagonal: false,
        }),
      ),
    );
  if (cols.children.length) out.append(cols);
  if (ev.scoreHistogram) {
    const n = ev.scoreHistogram.bins;
    const edges = Array.from({ length: n + 1 }, (_, i) => i / n);
    out.append(
      card(
        "How the scores separate the classes",
        histogram({
          edges,
          groups: [
            { name: "actually negative", counts: ev.scoreHistogram.negative, color: PALETTE[2] },
            { name: "actually positive", counts: ev.scoreHistogram.positive, color: PALETTE[1] },
          ],
          xLabel: "predicted probability of the positive class",
          height: 210,
        }),
      ),
    );
  }
  return out;
}

function regressionResiduals(r) {
  const sc = r.evaluation.scatter;
  const res = r.evaluation.report.residuals;
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c2" },
      box(
        null,
        scatterChart({
          points: sc.map((p) => ({ x: p.actual, y: p.predicted })),
          title: "Predicted against actual",
          xLabel: "actual",
          yLabel: "predicted",
          diagonal: true,
          height: 300,
        }),
      ),
      box(
        null,
        scatterChart({
          points: sc.map((p) => ({ x: p.predicted, y: p.residual })),
          title: "Residual against predicted",
          xLabel: "predicted",
          yLabel: "actual minus predicted",
          height: 300,
        }),
      ),
    ),
    card(
      "Reading the residuals",
      h(
        "ul",
        { style: { margin: 0, paddingLeft: "18px" } },
        h(
          "li",
          null,
          `Mean residual ${metricFmt(res.mean)}: ${Math.abs(res.mean) < 0.05 * (res.std || 1) ? "no systematic bias." : "the model is consistently high or low."}`,
        ),
        h(
          "li",
          null,
          `Skewness ${metricFmt(res.skew)}, normality test p = ${metricFmt(res.normalityP)}: ${res.normalityP < 0.05 ? "errors are not normally distributed, so interval estimates based on normality would be off." : "errors look roughly normal."}`,
        ),
        h(
          "li",
          null,
          `Durbin-Watson ${metricFmt(res.durbinWatson)}: values far from 2 mean neighbouring errors are correlated, which usually points to missing structure.`,
        ),
      ),
    ),
  );
}

function importanceView(r) {
  const out = h("div", { class: "stack" });
  if (r.importance) {
    const imp = r.importance;
    out.append(
      card(
        "Permutation importance",
        h(
          "div",
          { class: "stack" },
          barChart({
            items: imp.importances.slice(0, 20).map((x) => ({
              label: `${x.feature}${x.significant ? "" : " (n.s.)"}`,
              value: x.importance,
              error: x.std,
              color: x.significant ? undefined : "#b9b3a4",
            })),
            format: metricFmt,
            xLabel: `drop in ${METRIC_LABEL[imp.metric] || imp.metric} when the column is shuffled`,
          }),
          h(
            "p",
            { class: "hint" },
            `Measured on ${imp.rows} test rows with ${imp.repeats} shuffles per column. Grey bars are not distinguishable from zero. Correlated columns share credit, so a low score does not prove a column is useless.`,
          ),
        ),
      ),
    );
  }
  if (r.nativeImportance?.length)
    out.append(
      card(
        "Model-internal importance",
        h(
          "div",
          { class: "stack" },
          barChart({
            items: r.nativeImportance
              .slice(0, 20)
              .map((x) => ({ label: x.feature, value: x.importance })),
            format: metricFmt,
          }),
          h(
            "p",
            { class: "hint" },
            "How much the algorithm itself relied on each input while training. It can overrate columns with many distinct values; compare it with permutation importance.",
          ),
        ),
      ),
    );
  return out;
}

function calibrationView(r) {
  const ev = r.evaluation;
  const pp = r.postprocessing;
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c2" },
      box(null, calibrationChart({ bins: ev.calibration.bins })),
      card(
        "How honest are the probabilities?",
        h(
          "div",
          { class: "stack" },
          kv([
            ["Expected calibration error", metricFmt(ev.calibration.ece)],
            ["Maximum calibration error", metricFmt(ev.calibration.mce)],
            ["Brier score", metricFmt(ev.metrics.brier)],
            ["Log loss", metricFmt(ev.metrics.log_loss)],
          ]),
          h(
            "p",
            { class: "hint" },
            "Points on the diagonal mean that when the model says 70%, it is right about 70% of the time.",
          ),
        ),
      ),
    ),
    pp?.calibration
      ? card(
          "Calibration methods tried",
          h(
            "div",
            { class: "stack" },
            barChart({
              items: Object.entries(pp.calibration).map(([k, v]) => ({
                label: k,
                value: v.ece,
                color: k === pp.calibratorKind ? undefined : "#b9b3a4",
              })),
              format: metricFmt,
              xLabel: "expected calibration error (lower is better)",
            }),
            callout("", `Chosen: ${pp.calibratorKind}.`),
          ),
        )
      : null,
    pp?.threshold
      ? card(
          "Decision threshold",
          kv([
            ["Criterion", pp.threshold.criterion],
            ["Chosen threshold", metricFmt(pp.threshold.value)],
            ["Hold-out precision", metricFmt(pp.threshold.holdout.precision)],
            ["Hold-out recall", metricFmt(pp.threshold.holdout.recall)],
            ["Hold-out F1", metricFmt(pp.threshold.holdout.f1)],
          ]),
        )
      : null,
  );
}

export function cvFolds(cv) {
  const keys = Object.keys(cv.summary);
  return h(
    "div",
    { class: "stack" },
    card(
      "Summary across folds",
      table(
        [
          { label: "Metric", render: (k) => METRIC_LABEL[k] || k },
          { label: "Mean", render: (k) => metricFmt(cv.summary[k].mean) },
          { label: "Std", render: (k) => metricFmt(cv.summary[k].std) },
          {
            label: "95% interval",
            render: (k) =>
              `${metricFmt(cv.summary[k].ci95[0])} to ${metricFmt(cv.summary[k].ci95[1])}`,
          },
          {
            label: "Range",
            render: (k) => `${metricFmt(cv.summary[k].min)} to ${metricFmt(cv.summary[k].max)}`,
          },
        ],
        keys,
        { dense: true },
      ),
      { flat: true },
    ),
    card(
      "Folds",
      table(
        [
          {
            label: "Fold",
            render: (f) => `${f.fold + 1}${f.repeat ? ` (repeat ${f.repeat + 1})` : ""}`,
          },
          { label: "Train rows", key: "nTrain" },
          { label: "Test rows", key: "nTest" },
          { label: "Fit", render: (f) => duration(f.fitMs) },
          ...keys.map((k) => ({
            label: METRIC_LABEL[k] || k,
            render: (f) => metricFmt(f.scores[k]),
          })),
        ],
        cv.folds,
        { dense: true },
      ),
      { flat: true },
    ),
    h(
      "p",
      { class: "hint" },
      "A wide spread between folds means the result depends heavily on which rows landed in the test set. Trust the mean less.",
    ),
  );
}

function learningView(lc) {
  return h(
    "div",
    { class: "stack" },
    box(
      "Learning curve",
      lineChart({
        series: [
          { name: "training score", points: lc.points.map((p) => [p.nTrain, p.train]) },
          {
            name: "validation score",
            points: lc.points.map((p) => [p.nTrain, p.validation]),
            band: lc.points.map((p) => [
              p.nTrain,
              p.validation - p.validationStd,
              p.validation + p.validationStd,
            ]),
          },
        ],
        xLabel: "training rows",
        yLabel: METRIC_LABEL[lc.metric] || lc.metric,
        height: 280,
        markers: true,
      }),
    ),
    callout("", h("b", null, "Diagnosis: "), lc.diagnosis),
  );
}

function modelView(r) {
  const hist = r.history;
  const out = h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c2" },
      card("Settings used", h("pre", { class: "code" }, JSON.stringify(r.params, null, 2))),
      card(
        "Data",
        kv([
          ["Task", r.task],
          ["Training rows", fmt.num(r.split?.train)],
          ["Test rows", fmt.num(r.split?.test)],
          ["Classes", r.classes?.join(", ")],
          ["Input columns", r.features.length],
        ]),
      ),
    ),
    card(
      "Input columns after preparation",
      h(
        "div",
        { class: "row wrap" },
        r.features.map((f) => h("span", { class: "colchip" }, f)),
      ),
    ),
  );
  if (Array.isArray(hist) && hist.length) {
    const keys = Object.keys(hist[0]).filter((k) => typeof hist[0][k] === "number");
    const xKey = keys.find((k) => ["epoch", "round", "trees"].includes(k)) || keys[0];
    out.append(
      card(
        "Training history",
        lineChart({
          series: keys
            .filter((k) => k !== xKey)
            .map((k, i) => ({
              name: k,
              color: colorOf(i),
              points: hist.map((p) => [p[xKey], p[k]]),
            })),
          xLabel: xKey,
          height: 240,
        }),
      ),
    );
  }
  return out;
}

// ---------------------------------------------------------------- tune
export function tuneResult(r, job) {
  const s = r.search;
  const trials = s.trials;
  const best = s.best;
  const running = [];
  let top = -Infinity;
  for (const t of trials) {
    top = Math.max(top, t.value);
    running.push(top);
  }
  const wrap = h(
    "div",
    { class: "stack" },
    callout(
      "good",
      h("b", null, `Best of ${s.completed} trials (${s.method}): `),
      `${METRIC_LABEL[s.metric] || s.metric} ${metricFmt(best.value)} ± ${metricFmt(best.std)} in cross-validation, with `,
      h("code", null, JSON.stringify(best.params)),
    ),
    h(
      "div",
      { class: "cols c2" },
      box(
        "Search progress",
        lineChart({
          series: [
            {
              name: "trial score",
              points: trials.map((t, i) => [i + 1, t.value]),
              color: PALETTE[0],
            },
            {
              name: "best so far",
              points: running.map((v, i) => [i + 1, v]),
              color: PALETTE[2],
              dashed: true,
            },
          ],
          xLabel: "trial",
          height: 240,
          markers: true,
        }),
      ),
      s.paramImportance?.length
        ? card(
            "Which settings mattered",
            barList(
              s.paramImportance.map((p) => ({
                label: p.param || p.name,
                value: p.importance ?? p.score ?? 0,
              })),
            ),
          )
        : card(
            "Trials",
            h("p", { class: "muted" }, "Too few trials to say which settings mattered."),
          ),
    ),
    card(
      "All trials",
      table(
        [
          { label: "#", render: (t) => t.id + 1 },
          { label: "Score", render: (t) => metricFmt(t.value), key: "value" },
          { label: "± std", render: (t) => metricFmt(t.std) },
          { label: "Fit", render: (t) => duration(t.fitMs) },
          {
            label: "Data share",
            render: (t) => (t.fraction < 1 ? `${Math.round(t.fraction * 100)}%` : "all"),
          },
          {
            label: "Settings",
            render: (t) => h("code", { class: "small" }, JSON.stringify(t.params)),
          },
        ],
        trials,
        { dense: true },
      ),
      { flat: true },
    ),
  );
  if (r.evaluation)
    wrap.append(
      h("h2", { style: { marginTop: "10px" } }, "The best settings, refit and tested"),
      supervisedResult(r, job),
    );
  return wrap;
}

// ---------------------------------------------------------------- automl
export function automlResult(r, job) {
  const a = r.automl;
  const wrap = h("div", { class: "stack" });
  wrap.append(
    callout(
      "good",
      h("b", null, `Chosen: ${a.selected}. `),
      `AutoML spent ${duration(a.elapsedMs)} and ranked ${a.leaderboard.length} candidates by cross-validated ${METRIC_LABEL[a.metric] || a.metric}.`,
    ),
  );
  wrap.append(
    card(
      "Leaderboard",
      h(
        "div",
        { class: "stack" },
        barChart({
          items: a.leaderboard.map((x) => ({
            label: `${x.rank}. ${x.label}`,
            value: x.score,
            error: x.std,
            color: x.label === a.selected ? undefined : "#b9b3a4",
          })),
          format: metricFmt,
        }),
        table(
          [
            { label: "Rank", key: "rank" },
            { label: "Model", render: (x) => h("b", null, x.label) },
            { label: "Algorithm", key: "algorithm" },
            { label: "Stage", render: (x) => badge(x.stage, x.stage === "tuned" ? "info" : "") },
            { label: "Score", render: (x) => metricFmt(x.score) },
            { label: "± std", render: (x) => metricFmt(x.std) },
            {
              label: "Over baseline",
              render: (x) =>
                x.improvementOverBaseline === null || x.improvementOverBaseline === undefined
                  ? ""
                  : `${x.improvementOverBaseline >= 0 ? "+" : ""}${metricFmt(x.improvementOverBaseline)}`,
            },
            { label: "Fit", render: (x) => duration(x.fitMs) },
            {
              label: "Settings",
              render: (x) => h("code", { class: "small" }, JSON.stringify(x.params)),
            },
          ],
          a.leaderboard,
          { dense: true },
        ),
      ),
    ),
  );
  if (a.ensemble)
    wrap.append(
      card(
        "Ensemble",
        h(
          "div",
          { class: "stack" },
          callout(
            a.ensemble.selected ? "good" : "",
            a.ensemble.selected
              ? "The ensemble beat every single model and became the result."
              : `The ensemble scored ${metricFmt(a.ensemble.oofScore)} out of fold and was not better than the best single model.`,
          ),
          barList(
            a.ensemble.members.map((m) => ({ label: m.label, value: m.weight * 100 })),
            { max: 100, unit: "%" },
          ),
        ),
      ),
    );
  if (a.notes?.length)
    wrap.append(
      callout(
        "",
        h(
          "ul",
          { style: { margin: 0, paddingLeft: "18px" } },
          a.notes.map((n) => h("li", null, n)),
        ),
      ),
    );
  wrap.append(
    h("h2", { style: { marginTop: "10px" } }, "The selected model on the held-out test rows"),
    supervisedResult(
      {
        ...r,
        algorithm: a.selected,
        params: r.params || a.leaderboard[0]?.params || {},
        features: r.features || [],
      },
      job,
    ),
  );
  return wrap;
}

// ---------------------------------------------------------------- cv comparison
export function cvResult(r) {
  const lb = r.leaderboard;
  return h(
    "div",
    { class: "stack" },
    callout(
      "good",
      h("b", null, `Best: ${r.best}. `),
      `Compared by ${METRIC_LABEL[r.metric] || r.metric}, ${r.higherIsBetter ? "higher" : "lower"} is better.`,
    ),
    card(
      "Cross-validated scores",
      h(
        "div",
        { class: "stack" },
        barChart({
          items: lb.map((x) => ({
            label: x.algorithm,
            value: x.mean,
            error: x.std,
            color: x.algorithm === r.best ? undefined : "#b9b3a4",
          })),
          format: metricFmt,
          xLabel: "mean ± standard deviation across folds",
        }),
        table(
          [
            { label: "Algorithm", render: (x) => h("b", null, x.algorithm) },
            { label: "Mean", render: (x) => metricFmt(x.mean) },
            { label: "Std", render: (x) => metricFmt(x.std) },
            {
              label: "95% interval",
              render: (x) => `${metricFmt(x.ci95[0])} to ${metricFmt(x.ci95[1])}`,
            },
            { label: "Fit time", render: (x) => duration(x.fitMs) },
          ],
          lb,
          { dense: true },
        ),
      ),
    ),
    r.comparisons?.length
      ? card(
          `Is ${r.best} really better?`,
          h(
            "div",
            { class: "stack" },
            table(
              [
                { label: "Against", key: "against" },
                { label: "Mean difference", render: (c) => metricFmt(c.meanDifference) },
                {
                  label: "Verdict",
                  render: (c) => badge(c.winner, /no significant/.test(c.winner) ? "warn" : "up"),
                },
              ],
              r.comparisons,
              { dense: true },
            ),
            h("p", { class: "hint" }, r.note),
          ),
        )
      : null,
  );
}
