// "Getting started" checklist on the dashboard. Every item is checked against real data, never
// ticked by hand, and the card disappears for good once the learner dismisses it or finishes all six.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { load, save } from "../lib/storage.mjs";
import { progressBar } from "./ui.mjs";

const KEY = "checklist.dismissed";

export function checklistItems(o) {
  return [
    { id: "run", label: "Run your first feature", done: o.stats.totalRuns > 0, href: "#/labs" },
    {
      id: "track",
      label: "Follow a learning track",
      done: (o.profile.enrolled || []).length > 0 || o.tracks.length > 0,
      href: "#/tracks",
    },
    {
      id: "fav",
      label: "Mark a feature as a favourite",
      done: o.stats.favourites > 0,
      href: "#/labs",
    },
    { id: "note", label: "Write a journal note", done: o.stats.notes > 0, href: "#/journal" },
    {
      id: "review",
      label: "Rate a spaced review",
      done: o.stats.reviewsDone > 0,
      href: "#/review",
    },
    { id: "quiz", label: "Pass a track quiz", done: o.stats.quizzesPassed > 0, href: "#/quizzes" },
  ];
}

export function checklistCard(o) {
  if (load(KEY, false)) return null;
  const items = checklistItems(o);
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;
  const card = h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, "Getting started"),
      h("span", { class: "small mut" }, `${done} of ${items.length}`),
      h(
        "button",
        {
          class: "btn sm ghost",
          "aria-label": "Hide the getting started checklist",
          onClick: () => {
            save(KEY, true);
            card.remove();
          },
        },
        icon("x", { size: 14 }),
      ),
    ),
    h(
      "div",
      { class: "card-body stack-sm" },
      progressBar((done / items.length) * 100, { cls: "thin", label: "Checklist progress" }),
      h(
        "ul",
        { class: "list", style: { listStyle: "none" } },
        items.map((i) =>
          h(
            "li",
            { class: "list-item", style: { padding: "6px 0" } },
            icon(i.done ? "check-circle" : "target", { size: 18 }),
            h(
              "span",
              {
                class: "grow",
                style: i.done ? { textDecoration: "line-through", color: "var(--text-3)" } : {},
              },
              i.label,
            ),
            !i.done && h("a", { class: "btn sm", href: i.href }, "Go"),
          ),
        ),
      ),
    ),
  );
  return card;
}
