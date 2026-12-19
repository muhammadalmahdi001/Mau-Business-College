// Viewers for unsupervised, time-series, text, reinforcement-learning and neural-network jobs.
import {
  h,
  svg,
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
import { metricFmt, duration } from "./forms.js";
import {
  lineChart,
  barChart,
  scatterChart,
  heatmap,
  histogram,
  box,
  colorOf,
  PALETTE,
  gridCanvas,
} from "./charts.js";

export function exploreResult(job, r) {
  switch (job.type) {
    case "cluster":
      return clusterResult(r);
    case "embed":
      return embedResult(r);
    case "anomaly":
      return anomalyResult(r);
    case "forecast":
      return forecastResult(r);
    case "nlp":
      return nlpResult(r);
    case "rl":
      return rlResult(r);
    case "playground":
      return playgroundResult(r);
    case "train_lm":
      return lmResult(r);
    case "notebook":
      return notebookResult(r);
    case "profile":
      return card(
        "Profile",
        h(
          "p",
          null,
          `Profiled ${fmt.num(r.profile.rows)} rows and ${r.profile.cols} columns. Open the dataset to read the full profile.`,
        ),
      );
    default:
      return card("Result", h("pre", { class: "code" }, JSON.stringify(r, null, 2)));
  }
}

// ---------------------------------------------------------------- clustering
function clusterResult(r) {
  const q = r.quality;
  const names = r.clusters.map((c) => `Cluster ${c.cluster}`);
  const wrap = h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c3" },
      stat(r.clusters.length, `clusters found with ${r.algorithm}`),
      stat(
        metricFmt(q.silhouette),
        "silhouette (1 is best, below 0.25 is weak)",
        q.silhouette < 0.25 ? "warnc" : "",
      ),
      stat(metricFmt(q.daviesBouldin), "Davies-Bouldin (lower is better)"),
    ),
  );
  if (r.selection?.rows?.length > 1) {
    const rows = r.selection.rows;
    wrap.append(
      card(
        "Choosing the number of clusters",
        h(
          "div",
          { class: "stack" },
          h(
            "div",
            { class: "cols c2" },
            box(
              "Silhouette by k",
              lineChart({
                series: [{ name: "silhouette", points: rows.map((x) => [x.k, x.silhouette]) }],
                xLabel: "clusters (k)",
                height: 200,
                markers: true,
              }),
            ),
            box(
              "Inertia by k (look for the elbow)",
              lineChart({
                series: [
                  { name: "inertia", color: PALETTE[1], points: rows.map((x) => [x.k, x.inertia]) },
                ],
                xLabel: "clusters (k)",
                height: 200,
                markers: true,
              }),
            ),
          ),
          r.selection.suggestions
            ? callout(
                "",
                h("b", null, "Suggestions: "),
                Object.entries(r.selection.suggestions)
                  .map(([k, v]) => `${k} says k = ${v}`)
                  .join(", "),
              )
            : null,
        ),
      ),
    );
  }
  if (r.projection)
    wrap.append(
      card(
        `The clusters in two dimensions (${r.projection.method})`,
        h(
          "div",
          { class: "stack" },
          scatterChart({
            points: r.projection.points.map((p) => ({
              x: p.x,
              y: p.y,
              c: p.cluster < 0 ? "#9d9ab0" : p.cluster,
            })),
            classNames: names,
            xLabel: `component 1 (${(r.projection.explained[0] * 100).toFixed(0)}% of variance)`,
            yLabel: `component 2 (${(r.projection.explained[1] * 100).toFixed(0)}%)`,
            height: 340,
          }),
          h(
            "p",
            { class: "hint" },
            "A flat picture of a many-dimensional space: clusters that overlap here may still be separate in the full data.",
          ),
        ),
      ),
    );
  wrap.append(
    card(
      "What makes each cluster different",
      h("div", { class: "cols" }, r.clusters.map(clusterCard)),
    ),
  );
  return wrap;
}

function clusterCard(c) {
  const categorical = Object.entries(c.columns).filter(([, v]) => v.top);
  const numeric = Object.entries(c.columns).filter(([, v]) => v.mean !== undefined);
  return h(
    "div",
    { class: "chart-box" },
    h(
      "h4",
      null,
      h("span", { class: "run-pill", style: { background: colorOf(c.cluster) } }),
      `Cluster ${c.cluster}`,
      " ",
      badge(`${c.size} rows, ${Math.round(c.share * 100)}%`),
    ),
    c.distinguishing.length
      ? barChart({
          items: c.distinguishing.map((d) => ({ label: d.column, value: d.liftSd })),
          format: metricFmt,
          xLabel: "difference from the overall mean, in standard deviations",
        })
      : h("p", { class: "muted" }, "Nothing stands out."),
    kv(
      numeric.map(([k, v]) => [k, `${fmt.num(v.mean, 2)} (overall ${fmt.num(v.overallMean, 2)})`]),
    ),
    ...categorical.map(([k, v]) =>
      h(
        "div",
        { class: "small" },
        h("b", null, `${k}: `),
        v.top.map((t) => `${t.value} ${Math.round(t.share * 100)}%`).join(", "),
      ),
    ),
  );
}

function embedResult(r) {
  const cat = r.colorBy?.type === "categorical";
  const labels = cat ? [...new Set(r.points.map((p) => p.color))] : null;
  const pts = r.points.map((p) => ({
    x: p.c[0],
    y: p.c[1],
    c: cat ? labels.indexOf(p.color) : 0,
    label: p.color !== null && p.color !== undefined ? String(p.color) : undefined,
  }));
  const wrap = h(
    "div",
    { class: "stack" },
    card(
      `${r.method.toUpperCase()} embedding of ${fmt.num(r.points.length)} rows`,
      h(
        "div",
        { class: "stack" },
        scatterChart({
          points: pts,
          classNames: labels,
          xLabel: "dimension 1",
          yLabel: "dimension 2",
          height: 360,
        }),
        r.colorBy ? h("p", { class: "hint" }, `Coloured by ${r.colorBy.name}.`) : null,
      ),
    ),
  );
  if (r.info?.explained)
    wrap.append(
      card(
        "Variance explained",
        h(
          "div",
          { class: "stack" },
          barChart({
            items: r.info.explained.map((v, i) => ({ label: `PC${i + 1}`, value: v * 100 })),
            format: (v) => `${v.toFixed(1)}%`,
          }),
          r.info.loadings?.length
            ? h(
                "div",
                null,
                h("h4", null, "What each component is made of"),
                table(
                  [
                    { label: "Component", key: "component" },
                    { label: "Share", render: (l) => `${(l.explainedRatio * 100).toFixed(1)}%` },
                    {
                      label: "Largest loadings",
                      render: (l) =>
                        h(
                          "span",
                          { class: "small mono" },
                          [...l.loadings]
                            .sort((a, b) => Math.abs(b.loading) - Math.abs(a.loading))
                            .slice(0, 4)
                            .map((x) => `${x.feature} ${x.loading.toFixed(2)}`)
                            .join(", "),
                        ),
                    },
                  ],
                  r.info.loadings,
                  { dense: true },
                ),
              )
            : null,
        ),
      ),
    );
  return wrap;
}

function anomalyResult(r) {
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c3" },
      stat(fmt.num(r.flagged), `of ${fmt.num(r.rows)} rows flagged`),
      stat(metricFmt(r.threshold), "score threshold"),
      stat(r.algorithm, "detector"),
    ),
    card(
      "Score distribution",
      histogram({
        edges: r.scoreHistogram.edges,
        groups: [{ name: "rows", counts: r.scoreHistogram.counts }],
        xLabel: "anomaly score (higher is stranger)",
        height: 200,
      }),
    ),
    card(
      "Most unusual rows",
      table(
        [
          { label: "Row", key: "row" },
          { label: "Score", render: (t) => metricFmt(t.score) },
          {
            label: "Why",
            render: (t) =>
              h(
                "div",
                { class: "small" },
                t.reasons.map((x) =>
                  h(
                    "div",
                    null,
                    `${x.column} = ${typeof x.value === "number" ? Number(x.value.toFixed(3)) : x.value} (${x.z >= 0 ? "+" : ""}${x.z.toFixed(1)} sd)`,
                  ),
                ),
              ),
          },
          {
            label: "Record",
            render: (t) =>
              h(
                "span",
                { class: "small mono" },
                Object.entries(t.record)
                  .map(([k, v]) => `${k}=${typeof v === "number" ? Number(v.toFixed(3)) : v}`)
                  .join("  "),
              ),
          },
        ],
        r.top,
        { dense: true },
      ),
      { flat: true },
    ),
  );
}

// ---------------------------------------------------------------- forecasting
function forecastResult(r) {
  const hist = r.history.values;
  const f = r.forecast;
  const tail = hist.slice(-Math.min(hist.length, Math.max(60, r.horizon * 6)));
  const start = hist.length - tail.length;
  const a = r.analysis;
  const best = [...r.comparison].sort((x, y) => x.mae - y.mae)[0];
  return h(
    "div",
    { class: "stack" },
    callout(
      "",
      h("b", null, `Forecast with ${r.method}. `),
      `${r.horizon} steps ahead, ${Math.round(r.level * 100)}% interval. Chosen by rolling-origin backtesting over ${best?.nFolds ?? "several"} folds.`,
    ),
    card(
      "History and forecast",
      lineChart({
        series: [
          { name: "history", color: PALETTE[6], points: tail.map((v, i) => [start + i, v]) },
          {
            name: "forecast",
            color: PALETTE[0],
            points: [[hist.length - 1, hist.at(-1)], ...f.map((p, i) => [hist.length + i, p.mean])],
            band: f.map((p, i) => [hist.length + i, p.lower, p.upper]),
          },
        ],
        xLabel: "time step",
        yLabel: r.valueColumn,
        height: 300,
      }),
    ),
    card(
      "Which method is best here?",
      h(
        "div",
        { class: "stack" },
        barChart({
          items: r.comparison.map((c) => ({
            label: c.method,
            value: c.mae,
            color: c.method === r.method ? undefined : "#b9b3a4",
          })),
          format: metricFmt,
          xLabel: "mean absolute error in backtesting (lower is better)",
        }),
        table(
          [
            { label: "Method", render: (c) => h("b", null, c.method) },
            { label: "MAE", render: (c) => metricFmt(c.mae) },
            { label: "RMSE", render: (c) => metricFmt(c.rmse) },
            { label: "sMAPE", render: (c) => metricFmt(c.smape) },
            { label: "MASE", render: (c) => metricFmt(c.mase) },
            { label: "Bias", render: (c) => metricFmt(c.bias) },
          ],
          r.comparison,
          { dense: true },
        ),
        h(
          "p",
          { class: "hint" },
          'MASE below 1 means the method beats a naive "same as last time" forecast. Anything above 1 is worse than naive.',
        ),
      ),
    ),
    h(
      "div",
      { class: "cols c2" },
      card(
        "Is the series stationary?",
        h(
          "div",
          { class: "stack" },
          callout(
            a.adf.stationary ? "good" : "warn",
            a.adf.stationary
              ? "The augmented Dickey-Fuller test rejects a unit root: the series is stationary."
              : "The test cannot reject a unit root: the series has a trend or wanders, so differencing is needed.",
          ),
          kv([
            ["ADF statistic", metricFmt(a.adf.statistic)],
            ["5% critical value", a.adf.critical["5%"]],
            ["Seasonal period", a.period > 1 ? `${a.period} (${a.periodSource})` : "none found"],
          ]),
        ),
      ),
      card(
        "Autocorrelation",
        h(
          "div",
          { class: "stack" },
          barChart({
            items: a.acf.slice(1, 25).map((v, i) => ({ label: `lag ${i + 1}`, value: v })),
            format: (v) => v.toFixed(2),
            title: "ACF",
          }),
          h(
            "p",
            { class: "hint" },
            "Bars beyond about ±0.13 for 240 points are significant. A slow decay means trend; spikes at a regular spacing mean seasonality.",
          ),
        ),
      ),
    ),
    r.changePoints?.changePoints?.length
      ? card(
          "Level shifts found",
          table(
            [
              { label: "From step", key: "start" },
              { label: "To step", key: "end" },
              { label: "Mean", render: (s) => metricFmt(s.mean) },
              { label: "Std", render: (s) => metricFmt(s.std) },
            ],
            r.changePoints.segments,
            { dense: true },
          ),
          { flat: true },
        )
      : null,
    r.anomalies?.length
      ? card(
          "Unusual points",
          table(
            [
              { label: "Step", render: (x) => x.index ?? x.t },
              { label: "Value", render: (x) => metricFmt(x.value) },
              { label: "Score", render: (x) => metricFmt(x.z ?? x.score) },
            ],
            r.anomalies,
            { dense: true },
          ),
          { flat: true },
        )
      : null,
  );
}

// ---------------------------------------------------------------- text
function nlpResult(r) {
  switch (r.op) {
    case "classify":
      return h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "cols c3" },
          stat(`${(r.accuracy * 100).toFixed(1)}%`, "accuracy on held-out text"),
          stat(metricFmt(r.macroF1), "macro F1"),
          stat(
            `${(r.majorityBaseline * 100).toFixed(0)}%`,
            "accuracy of always guessing the commonest class",
          ),
        ),
        card(
          "Per class",
          table(
            [
              { label: "Class", key: "label" },
              { label: "Precision", render: (c) => metricFmt(c.precision) },
              { label: "Recall", render: (c) => metricFmt(c.recall) },
              { label: "F1", render: (c) => metricFmt(c.f1) },
              { label: "Support", key: "support" },
            ],
            r.report.perClass,
            { dense: true },
          ),
          { flat: true },
        ),
        h(
          "div",
          { class: "cols c2" },
          r.termWeights.map((t) =>
            card(
              `Words and phrases that signal "${t.class}"`,
              barChart({
                items: t.top.slice(0, 12).map((x) => ({ label: x.term, value: x.weight })),
                format: metricFmt,
              }),
            ),
          ),
        ),
        r.errors?.length
          ? card(
              "Mistakes",
              table(
                [
                  { label: "Text", key: "text" },
                  { label: "Actual", key: "actual" },
                  { label: "Predicted", render: (e) => badge(e.predicted, "down") },
                ],
                r.errors,
                { dense: true },
              ),
              { flat: true },
            )
          : null,
      );
    case "search":
      return h(
        "div",
        { class: "stack" },
        r.results.map((q) =>
          card(
            `"${q.query}" in ${fmt.num(r.documents)} documents`,
            table(
              [
                { label: "Score", render: (x) => metricFmt(x.score) },
                { label: "Document", render: (x) => x.snippet },
                { label: "Row", key: "index" },
              ],
              q.hits,
              { dense: true },
            ),
            { flat: true },
          ),
        ),
      );
    case "keyphrases":
      return h(
        "div",
        { class: "stack" },
        r.documents.map((d) =>
          card(
            null,
            h(
              "div",
              { class: "stack", style: { gap: "6px" } },
              h("div", null, d.text),
              h(
                "div",
                { class: "row wrap" },
                d.keyphrases.map((k) => badge(`${k.phrase} ${metricFmt(k.score)}`, "info")),
              ),
            ),
          ),
        ),
      );
    case "embeddings":
      return card(
        `Word vectors learned from ${r.vocabulary} words`,
        h(
          "div",
          { class: "cols" },
          r.neighbours.map((n) =>
            h(
              "div",
              { class: "chart-box" },
              h("h4", null, n.word),
              table(
                [
                  { label: "Similar word", key: "word" },
                  { label: "Cosine", render: (s) => metricFmt(s.similarity) },
                ],
                n.similar,
                { dense: true },
              ),
            ),
          ),
        ),
      );
    case "ngram":
      return h(
        "div",
        { class: "stack" },
        card(
          "Language model by order",
          table(
            [
              { label: "Order", key: "order" },
              { label: "Train perplexity", render: (x) => metricFmt(x.trainPerplexity) },
              { label: "Test perplexity", render: (x) => metricFmt(x.testPerplexity) },
            ],
            r.results,
            { dense: true },
          ),
          { flat: true },
        ),
        card(
          "Sampled sentences",
          h(
            "ul",
            { style: { margin: 0, paddingLeft: "18px" } },
            r.samples.map((s) => h("li", null, s)),
          ),
        ),
        r.nextWords?.length
          ? card(
              "Most likely next words",
              barChart({
                items: r.nextWords.map((w) => ({ label: w.word, value: w.p * 100 })),
                format: (v) => `${v.toFixed(1)}%`,
              }),
            )
          : null,
      );
    case "bpe":
      return card(
        "Byte-pair encoding",
        h(
          "div",
          { class: "stack" },
          kv([
            ["Vocabulary", r.vocabulary],
            ["Characters per token", metricFmt(r.compressionChars)],
          ]),
          r.example
            ? h(
                "div",
                null,
                h("h4", null, `"${r.example.text}" becomes`),
                h(
                  "div",
                  { class: "row wrap" },
                  r.example.pieces.map((p, i) =>
                    h(
                      "span",
                      { class: "colchip", title: `id ${r.example.ids[i]}` },
                      JSON.stringify(p).slice(1, -1) || "␣",
                    ),
                  ),
                ),
              )
            : null,
          h(
            "p",
            { class: "hint" },
            "The merges are learned from the text: frequent pairs of symbols are joined first.",
          ),
        ),
      );
    default:
      return card("Result", h("pre", { class: "code" }, JSON.stringify(r, null, 2)));
  }
}

// ---------------------------------------------------------------- reinforcement learning
function movingAverage(values, w) {
  return values.map((_, i) => {
    const a = values.slice(Math.max(0, i - w + 1), i + 1);
    return a.reduce((s, v) => s + v, 0) / a.length;
  });
}

function rlResult(r) {
  if (r.env === "bandit") {
    return h(
      "div",
      { class: "stack" },
      card(
        "True arm payoffs",
        barChart({
          items: r.arms.map((p, i) => ({ label: `arm ${i}`, value: p })),
          format: (v) => v.toFixed(2),
        }),
      ),
      card(
        "Cumulative regret",
        h(
          "div",
          { class: "stack" },
          lineChart({
            series: r.results.map((x, i) => ({
              name: x.algorithm,
              color: colorOf(i),
              points: x.regretCurve.map((p) => [p.step, p.regret]),
            })),
            xLabel: "pulls",
            yLabel: "regret",
            height: 280,
          }),
          h(
            "p",
            { class: "hint" },
            "Regret is the reward lost by not always pulling the best arm. A curve that flattens means the strategy found it.",
          ),
        ),
      ),
      card(
        "How each strategy spent its pulls",
        table(
          [
            { label: "Strategy", render: (x) => h("b", null, x.algorithm) },
            { label: "Total regret", render: (x) => metricFmt(x.totalRegret) },
            {
              label: "Best arm chosen",
              render: (x) => `${(x.bestArmShare * 100).toFixed(1)}% of pulls`,
            },
            { label: "Pulls per arm", render: (x) => x.counts.join(" / ") },
            {
              label: "Estimated payoffs",
              render: (x) => x.estimates.map((e) => e.toFixed(2)).join(" / "),
            },
          ],
          r.results,
          { dense: true },
        ),
        { flat: true },
      ),
    );
  }
  if (r.env === "cartpole") {
    return h(
      "div",
      { class: "stack" },
      callout(
        r.final20 >= r.solvedThreshold ? "good" : "warn",
        h("b", null, `Average of the last 20 episodes: ${metricFmt(r.final20)}. `),
        `The task counts as solved at ${r.solvedThreshold}. Best single episode ${r.best}; greedy evaluation ${metricFmt(r.greedyEvaluation)}.`,
      ),
      card(
        "Episode return",
        lineChart({
          series: [
            { name: "return", color: "#b9b3a4", points: r.returns.map((v, i) => [i + 1, v]) },
            {
              name: "moving average",
              color: PALETTE[0],
              points: movingAverage(r.returns, 10).map((v, i) => [i + 1, v]),
            },
          ],
          xLabel: "episode",
          yLabel: "steps balanced",
          height: 260,
        }),
      ),
    );
  }
  const n = r.layout.length;
  const m = r.layout[0].length;
  const cells = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) cells.push({ i, j, ch: r.layout[i][j], s: i * m + j });
  const arrows = ["↑", "→", "↓", "←"];
  const maxV = Math.max(...r.V);
  const minV = Math.min(...r.V);
  const pathSet = new Set(r.greedyRollout.path);
  const board = h(
    "div",
    { style: { display: "grid", gridTemplateColumns: `repeat(${m}, 58px)`, gap: "3px" } },
    cells.map((c) => {
      const wall = c.ch === "#";
      const t = (r.V[c.s] - minV) / (maxV - minV || 1);
      return h(
        "div",
        {
          style: {
            width: "58px",
            height: "58px",
            borderRadius: "6px",
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            background: wall ? "#3b3950" : `rgba(74,63,181,${0.08 + t * 0.55})`,
            color: wall ? "#fff" : "var(--ink)",
            outline: pathSet.has(c.s) ? "2px solid var(--c2)" : "none",
            fontSize: "12px",
          },
          title: `state ${c.s}: value ${r.V[c.s].toFixed(2)}`,
        },
        wall
          ? ""
          : h(
              "div",
              null,
              h(
                "div",
                { style: { fontSize: "22px", lineHeight: 1 } },
                c.ch === "G" || c.ch === "T" ? c.ch : arrows[r.policy[c.s]],
              ),
              h("div", { class: "small", style: { opacity: 0.8 } }, r.V[c.s].toFixed(2)),
            ),
      );
    }),
  );
  return h(
    "div",
    { class: "stack" },
    callout(
      r.greedyRollout.reachedGoal ? "good" : "warn",
      h(
        "b",
        null,
        r.greedyRollout.reachedGoal
          ? "The learned policy reaches the goal. "
          : "The learned policy does not reach the goal. ",
      ),
      `Total reward ${metricFmt(r.greedyRollout.total)} over ${r.greedyRollout.path.length - 1} moves. It agrees with the optimal policy in ${(r.policyAgreement * 100).toFixed(0)}% of states.`,
    ),
    h(
      "div",
      { class: "cols c2" },
      card(
        "Learned policy and state values",
        h(
          "div",
          { class: "stack" },
          board,
          h(
            "p",
            { class: "hint" },
            "Arrows are the best action in each cell, numbers the estimated value. G is the goal, T a trap, # a wall; the orange outline is the path the greedy policy follows.",
          ),
        ),
      ),
      box(
        "Return per episode",
        lineChart({
          series: [
            { name: "return", color: "#b9b3a4", points: r.returns.map((v, i) => [i + 1, v]) },
            {
              name: "moving average",
              color: PALETTE[0],
              points: movingAverage(r.returns, 10).map((v, i) => [i + 1, v]),
            },
          ],
          xLabel: "episode",
          height: 260,
        }),
      ),
    ),
  );
}

// ---------------------------------------------------------------- neural network playground and language model
function playgroundResult(r) {
  const n = r.gridSize;
  const f = r.final;
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c3" },
      stat(`${(f.testAcc * 100).toFixed(1)}%`, "test accuracy"),
      stat(metricFmt(f.testLoss), "test loss"),
      stat(r.parameters, `parameters, layers ${r.architecture.join(" → ")}`),
    ),
    h(
      "div",
      { class: "cols c2" },
      card(
        "Decision boundary with the data",
        h(
          "div",
          { class: "stack" },
          h(
            "div",
            { style: { position: "relative", maxWidth: "420px" } },
            gridCanvas({ n, values: r.grid.map((p) => (p > 0.5 ? 1 : 0)), probs: r.grid }),
            pointOverlay(r),
          ),
          h(
            "p",
            { class: "hint" },
            "Dots with a dark outline are test points the network never trained on.",
          ),
        ),
      ),
      box(
        "Loss and accuracy by epoch",
        lineChart({
          series: [
            {
              name: "training loss",
              color: PALETTE[0],
              points: r.history.map((e) => [e.epoch, e.trainLoss]),
            },
            {
              name: "test loss",
              color: PALETTE[1],
              points: r.history.map((e) => [e.epoch, e.testLoss]),
            },
          ],
          xLabel: "epoch",
          height: 220,
        }),
        lineChart({
          series: [
            {
              name: "training accuracy",
              color: PALETTE[2],
              points: r.history.map((e) => [e.epoch, e.trainAcc]),
            },
            {
              name: "test accuracy",
              color: PALETTE[3],
              points: r.history.map((e) => [e.epoch, e.testAcc]),
            },
          ],
          xLabel: "epoch",
          height: 220,
          yMax: 1,
        }),
      ),
    ),
  );
}

function pointOverlay(r) {
  const el = svg("svg", {
    viewBox: "0 0 100 100",
    style: "position:absolute;inset:0;width:100%;height:100%",
  });
  const dots = [
    ...r.train.map((p) => ({ ...p, t: "train" })),
    ...r.test.map((p) => ({ ...p, t: "test" })),
  ];
  el.innerHTML = dots
    .map((p) => {
      const x = ((p.x - r.bounds.lo[0]) / (r.bounds.hi[0] - r.bounds.lo[0])) * 100;
      const y = 100 - ((p.y - r.bounds.lo[1]) / (r.bounds.hi[1] - r.bounds.lo[1])) * 100;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${p.t === "train" ? 1.2 : 1.5}" fill="${PALETTE[p.c % PALETTE.length]}" stroke="${p.t === "test" ? "#1f1d2b" : "#fff"}" stroke-width="0.4"/>`;
    })
    .join("");
  return el;
}

function lmResult(r) {
  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "cols c3" },
      stat(
        metricFmt(r.finalPerplexity),
        `perplexity (random guessing would be ${r.uniformPerplexity})`,
      ),
      stat(metricFmt(r.finalValLoss), "validation loss"),
      stat(fmt.num(r.parameters), `parameters, ${r.tokens} tokens in the vocabulary`),
    ),
    callout("", r.note),
    card("Text the model wrote after training", h("pre", { class: "code" }, r.finalSample)),
    r.samples?.length
      ? card(
          "Samples during training",
          h(
            "div",
            { class: "stack" },
            r.samples.map((s) =>
              h(
                "div",
                null,
                h("div", { class: "small muted" }, `step ${s.step}`),
                h("pre", { class: "code" }, s.text),
              ),
            ),
          ),
        )
      : null,
  );
}

function notebookResult(r) {
  return h(
    "div",
    { class: "stack" },
    r.error
      ? callout(
          "bad",
          h("b", null, "The code raised an error. "),
          typeof r.error === "string" ? r.error : r.error.message || JSON.stringify(r.error),
        )
      : callout("good", "The code ran to completion."),
    card("Printed output", h("pre", { class: "code" }, r.output || "(nothing was printed)"), {
      actions: r.truncated ? badge("output truncated", "warn") : null,
    }),
    card(
      "Returned value",
      h("pre", { class: "code" }, JSON.stringify(r.value, null, 2) ?? "undefined"),
    ),
  );
}
