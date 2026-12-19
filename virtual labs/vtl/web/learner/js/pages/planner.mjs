import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { addDay, dayName, localDay, mondayOf, dateOnly } from "../lib/format.mjs";
import { openModal } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { pageHead, progressBar } from "../components/ui.mjs";

export const title = "Study planner";

export async function render(ctx) {
  let items = (await api.plan()).items;
  const today = localDay();
  let weekStart = ctx.query.week || mondayOf(today);
  const wrap = h("div", { class: "page wide" });

  async function toggle(it) {
    try {
      const u = await api.updatePlan(it.id, { done: !it.done });
      Object.assign(it, u);
      draw();
    } catch (e) {
      toastFail("Could not update", e.message);
    }
  }
  async function remove(it) {
    try {
      await api.deletePlan(it.id);
      items = items.filter((x) => x.id !== it.id);
      draw();
    } catch (e) {
      toastFail("Could not delete", e.message);
    }
  }
  async function move(it, day) {
    try {
      const u = await api.updatePlan(it.id, { day });
      Object.assign(it, u);
      draw();
      toastOk("Moved", dateOnly(day));
    } catch (e) {
      toastFail("Could not move", e.message);
    }
  }

  function addDialog(day = today, preset = {}) {
    const d = h("input", { class: "input", type: "date", id: "p-day", value: day });
    const t = h("input", {
      class: "input",
      id: "p-title",
      value: preset.title || "",
      placeholder: "e.g. Practise subnetting",
      maxlength: 120,
    });
    const f = h("input", {
      class: "input",
      id: "p-feat",
      value: preset.featureId || "",
      placeholder: "IPL-003 (optional)",
      pattern: "[A-Za-z]+-\\d+",
    });
    const m = h("input", {
      class: "input",
      id: "p-min",
      type: "number",
      min: 5,
      max: 480,
      step: 5,
      value: preset.minutes || 30,
    });
    const s = h("input", { class: "input", id: "p-start", type: "time" });
    const err = h("div", { class: "field-error", role: "alert" });
    openModal({
      title: "Plan a study session",
      body: h(
        "div",
        null,
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "p-title" }, "What will you do?"),
          t,
        ),
        h(
          "div",
          { class: "grid cols-2" },
          h("div", { class: "field" }, h("label", { class: "label", for: "p-day" }, "Day"), d),
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "p-start" }, "Start time (optional)"),
            s,
          ),
        ),
        h(
          "div",
          { class: "grid cols-2" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "p-feat" }, "Feature (optional)"),
            f,
          ),
          h("div", { class: "field" }, h("label", { class: "label", for: "p-min" }, "Minutes"), m),
        ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Add to plan",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            try {
              const it = await api.addPlan({
                day: d.value,
                title: t.value,
                featureId: f.value.trim().toUpperCase() || null,
                minutes: Number(m.value),
                start: s.value,
              });
              items.push(it);
              close();
              draw();
              toastOk("Added to your plan");
            } catch (er) {
              err.textContent = er.message;
            }
            return false;
          },
        },
      ],
    });
  }

  function dayColumn(day) {
    const list = items
      .filter((i) => i.day === day)
      .sort((a, b) => (a.start || "99").localeCompare(b.start || "99"));
    const mins = list.reduce((n, i) => n + i.minutes, 0);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    return h(
      "div",
      {
        class: ["day-col", day === today && "today"],
        "aria-label": `${dayName(dow)} ${dateOnly(day)}`,
        onDragover: (e) => e.preventDefault(),
        onDrop: (e) => {
          e.preventDefault();
          const it = items.find((x) => x.id === e.dataTransfer.getData("text/plain"));
          if (it && it.day !== day) move(it, day);
        },
      },
      h(
        "header",
        null,
        h("span", null, `${dayName(dow)} ${Number(day.slice(8))}`),
        h("span", { class: "small mut" }, mins ? `${mins} min` : ""),
      ),
      ...list.map((it) =>
        h(
          "div",
          {
            class: ["plan-item", it.done && "done"],
            draggable: "true",
            onDragstart: (e) => e.dataTransfer.setData("text/plain", it.id),
          },
          h("input", {
            type: "checkbox",
            checked: it.done,
            "aria-label": `Mark “${it.title}” done`,
            onChange: () => toggle(it),
          }),
          h(
            "div",
            { class: "grow" },
            it.start && h("strong", null, `${it.start} `),
            it.featureId ? h("a", { href: `#/feature/${it.featureId}` }, it.title) : it.title,
            h("div", { class: "small mut" }, `${it.minutes} min`),
          ),
          h(
            "button",
            {
              class: "btn sm icon ghost",
              "aria-label": `Remove “${it.title}”`,
              onClick: () => remove(it),
            },
            icon("x", { size: 12 }),
          ),
        ),
      ),
      h(
        "button",
        { class: "btn sm ghost", onClick: () => addDialog(day) },
        icon("plus", { size: 12 }),
        "Add",
      ),
    );
  }

  function draw() {
    const days = Array.from({ length: 7 }, (_, i) => addDay(weekStart, i));
    const weekItems = items.filter((i) => days.includes(i.day));
    const planned = weekItems.reduce((n, i) => n + i.minutes, 0);
    const done = weekItems.filter((i) => i.done).reduce((n, i) => n + i.minutes, 0);
    wrap.replaceChildren(
      pageHead({
        title: "Study planner",
        sub: "Plan sessions for the week. Drag a card to another day.",
        actions: [
          h(
            "button",
            { class: "btn primary", onClick: () => addDialog() },
            icon("plus", { size: 14 }),
            "Plan a session",
          ),
        ],
      }),
      h(
        "div",
        { class: "row between mb-3" },
        h(
          "div",
          { class: "btn-group" },
          h(
            "button",
            {
              class: "btn",
              "aria-label": "Previous week",
              onClick: () => {
                weekStart = addDay(weekStart, -7);
                draw();
              },
            },
            icon("chevron-left", { size: 14 }),
          ),
          h(
            "button",
            {
              class: "btn",
              onClick: () => {
                weekStart = mondayOf(today);
                draw();
              },
            },
            "This week",
          ),
          h(
            "button",
            {
              class: "btn",
              "aria-label": "Next week",
              onClick: () => {
                weekStart = addDay(weekStart, 7);
                draw();
              },
            },
            icon("chevron-right", { size: 14 }),
          ),
        ),
        h("strong", null, `${dateOnly(days[0])} – ${dateOnly(days[6])}`),
        h("span", { class: "small mut-2" }, `${done} of ${planned} planned minutes done`),
      ),
      planned
        ? h(
            "div",
            { class: "mb-4" },
            progressBar((done / planned) * 100, { cls: "ok", label: "Planned minutes completed" }),
          )
        : null,
      h("div", { class: "week-grid" }, days.map(dayColumn)),
    );
  }
  draw();
  return wrap;
}
