// Glossary: plain-language definitions for the metrics and terms that appear in results, limited to the metrics
// this service actually reports (read from its capabilities).
import { h, mount, field, card, pageHead, empty, badge, table } from "./kit.js";
import { capabilities } from "./forms.js";

const DEFINITIONS = {
  accuracy: [
    "Share of predictions that were right.",
    "Misleading when one class is much more common than the others: always guessing the common class can score high.",
  ],
  balanced_accuracy: [
    "Average of the recall of each class.",
    "Treats every class as equally important, so it is not fooled by class imbalance.",
  ],
  f1_macro: [
    "F1 score for each class, averaged with equal weight.",
    "F1 is the balance of precision and recall. Macro averaging means rare classes count as much as common ones.",
  ],
  f1_weighted: [
    "F1 score for each class, averaged by how many rows each class has.",
    "Closer to accuracy than macro F1 is.",
  ],
  f1_micro: [
    "F1 computed over all predictions pooled together.",
    "For single-label problems this equals accuracy.",
  ],
  precision_macro: [
    "When the model says a class, how often it is right, averaged over classes.",
    "Low precision means many false alarms.",
  ],
  recall_macro: [
    "Of the rows that really are a class, how many the model finds, averaged over classes.",
    "Low recall means missed cases.",
  ],
  mcc: [
    "Matthews correlation coefficient: a single score from -1 to 1 using all four cells of the confusion matrix.",
    "0 is no better than chance, 1 is perfect. Works well on imbalanced data.",
  ],
  kappa: [
    "Cohen's kappa: agreement beyond what chance alone would give.",
    "0 is chance level, 1 is perfect agreement.",
  ],
  roc_auc: [
    "Chance that a random positive row scores higher than a random negative one.",
    "0.5 is chance, 1 is perfect. Measures ranking quality, not whether probabilities are honest.",
  ],
  average_precision: [
    "Area under the precision-recall curve.",
    "More informative than ROC AUC when positives are rare.",
  ],
  log_loss: [
    "How surprised the model is by the true answers, using its stated probabilities.",
    "Lower is better. Punishes confident wrong answers heavily.",
  ],
  brier: [
    "Mean squared difference between predicted probability and what happened.",
    "Lower is better. Combines accuracy and calibration.",
  ],
  rmse: [
    "Square root of the average squared error, in the units of the target.",
    "Lower is better. Large mistakes count extra.",
  ],
  mae: [
    "Average size of the error, in the units of the target.",
    "Lower is better. Easy to read, less sensitive to outliers than RMSE.",
  ],
  medae: [
    "The middle error: half the predictions are closer than this.",
    "Ignores a few very bad predictions.",
  ],
  r2: [
    "Share of the target's variation the model explains, compared with always predicting the mean.",
    "1 is perfect, 0 is no better than the mean, below 0 is worse than the mean.",
  ],
  mape: [
    "Average error as a percentage of the true value.",
    "Breaks down when true values are near zero.",
  ],
  smape: ["A symmetric version of percentage error.", "Bounded and steadier than MAPE near zero."],
};

const TERMS = [
  [
    "Held-out test set",
    "Rows the model never saw while learning. Scores on them estimate how it will do on new data.",
  ],
  [
    "Cross-validation",
    "Training and testing several times on different splits, so one lucky or unlucky split cannot mislead you.",
  ],
  [
    "Overfitting",
    "Learning the quirks of the training rows instead of the pattern. Shows up as a training score far above the validation score.",
  ],
  [
    "Data leakage",
    "A column that gives away the answer but would not be known at prediction time. Makes scores look great and models useless.",
  ],
  ["Calibration", "Whether a stated 70% really means right about 70% of the time."],
  [
    "Population stability index (PSI)",
    "How much a column's distribution moved between two datasets. Under 0.1 is stable, over 0.25 is a large shift.",
  ],
  ["Demographic parity", "Every group receives the positive outcome at the same rate."],
  [
    "Equal opportunity",
    "Among rows that really deserve the positive outcome, every group is found at the same rate.",
  ],
  [
    "Four-fifths rule",
    "A common screening test: the lowest group's selection rate should be at least 80% of the highest.",
  ],
  [
    "SHAP value",
    "A fair share of one prediction credited to each input column, adding up exactly to the prediction.",
  ],
  [
    "Partial dependence",
    "The model's average prediction as one column is varied while the others keep their real values.",
  ],
  [
    "Silhouette score",
    "How well each row sits in its own cluster compared with the next nearest one, from -1 to 1.",
  ],
  [
    "Perplexity",
    "For a language model, how many equally likely next tokens it is choosing between on average. Lower is better.",
  ],
  ["Regret", "In a bandit problem, the reward lost by not always choosing the best option."],
  [
    "Learning curve",
    "Training and validation scores as the training set grows. A gap that stays wide means more data may help; two low curves mean the model is too simple.",
  ],
  [
    "Confidence interval",
    "The range a measured score could plausibly fall in if you repeated the experiment. Differences smaller than the interval are noise.",
  ],
  [
    "Stationary series",
    "A time series whose average and spread do not drift, which most forecasting methods assume.",
  ],
  [
    "Autocorrelation",
    "How strongly a series resembles itself some number of steps earlier. Spikes at regular spacing reveal seasonality.",
  ],
  [
    "Counterfactual",
    "The smallest change to one row that would flip the model's prediction. It describes the model, not what is possible in real life.",
  ],
  [
    "Class imbalance",
    "One outcome is far more common than another. Accuracy looks good while the rare class is missed; check recall and F1 instead.",
  ],
  [
    "Hyperparameter",
    "A setting chosen before training, such as tree depth or learning rate, as opposed to values the model learns itself.",
  ],
  [
    "Ensemble",
    "Several models whose predictions are combined, usually steadier than any one of them.",
  ],
  [
    "Shadow deployment",
    "A new model version receives real requests but its answers are only recorded, never returned, so it can be compared safely.",
  ],
];

export async function glossaryPage() {
  const caps = await capabilities();
  const page = h("div", { class: "page stack" });
  const body = h("div", { class: "stack" });
  const search = field("Search", { type: "search", placeholder: "Metric or term" });
  const draw = () => {
    const q = search.get().trim().toLowerCase();
    const metrics = Object.entries(caps.metrics).filter(
      ([name, spec]) =>
        !q ||
        `${name} ${DEFINITIONS[name]?.join(" ") || ""} ${spec.task}`.toLowerCase().includes(q),
    );
    const terms = TERMS.filter(([t, d]) => !q || `${t} ${d}`.toLowerCase().includes(q));
    mount(
      body,
      card(
        "Metrics this service reports",
        metrics.length
          ? table(
              [
                {
                  label: "Metric",
                  render: ([name]) => h("code", null, name),
                  sort: ([name]) => name,
                },
                {
                  label: "Used for",
                  render: ([, spec]) => badge(spec.task === "any" ? "any task" : spec.task, "info"),
                },
                {
                  label: "Better when",
                  render: ([, spec]) =>
                    spec.higherIsBetter === false || spec.lowerIsBetter ? "lower" : "higher",
                },
                {
                  label: "What it means",
                  render: ([name]) =>
                    DEFINITIONS[name]
                      ? h(
                          "div",
                          null,
                          h("div", null, DEFINITIONS[name][0]),
                          h("div", { class: "small muted" }, DEFINITIONS[name][1]),
                        )
                      : h("span", { class: "muted" }, "No description written yet."),
                  sortable: false,
                },
              ],
              metrics,
              { dense: true },
            )
          : empty("No metric matches"),
        { flat: metrics.length > 0 },
      ),
      card(
        "Terms",
        terms.length
          ? h(
              "dl",
              { class: "kv" },
              ...terms.flatMap(([t, d]) => [h("dt", null, t), h("dd", null, d)]),
            )
          : empty("No term matches"),
      ),
    );
  };
  search.input.addEventListener("input", draw);
  page.append(
    pageHead(
      "How to read the numbers",
      "Plain-language definitions for what appears in results. The metric list comes from the service, so it matches what jobs report.",
    ),
    h("div", { style: { maxWidth: "320px" } }, search.node),
    body,
  );
  draw();
  return page;
}
