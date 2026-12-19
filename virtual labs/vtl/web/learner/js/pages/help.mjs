import { h } from "../lib/dom.mjs";
import { listBindings, prettyKeys } from "../lib/shortcuts.mjs";
import { XP_RULES } from "../lib/xp-rules.mjs";
import { pageHead } from "../components/ui.mjs";
import { startTour } from "../components/tour.mjs";

export const title = "Help & shortcuts";

const FAQ = [
  [
    "What counts as a step in a learning track?",
    "A step is done once you have run its feature successfully the required number of times. Failed runs are saved in your history but do not complete a step.",
  ],
  [
    "Are the learning tracks the official CDACC units?",
    "No. They are MAU study paths built from the features that exist in this lab. Your college assesses against the official units; these tracks help you practise toward them.",
  ],
  [
    "Why does a task say it has not started counting?",
    "Only successful runs made after you press Start on that task are checked. This stops earlier practice from being mistaken for task evidence.",
  ],
  [
    "How does spaced review decide when to show a feature again?",
    "It uses the SM-2 algorithm. After each review you rate how well you remembered; higher ratings push the next review further away, and ratings below 3 bring it back tomorrow.",
  ],
  [
    "Does anything here affect my official marks?",
    "No. The lab is for practice. Evidence you save in your portfolio can be assessed by your trainer, and that is the only route to the college record.",
  ],
  [
    "What does the “beta” badge mean?",
    "The feature is built and tested on the server, but its page in the browser has not been tested yet. If something looks wrong, tell your trainer.",
  ],
  [
    "Can other learners see my notes or runs?",
    "No. Your notes, run history, presets and plan are private to your account. Trainers can see task submissions and portfolio evidence.",
  ],
];

export function render() {
  const groups = {};
  for (const b of listBindings()) (groups[b.group] ||= []).push(b);
  const kb = Object.entries(groups).map(([g, list]) =>
    h(
      "div",
      { class: "card" },
      h("div", { class: "card-head" }, h("h2", null, g)),
      h(
        "ul",
        { class: "list" },
        list.map((b) =>
          h(
            "li",
            { class: "list-item" },
            h("span", { class: "grow" }, b.description),
            h("span", null, h("kbd", null, prettyKeys(b.keys))),
          ),
        ),
      ),
    ),
  );
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Help & shortcuts",
      actions: [h("button", { class: "btn", onClick: startTour }, "Take the tour")],
    }),
    h(
      "div",
      { class: "grid cols-2" },
      h("div", { class: "stack" }, h("h2", null, "Keyboard shortcuts"), ...kb),
      h(
        "div",
        { class: "stack" },
        h("h2", null, "How XP works"),
        h(
          "div",
          { class: "card" },
          h(
            "ul",
            { class: "list" },
            XP_RULES.map(([what, xp]) =>
              h(
                "li",
                { class: "list-item" },
                h("span", { class: "grow" }, what),
                h("span", { class: "badge accent" }, xp),
              ),
            ),
          ),
        ),
        h("h2", null, "Questions"),
        ...FAQ.map(([q, a]) => h("details", null, h("summary", null, q), h("p", null, a))),
      ),
    ),
  );
}
