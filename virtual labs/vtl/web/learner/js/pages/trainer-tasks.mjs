// Trainer console: create practical tasks, see who has submitted, close tasks.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { dateTime } from "../lib/format.mjs";
import { openModal, confirmDialog } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Task manager";

const staff = () => ["trainer", "admin"].includes(app.get().user?.role);

export async function render() {
  if (!staff())
    return h(
      "div",
      { class: "page narrow" },
      emptyState({
        iconName: "lock",
        title: "Trainers only",
        body: "This page is for trainers and administrators.",
      }),
    );
  let { tasks } = await api.trainerTasks();
  const [cat, users] = await Promise.all([
    api.catalogue({ limit: 500 }),
    api.users().catch(() => []),
  ]);
  const learners = users.filter((u) => u.role === "student");
  const wrap = h("div", { class: "page" });

  function newTask() {
    const reqs = [{ featureId: "", minRuns: 1, note: "" }];
    const reqHost = h("div", { class: "stack-sm" });
    const list = h(
      "datalist",
      { id: "tt-feats" },
      cat.items.map((f) => h("option", { value: f.id }, f.title)),
    );
    const drawReqs = () =>
      reqHost.replaceChildren(
        ...reqs.map((r, i) =>
          h(
            "div",
            { class: "row-nowrap" },
            h("input", {
              class: "input",
              list: "tt-feats",
              placeholder: "IPL-003",
              value: r.featureId,
              "aria-label": `Requirement ${i + 1} feature`,
              style: { maxWidth: "130px" },
              onInput: (e) => {
                r.featureId = e.target.value.toUpperCase();
              },
            }),
            h("input", {
              class: "input",
              type: "number",
              min: 1,
              max: 50,
              value: r.minRuns,
              "aria-label": "Minimum successful runs",
              style: { maxWidth: "80px" },
              onInput: (e) => {
                r.minRuns = Number(e.target.value) || 1;
              },
            }),
            h("input", {
              class: "input",
              placeholder: "What should they show? (optional)",
              value: r.note,
              "aria-label": "Requirement note",
              onInput: (e) => {
                r.note = e.target.value;
              },
            }),
            h(
              "button",
              {
                class: "btn icon ghost",
                "aria-label": "Remove requirement",
                disabled: reqs.length === 1,
                onClick: () => {
                  reqs.splice(i, 1);
                  drawReqs();
                },
              },
              icon("x", { size: 14 }),
            ),
          ),
        ),
      );
    drawReqs();
    const titleIn = h("input", {
      class: "input",
      id: "tt-title",
      maxlength: 120,
      placeholder: "e.g. Subnet the two-office network",
    });
    const brief = h("textarea", {
      class: "textarea",
      id: "tt-brief",
      rows: 5,
      placeholder: "What should the learner do and show? Markdown is supported.",
    });
    const due = h("input", { class: "input", id: "tt-due", type: "datetime-local" });
    const pts = h("input", {
      class: "input",
      id: "tt-pts",
      type: "number",
      min: 1,
      max: 100,
      value: 100,
    });
    const refl = h("input", {
      class: "input",
      id: "tt-refl",
      type: "number",
      min: 0,
      max: 2000,
      value: 80,
    });
    const all = h("input", { type: "radio", name: "tt-who", id: "tt-all", checked: true });
    const some = h("input", { type: "radio", name: "tt-who", id: "tt-some" });
    const picks = h(
      "div",
      { class: "chips", style: { marginTop: "6px" } },
      learners.map((u) =>
        h(
          "label",
          { class: "chip" },
          h("input", {
            type: "checkbox",
            value: u.id,
            onChange: () => {
              some.checked = true;
            },
          }),
          ` ${u.name}`,
        ),
      ),
    );
    const err = h("div", { class: "field-error", role: "alert" });
    openModal({
      title: "New task",
      wide: true,
      body: h(
        "div",
        null,
        list,
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "tt-title" }, "Title"),
          titleIn,
        ),
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "tt-brief" }, "Brief"),
          brief,
        ),
        h(
          "div",
          { class: "field" },
          h(
            "div",
            { class: "label" },
            "Requirements (successful runs made after the learner presses Start)",
          ),
          reqHost,
          h(
            "button",
            {
              class: "btn sm mt-2",
              onClick: () => {
                if (reqs.length < 12) {
                  reqs.push({ featureId: "", minRuns: 1, note: "" });
                  drawReqs();
                }
              },
            },
            icon("plus", { size: 13 }),
            "Add requirement",
          ),
        ),
        h(
          "div",
          { class: "grid cols-3" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "tt-due" }, "Due (optional)"),
            due,
          ),
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "tt-pts" }, "Points"),
            pts,
          ),
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "tt-refl" }, "Reflection minimum (characters)"),
            refl,
          ),
        ),
        h(
          "fieldset",
          null,
          h("legend", null, "Assign to"),
          h("label", { class: "row-nowrap" }, all, " All learners"),
          h("label", { class: "row-nowrap" }, some, " Chosen learners"),
          picks,
        ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Create task",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            try {
              const chosen = [...picks.querySelectorAll("input:checked")].map((i) => i.value);
              const body = {
                title: titleIn.value,
                brief: brief.value,
                requirements: reqs
                  .filter((r) => r.featureId)
                  .map((r) => ({ featureId: r.featureId, minRuns: r.minRuns, note: r.note })),
                due: due.value ? new Date(due.value).toISOString() : undefined,
                points: Number(pts.value),
                reflectionMinChars: Number(refl.value),
                assignees: some.checked ? chosen : "all",
              };
              const t = await api.createTask(body);
              tasks = [...tasks, t];
              close();
              draw();
              toastOk("Task created", t.title);
            } catch (ex) {
              err.textContent = ex.message;
            }
            return false;
          },
        },
      ],
    });
  }

  const card = (t) =>
    h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card-body stack-sm" },
        h(
          "div",
          { class: "row between" },
          h("h3", null, h("a", { href: `#/trainer/tasks/${t.id}` }, t.title)),
          h("span", { class: ["badge", t.status === "open" ? "ok" : ""] }, t.status),
        ),
        h(
          "div",
          { class: "small mut-2" },
          `${t.requirements.map((r) => `${r.featureId}×${r.minRuns}`).join(", ")} · ${t.points} pts · ${t.due ? `due ${dateTime(t.due)}` : "no due date"} · ${t.assignees.mode === "all" ? "all learners" : `${t.assignees.ids.length} learner(s)`}`,
        ),
        h(
          "div",
          { class: "row" },
          h("a", { class: "btn sm primary", href: `#/trainer/tasks/${t.id}` }, "Submissions"),
          t.status === "open" &&
            h(
              "button",
              {
                class: "btn sm",
                onClick: async () => {
                  if (
                    await confirmDialog({
                      title: "Close this task?",
                      message:
                        "Learners can no longer start it. Existing submissions stay reviewable.",
                      confirmLabel: "Close task",
                    })
                  ) {
                    try {
                      await api.closeTask(t.id);
                      t.status = "closed";
                      draw();
                    } catch (e) {
                      toastFail("Could not close", e.message);
                    }
                  }
                },
              },
              "Close",
            ),
        ),
      ),
    );

  function draw() {
    wrap.replaceChildren(
      pageHead({
        title: "Task manager",
        sub: "Set practical work. Completion is checked against each learner’s real runs.",
        actions: [
          h(
            "button",
            { class: "btn primary", onClick: newTask },
            icon("plus", { size: 14 }),
            "New task",
          ),
        ],
      }),
      tasks.length
        ? h("div", { class: "grid cols-2" }, [...tasks].reverse().map(card))
        : emptyState({
            iconName: "clipboard",
            title: "No tasks yet",
            body: "Create one and learners will see it under Tasks.",
            action: h("button", { class: "btn primary", onClick: newTask }, "New task"),
          }),
    );
  }
  draw();
  return wrap;
}
