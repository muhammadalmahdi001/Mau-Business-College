import { h } from "../lib/dom.mjs";
import { api } from "../lib/api.mjs";
import { dateTime, relTime } from "../lib/format.mjs";
import { emptyState, pageHead, statusBadge, progressBar } from "../components/ui.mjs";

export const title = "Tasks";
const ORDER = { revise: 0, started: 1, assigned: 2, submitted: 3, accepted: 4 };

export async function render() {
  const { tasks } = await api.tasks();
  let filter = "open";
  const list = h("div", { class: "grid cols-2" });
  const chips = h("div", { class: "chips mb-4" });

  const card = (t) => {
    const p = t.progress;
    return h(
      "a",
      { class: "card link task-card", href: `#/tasks/${t.id}`, style: { color: "inherit" } },
      h(
        "div",
        { class: "row between" },
        statusBadge(t.state.status),
        t.overdue
          ? h("span", { class: "badge bad" }, "Overdue")
          : t.due
            ? h("span", { class: "small mut" }, `Due ${dateTime(t.due)}`)
            : h("span", { class: "small mut" }, "No due date"),
      ),
      h("h3", null, t.title),
      h(
        "p",
        { class: "small mut-2", style: { margin: 0 } },
        t.brief.length > 150 ? `${t.brief.slice(0, 149)}…` : t.brief,
      ),
      t.state.startedAt && t.state.status !== "accepted"
        ? h(
            "div",
            null,
            progressBar((p.met / Math.max(1, p.total)) * 100, {
              cls: p.allMet ? "ok" : "",
              label: "Requirements met",
            }),
            h("div", { class: "small mut mt-2" }, `${p.met} of ${p.total} requirements met`),
          )
        : h("div", { class: "small mut" }, `${p.total} requirement${p.total === 1 ? "" : "s"}`),
      t.state.status === "accepted" &&
        h(
          "div",
          { class: "small" },
          `Score ${t.state.score}/${t.points}${t.state.onTime ? " · on time" : ""}`,
        ),
      t.state.status === "revise" &&
        h(
          "div",
          { class: "small", style: { color: "var(--warn)" } },
          "Your trainer asked for changes.",
        ),
    );
  };

  function draw() {
    const filters = [
      ["open", "To do"],
      ["submitted", "Awaiting review"],
      ["accepted", "Accepted"],
      ["all", "All"],
    ];
    chips.replaceChildren(
      ...filters.map(([k, l]) =>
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
    const shown = tasks
      .filter(
        (t) =>
          filter === "all" ||
          (filter === "open" && !["submitted", "accepted"].includes(t.state.status)) ||
          t.state.status === filter,
      )
      .sort(
        (a, b) =>
          ORDER[a.state.status] - ORDER[b.state.status] ||
          String(a.due || "9").localeCompare(String(b.due || "9")),
      );
    list.replaceChildren(
      ...(shown.length
        ? shown.map(card)
        : [
            h(
              "div",
              { style: { gridColumn: "1 / -1" } },
              emptyState({
                iconName: "clipboard",
                title: filter === "open" ? "Nothing to do right now" : "Nothing here",
                body: "Tasks set by your trainer appear here. Each one is checked against the features you really ran.",
              }),
            ),
          ]),
    );
  }
  draw();
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Tasks",
      sub: "Practical work set by your trainer. Press Start, do the runs, write a short reflection, then submit.",
    }),
    chips,
    list,
  );
}
