import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { clock, dateTime } from "../lib/format.mjs";
import { barChart } from "../lib/charts.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Quiz history";

export async function render() {
  const [{ results }, { quizzes }] = await Promise.all([api.quizHistory(), api.quizzes()]);
  const names = new Map(quizzes.map((q) => [q.id, q.title]));
  if (!results.length)
    return h(
      "div",
      { class: "page narrow" },
      pageHead({
        title: "Quiz history",
        crumbs: [{ label: "Quizzes", href: "#/quizzes" }, { label: "History" }],
      }),
      emptyState({
        iconName: "help",
        title: "No attempts yet",
        body: "Your quiz results appear here.",
        action: h("a", { class: "btn primary", href: "#/quizzes" }, "Take a quiz"),
      }),
    );
  const recent = results.slice(0, 12).reverse();
  return h(
    "div",
    { class: "page narrow" },
    pageHead({
      title: "Quiz history",
      sub: `${results.length} attempt${results.length === 1 ? "" : "s"} recorded.`,
      crumbs: [{ label: "Quizzes", href: "#/quizzes" }, { label: "History" }],
    }),
    h(
      "div",
      { class: "card mb-4" },
      h("div", { class: "card-head" }, h("h2", null, "Latest scores")),
      h(
        "div",
        { class: "card-body" },
        barChart({
          data: recent.map((r, i) => ({
            label: String(i + 1),
            value: r.pct,
            colour: r.pass ? "var(--ok)" : "var(--warn)",
          })),
          height: 180,
          label: "Recent quiz scores",
          format: (v) => `${v}%`,
        }),
      ),
    ),
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          null,
          h(
            "thead",
            null,
            h(
              "tr",
              null,
              ["When", "Quiz", "Score", "Result", "Time"].map((x, i) =>
                h("th", { class: i === 2 || i === 4 ? "num" : "" }, x),
              ),
            ),
          ),
          h(
            "tbody",
            null,
            results.map((r) =>
              h(
                "tr",
                null,
                h("td", null, dateTime(r.at)),
                h("td", null, h("a", { href: "#/quizzes" }, names.get(r.quizId) || r.quizId)),
                h("td", { class: "num" }, `${r.pct}% (${r.correct}/${r.total})`),
                h(
                  "td",
                  null,
                  h(
                    "span",
                    { class: ["badge", r.pass ? "ok" : "warn"] },
                    r.pass ? "Passed" : "Not passed",
                  ),
                ),
                h("td", { class: "num" }, clock(r.seconds)),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
