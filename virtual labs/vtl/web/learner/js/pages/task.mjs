import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { dateTime, relTime } from "../lib/format.mjs";
import { setBusy } from "../lib/dom.mjs";
import { toast, ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { confirmDialog } from "../lib/modal.mjs";
import { renderMarkdown } from "../lib/markdown.mjs";
import { pageHead, statusBadge, progressBar } from "../components/ui.mjs";
import { app } from "../lib/store.mjs";

export const title = "Task";

export async function render(ctx) {
  let t = await api.task(ctx.params.id);
  const wrap = h("div", { class: "page narrow" });

  async function reload() {
    t = await api.task(ctx.params.id);
    draw();
  }

  function draw() {
    const s = t.state;
    const canStart = ["assigned"].includes(s.status);
    const working = ["started", "revise"].includes(s.status);
    const reflection = h(
      "textarea",
      {
        class: "textarea",
        rows: 6,
        id: "refl",
        placeholder: "What did you do, what did you learn, and what would you do differently?",
        disabled: !working || !s.startedAt,
      },
      s.reflection || "",
    );
    const counter = h("span", { class: "small mut" });
    const upd = () => {
      counter.textContent = `${reflection.value.trim().length} / ${t.reflectionMinChars} characters minimum`;
    };
    reflection.addEventListener("input", upd);
    upd();
    const submit = h(
      "button",
      {
        class: "btn primary",
        disabled: !working || !s.startedAt || !t.progress.allMet,
        onClick: async () => {
          if (
            !(await confirmDialog({
              title: "Submit for review?",
              message: "Your trainer will see your reflection and the runs that count as evidence.",
              confirmLabel: "Submit",
            }))
          )
            return;
          setBusy(submit, true, "Submitting…");
          try {
            t = await api.submitTask(t.id, reflection.value);
            toastOk("Submitted", "Your trainer has been told.");
            app.set({});
            draw();
          } catch (e) {
            toastFail("Not submitted", e.message);
            setBusy(submit, false);
          }
        },
      },
      "Submit for review",
    );
    const start = h(
      "button",
      {
        class: "btn primary lg",
        onClick: async () => {
          setBusy(start, true, "Starting…");
          try {
            t = await api.startTask(t.id);
            toastOk("Task started", "Runs you make from now on count towards it.");
            draw();
          } catch (e) {
            toastFail("Could not start", e.message);
            setBusy(start, false);
          }
        },
      },
      icon("play", { size: 16 }),
      "Start task",
    );

    const reqs = t.progress.requirements.map((r) =>
      h(
        "div",
        { class: ["req", r.met && "met"] },
        icon(r.met ? "check-circle" : "target", { size: 18 }),
        h(
          "div",
          { style: { flex: 1, minWidth: 0 } },
          h("a", { class: "fid", href: `#/feature/${r.featureId}` }, r.featureId),
          r.note && h("div", { class: "small mut-2" }, r.note),
        ),
        h(
          "span",
          { class: "small nowrap" },
          s.startedAt
            ? `${Math.min(r.have, r.need)} / ${r.need} runs`
            : `${r.need} run${r.need === 1 ? "" : "s"}`,
        ),
        h("a", { class: "btn sm", href: `#/feature/${r.featureId}` }, "Open"),
      ),
    );

    wrap.replaceChildren(
      pageHead({
        title: t.title,
        crumbs: [{ label: "Tasks", href: "#/tasks" }, { label: t.title }],
        actions: [statusBadge(s.status), t.overdue && h("span", { class: "badge bad" }, "Overdue")],
      }),
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "card" },
          h(
            "div",
            { class: "card-body stack-sm" },
            renderMarkdown(t.brief),
            h(
              "div",
              { class: "row small mut" },
              t.due
                ? h(
                    "span",
                    null,
                    icon("calendar", { size: 13 }),
                    ` Due ${dateTime(t.due)}${t.dueInHours !== null && t.dueInHours >= 0 && t.dueInHours < 72 ? ` (${t.dueInHours} h left)` : ""}`,
                  )
                : "No due date",
              h("span", null, `${t.points} points`),
              s.startedAt && h("span", null, `Started ${relTime(s.startedAt)}`),
            ),
          ),
        ),
        canStart &&
          h(
            "div",
            { class: "callout" },
            h("strong", null, "Nothing counts until you press Start"),
            "Only successful runs made after you start are checked, so earlier practice is never mistaken for task evidence.",
            h("div", { class: "mt-3" }, start),
          ),
        h(
          "div",
          { class: "card" },
          h(
            "div",
            { class: "card-head" },
            h("h2", null, "Requirements"),
            h("span", { class: "small mut" }, `${t.progress.met} of ${t.progress.total} met`),
          ),
          h(
            "div",
            { class: "card-body stack-sm" },
            progressBar((t.progress.met / Math.max(1, t.progress.total)) * 100, {
              cls: t.progress.allMet ? "ok" : "",
              label: "Requirements met",
            }),
            ...reqs,
          ),
        ),
        (working || s.status === "submitted" || s.status === "accepted") &&
          h(
            "div",
            { class: "card" },
            h("div", { class: "card-head" }, h("h2", null, "Your reflection")),
            h(
              "div",
              { class: "card-body" },
              h("label", { class: "sr-only", for: "refl" }, "Reflection"),
              reflection,
              h("div", { class: "row between mt-2" }, counter, working && submit),
              working &&
                !t.progress.allMet &&
                h("p", { class: "small mut mt-2" }, "Meet every requirement to enable submit."),
              s.status === "submitted" &&
                h(
                  "div",
                  { class: "callout mt-3" },
                  h("strong", null, "Awaiting your trainer"),
                  `Submitted ${relTime(s.submittedAt)}.${s.late ? " (after the due date)" : ""}`,
                ),
            ),
          ),
        s.evidence?.length
          ? h(
              "div",
              { class: "card" },
              h("div", { class: "card-head" }, h("h2", null, "Evidence runs")),
              h(
                "ul",
                { class: "list" },
                s.evidence.map((e) =>
                  h(
                    "li",
                    { class: "list-item" },
                    h("span", { class: "mono" }, e.featureId),
                    h("span", { class: "grow small mut" }, dateTime(e.at)),
                    h("a", { class: "btn sm", href: `#/history?run=${e.runId}` }, "Inspect"),
                  ),
                ),
              ),
            )
          : null,
        s.feedback?.length
          ? h(
              "div",
              { class: "card" },
              h("div", { class: "card-head" }, h("h2", null, "Trainer feedback")),
              h(
                "div",
                { class: "card-body stack-sm" },
                [...s.feedback]
                  .reverse()
                  .map((f) =>
                    h(
                      "div",
                      { class: ["feedback", f.decision] },
                      h(
                        "div",
                        { class: "small mut" },
                        `${f.by} · ${relTime(f.at)} · ${f.decision === "accept" ? `accepted, ${f.score}/${t.points}` : "revision requested"}`,
                      ),
                      f.comment && h("div", null, f.comment),
                    ),
                  ),
              ),
            )
          : null,
      ),
    );
  }
  draw();
  const poll = setInterval(() => {
    if (document.visibilityState === "visible" && ["started", "revise"].includes(t.state.status))
      reload().catch(() => {});
  }, 30000);
  cleanup.push(() => clearInterval(poll));
  return wrap;
}

let cleanup = [];
export function dispose() {
  for (const f of cleanup) f();
  cleanup = [];
}
