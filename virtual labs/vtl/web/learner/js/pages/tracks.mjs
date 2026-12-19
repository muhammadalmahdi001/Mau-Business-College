import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { labName } from "../lib/format.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { pageHead, progressBar } from "../components/ui.mjs";

export const title = "Learning tracks";

export async function render() {
  const r = await api.tracks();
  let filter = "all";
  const grid = h("div", { class: "grid cols-3" });
  const chips = h("div", { class: "chips mb-4" });

  function card(t) {
    const enrol = h(
      "button",
      {
        class: ["btn sm", t.enrolled && "primary"],
        "aria-pressed": String(t.enrolled),
        onClick: async (e) => {
          e.preventDefault();
          try {
            await api.enrol(t.id, !t.enrolled);
            t.enrolled = !t.enrolled;
            draw();
            toastOk(t.enrolled ? "Following this track" : "Stopped following", t.title);
          } catch (er) {
            toastFail("Could not update", er.message);
          }
        },
      },
      t.enrolled ? "Following" : "Follow",
    );
    return h(
      "div",
      { class: "card track-card" },
      h(
        "div",
        { class: "row between" },
        h(
          "div",
          { class: "row gap-1" },
          t.labs.map((l) => h("span", { class: "badge brand" }, l.replace(/LAB$/, ""))),
        ),
        t.complete && h("span", { class: "badge ok" }, "Complete"),
      ),
      h("h3", null, h("a", { href: `#/tracks/${t.id}`, style: { color: "inherit" } }, t.title)),
      h("p", null, t.blurb),
      h(
        "div",
        { class: "mt-2" },
        progressBar(t.pct, { cls: t.complete ? "ok" : "", label: `${t.title} progress` }),
        h(
          "div",
          { class: "row between small mut mt-2" },
          h("span", null, `${t.done} of ${t.total} steps`),
          h("span", null, `about ${t.hours} h`),
        ),
      ),
      h(
        "div",
        { class: "row", style: { marginTop: "auto" } },
        h(
          "a",
          { class: "btn sm", href: `#/tracks/${t.id}` },
          t.done ? "Continue" : "Start",
          icon("arrow-right", { size: 14 }),
        ),
        enrol,
        t.next &&
          h(
            "a",
            {
              class: "btn sm ghost",
              href: `#/feature/${t.next}`,
              title: "Jump straight to the next step",
            },
            `Next: ${t.next}`,
          ),
      ),
    );
  }
  function draw() {
    const labs = [...new Set(r.tracks.flatMap((t) => t.labs))];
    chips.replaceChildren(
      ...[
        ["all", "All"],
        ["following", "Following"],
        ["inprogress", "In progress"],
        ["complete", "Complete"],
        ...labs.map((l) => [l, labName(l)]),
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
    const list = r.tracks.filter(
      (t) =>
        filter === "all" ||
        (filter === "following" && t.enrolled) ||
        (filter === "inprogress" && t.done > 0 && !t.complete) ||
        (filter === "complete" && t.complete) ||
        t.labs.includes(filter),
    );
    grid.replaceChildren(
      ...(list.length
        ? list.map(card)
        : [h("p", { class: "mut" }, "No tracks match this filter.")]),
    );
  }
  draw();
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Learning tracks",
      sub: "Ordered paths through the labs. A step is done when you have run its feature successfully.",
    }),
    h("div", { class: "callout mb-4" }, h("strong", null, "About these tracks"), r.disclaimer),
    chips,
    grid,
  );
}
