import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { radar } from "../lib/charts.mjs";
import { labName, labShort, num } from "../lib/format.mjs";
import { skillRows, band, WEIGHTS } from "../lib/skills.mjs";
import { pageHead, progressBar, emptyState } from "../components/ui.mjs";

export const title = "Skills map";

export async function render() {
  const [o, q] = await Promise.all([api.overview(), api.quizzes()]);
  const rows = skillRows(o.stats.labs, q.quizzes);
  if (!o.stats.totalRuns)
    return h(
      "div",
      { class: "page narrow" },
      pageHead({ title: "Skills map" }),
      emptyState({
        iconName: "target",
        title: "Your map starts with your first run",
        body: "It combines how much of each lab you have tried, how often you practise, and your quiz results.",
        action: h("a", { class: "btn primary", href: "#/labs" }, "Browse labs"),
      }),
    );
  const top = rows.filter((r) => r.score > 0).slice(0, 8);
  const axes = (top.length >= 3 ? top : rows.slice(0, 6)).map((r) => ({
    label: labShort(r.lab),
    value: r.score,
  }));
  const bar = (r) =>
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card-body stack-sm" },
        h(
          "div",
          { class: "row between" },
          h("a", { href: `#/labs/${r.lab}`, style: { fontWeight: 650 } }, labName(r.lab)),
          h(
            "span",
            { class: ["badge", r.score >= 55 ? "ok" : r.score >= 25 ? "info" : ""] },
            `${band(r.score)} · ${r.score}`,
          ),
        ),
        progressBar(r.score, { cls: r.score >= 80 ? "ok" : "", label: `${labName(r.lab)} score` }),
        h(
          "div",
          { class: "small mut-2" },
          `Tried ${r.tried}/${r.total} features (${Math.round(r.coverage)}%) · ${num(r.runs)} runs · quiz ${r.quiz === null ? "not taken" : `${Math.round(r.quiz)}%`}`,
        ),
      ),
    );
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Skills map",
      sub: "Where your practice is strongest, and where to spend your next hour.",
    }),
    h(
      "div",
      { class: "grid cols-2 mb-4" },
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "Strongest areas")),
        h("div", { class: "card-body center" }, radar({ axes, label: "Skill score by lab" })),
      ),
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "How the score is built")),
        h(
          "div",
          { class: "card-body stack-sm" },
          h("p", null, "Each lab score blends three things you have really done:"),
          h(
            "ul",
            null,
            h(
              "li",
              null,
              h("strong", null, `Coverage (${WEIGHTS.coverage * 100}%)`),
              ": the share of the lab’s features you have tried.",
            ),
            h(
              "li",
              null,
              h("strong", null, `Depth (${WEIGHTS.depth * 100}%)`),
              ": repeat practice, with two runs per feature counting as full marks.",
            ),
            h(
              "li",
              null,
              h("strong", null, `Quiz (${WEIGHTS.quiz * 100}%)`),
              ": your best scores on the track quizzes in that lab. Left out until you take one.",
            ),
          ),
          h(
            "div",
            { class: "callout" },
            "This is a practice guide, not an assessment. It shows effort and recall in the lab, not workplace competence.",
          ),
          h("a", { class: "btn", href: "#/quizzes" }, "Take a quiz to sharpen it"),
        ),
      ),
    ),
    h("h2", { class: "mb-3" }, "By lab"),
    h("div", { class: "grid cols-3" }, rows.map(bar)),
  );
}
