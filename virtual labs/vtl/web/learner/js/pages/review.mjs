// Spaced review session: one card at a time, rated 0-5 (SM-2). Cards come from features the
// learner has run successfully; the server schedules the next date.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { dateOnly, num } from "../lib/format.mjs";
import { barChart } from "../lib/charts.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { bind } from "../lib/shortcuts.mjs";
import { emptyState, pageHead, statCard, progressBar } from "../components/ui.mjs";

export const title = "Spaced review";
let unbinders = [];

const LABELS = [
  ["0", "Blank", "I could not remember how"],
  ["1", "Lost", "I needed the answer"],
  ["2", "Shaky", "I got it wrong"],
  ["3", "Got it", "With real effort"],
  ["4", "Good", "After a pause"],
  ["5", "Easy", "Instantly"],
];

export async function render() {
  let q = await api.reviews();
  const wrap = h("div", { class: "page narrow" });
  let index = 0;
  let answered = 0;
  let showing = false;

  function stats() {
    return h(
      "div",
      { class: "grid cols-3 mb-4" },
      statCard({
        label: "Due now",
        value: q.due.length - index,
        iconName: "brain",
        sub: `${q.doneToday + answered} done today`,
      }),
      statCard({
        label: "In your queue",
        value: q.total,
        iconName: "layers",
        sub: "features you can review",
      }),
      statCard({
        label: "Recalled",
        value: q.retention === null ? "–" : `${q.retention}%`,
        iconName: "target",
        sub: "last three ratings per card",
      }),
    );
  }

  function finished() {
    return h(
      "div",
      null,
      stats(),
      h(
        "div",
        { class: "card" },
        emptyState({
          iconName: "check-circle",
          title: q.due.length
            ? "Session complete"
            : q.total
              ? "Nothing due today"
              : "No review cards yet",
          body: q.total
            ? "Come back tomorrow. Cards return just before you would forget them."
            : "Run any feature successfully and it joins your review queue automatically.",
          action: h(
            "a",
            { class: "btn primary", href: q.total ? "#/labs" : "#/labs" },
            q.total ? "Practise something new" : "Browse labs",
          ),
        }),
      ),
      q.upcoming.length
        ? h(
            "div",
            { class: "card mt-4" },
            h("div", { class: "card-head" }, h("h2", null, "Coming up")),
            h(
              "div",
              { class: "card-body" },
              barChart({
                data: q.upcoming.map((u) => ({ label: u.day.slice(5), value: u.n })),
                height: 180,
                label: "Cards due per day",
              }),
            ),
          )
        : null,
    );
  }

  async function rate(quality) {
    const card = q.due[index];
    try {
      const c = await api.rate(card.featureId, quality);
      answered++;
      index++;
      showing = false;
      app.set({ dueReviews: Math.max(0, q.due.length - index) });
      toastOk(`Next review in ${c.interval} day${c.interval === 1 ? "" : "s"}`, card.featureId);
      draw();
    } catch (e) {
      toastFail("Could not save rating", e.message);
    }
  }

  function draw() {
    if (index >= q.due.length) {
      wrap.replaceChildren(pageHead({ title: "Spaced review" }), finished());
      return;
    }
    const c = q.due[index];
    const body = showing
      ? h(
          "div",
          null,
          h("p", { class: "mut-2" }, "Try the feature again from memory, then rate how it went."),
          h(
            "div",
            { class: "rating-row mt-3" },
            LABELS.map(([n, name, tip]) =>
              h(
                "button",
                { class: "btn", title: tip, onClick: () => rate(Number(n)) },
                h("b", null, n),
                name,
              ),
            ),
          ),
          h(
            "p",
            { class: "small mut mt-3" },
            "Keys 0–5 also work. Under 3 brings the card back tomorrow.",
          ),
        )
      : h(
          "div",
          { class: "row", style: { justifyContent: "center" } },
          h(
            "a",
            { class: "btn primary lg", href: `#/feature/${c.featureId}`, target: "_self" },
            icon("play", { size: 16 }),
            "Open and practise",
          ),
          h(
            "button",
            {
              class: "btn lg",
              onClick: () => {
                showing = true;
                draw();
              },
            },
            "I have practised, rate it",
          ),
        );
    wrap.replaceChildren(
      pageHead({
        title: "Spaced review",
        sub: `${q.due.length - index} card${q.due.length - index === 1 ? "" : "s"} to go`,
      }),
      stats(),
      progressBar((index / q.due.length) * 100, { label: "Session progress" }),
      h(
        "div",
        { class: "card mt-4 flashcard" },
        h("div", { class: "fid" }, c.featureId),
        h("h2", null, c.title),
        h(
          "div",
          { class: "small mut mb-4" },
          `Due ${dateOnly(c.due)} · reviewed ${c.reps} time${c.reps === 1 ? "" : "s"} · ease ${c.ease}${c.lapses ? ` · lapsed ${c.lapses}×` : ""}`,
        ),
        body,
      ),
    );
  }
  draw();
  unbinders = [0, 1, 2, 3, 4, 5].map((n) =>
    bind(
      String(n),
      `Rate the card ${n}`,
      () => {
        if (showing && index < q.due.length) rate(n);
      },
      { group: "Review" },
    ),
  );
  return wrap;
}

export function dispose() {
  for (const u of unbinders) u();
  unbinders = [];
}
