import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { labName, relTime, dateTime } from "../lib/format.mjs";
import { navigate } from "../lib/router.mjs";
import { fail as toastFail } from "../lib/toast.mjs";
import { pageHead, statCard, emptyState } from "../components/ui.mjs";

export const title = "Quizzes";

export async function render() {
  const data = await api.quizzes();
  const placement = data.quizzes.find((q) => q.kind === "placement");
  const tracks = data.quizzes.filter((q) => q.kind === "track");
  let filter = "all";
  const grid = h("div", { class: "grid cols-3" });
  const chips = h("div", { class: "chips mb-4" });

  async function begin(q) {
    try {
      await api.startQuiz(q.id);
      navigate(`/quiz/${encodeURIComponent(q.id)}`);
    } catch (e) {
      toastFail("Could not start the quiz", e.message);
    }
  }

  function card(q) {
    const state = q.passed
      ? ["ok", q.perfect ? "Full marks" : "Passed"]
      : q.attempts
        ? ["warn", "Not passed yet"]
        : ["", "Not taken"];
    return h(
      "div",
      { class: "card track-card" },
      h(
        "div",
        { class: "row between" },
        h(
          "div",
          { class: "row gap-1" },
          q.labs.map((l) => h("span", { class: "badge brand" }, l.replace(/LAB$/, ""))),
        ),
        h("span", { class: ["badge", state[0]] }, state[1]),
      ),
      h("h3", null, q.title),
      h("p", null, `${q.questions} questions · pass mark ${data.passPct}%`),
      q.best !== null &&
        h(
          "div",
          { class: "small mut-2" },
          `Best ${q.best}% · ${q.attempts} attempt${q.attempts === 1 ? "" : "s"}${q.lastAt ? ` · last ${relTime(q.lastAt)}` : ""}`,
        ),
      h(
        "div",
        { class: "row", style: { marginTop: "auto" } },
        h(
          "button",
          { class: "btn primary sm", onClick: () => begin(q) },
          icon("play", { size: 13 }),
          q.inProgress ? "Resume" : q.attempts ? "Retake" : "Start",
        ),
        q.trackId &&
          h("a", { class: "btn sm ghost", href: `#/tracks/${q.trackId}` }, "Study the track"),
      ),
    );
  }

  function draw() {
    chips.replaceChildren(
      ...[
        ["all", "All"],
        ["todo", "Not passed"],
        ["passed", "Passed"],
      ].map(([k, l]) =>
        h(
          "button",
          {
            class: "chip",
            "aria-pressed": String(filter === k),
            onClick: () => {
              filter = k;
              draw();
            },
          },
          l,
        ),
      ),
    );
    const list = tracks.filter((q) => filter === "all" || (filter === "passed") === q.passed);
    grid.replaceChildren(
      ...(list.length ? list.map(card) : [h("p", { class: "mut" }, "Nothing here.")]),
    );
  }
  draw();

  const placeBox = h(
    "div",
    { class: "card mb-4" },
    h(
      "div",
      { class: "card-body row" },
      h(
        "div",
        { style: { flex: 1, minWidth: "240px" } },
        h("h2", null, "Not sure where to start?"),
        h(
          "p",
          { class: "mut-2", style: { margin: 0 } },
          `The placement check asks one question from each track (${placement.questions} in all) and suggests where to begin. It is a rough guide and earns no XP.`,
        ),
        placement.best !== null &&
          h(
            "p",
            { class: "small mut mt-2", style: { marginBottom: 0 } },
            `Last result ${placement.best}% · ${relTime(placement.lastAt)}`,
          ),
      ),
      h(
        "button",
        { class: "btn primary lg", onClick: () => begin(placement) },
        placement.inProgress ? "Resume placement check" : "Take the placement check",
      ),
    ),
  );

  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Quizzes",
      sub: "Short quizzes for each learning track. Answers and explanations appear after you submit.",
      actions: [h("a", { class: "btn", href: "#/quiz-history" }, "Attempt history")],
    }),
    h(
      "div",
      { class: "grid cols-3 mb-4" },
      statCard({
        label: "Passed",
        value: data.counts.passed,
        sub: `of ${tracks.length} track quizzes`,
        iconName: "check-circle",
      }),
      statCard({ label: "Full marks", value: data.counts.perfect, iconName: "award" }),
      statCard({ label: "Attempts", value: data.counts.attempts, iconName: "repeat" }),
    ),
    placeBox,
    chips,
    grid,
  );
}
