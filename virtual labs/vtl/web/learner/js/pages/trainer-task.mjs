import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { dateTime, relTime } from "../lib/format.mjs";
import { jsonTree } from "../lib/result.mjs";
import { openModal } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { statusBadge, emptyState, pageHead, progressBar } from "../components/ui.mjs";

export const title = "Task submissions";

export async function render(ctx) {
  if (!["trainer", "admin"].includes(app.get().user?.role))
    return h(
      "div",
      { class: "page narrow" },
      emptyState({ iconName: "lock", title: "Trainers only" }),
    );
  let data = await api.submissions(ctx.params.id);
  const wrap = h("div", { class: "page" });

  async function showRun(learnerId, e) {
    try {
      const r = await api.trainerRun(learnerId, e.runId);
      openModal({
        title: `${r.featureId} · ${r.title}`,
        body: h(
          "div",
          { class: "stack-sm" },
          h(
            "div",
            { class: "small mut" },
            `${dateTime(r.at)} · ${r.ok ? "succeeded" : "failed"} · ${r.ms} ms`,
          ),
          r.summary?.preview && h("div", { class: "callout" }, r.summary.preview),
          h("h4", null, "Inputs"),
          jsonTree(r.input, { open: 1 }),
        ),
        actions: [{ label: "Close", primary: true }],
      });
    } catch (er) {
      toastFail("Cannot open that run", er.message);
    }
  }

  function review(sub) {
    const comment = h("textarea", {
      class: "textarea",
      id: "rv-c",
      rows: 4,
      placeholder: "Feedback for the learner. Required when asking for a revision.",
    });
    const score = h("input", {
      class: "input",
      id: "rv-s",
      type: "number",
      min: 0,
      max: data.task.points,
      value: data.task.points,
    });
    const err = h("div", { class: "field-error", role: "alert" });
    const decide = async (decision, close) => {
      try {
        await api.reviewTask(data.task.id, {
          learnerId: sub.learnerId,
          decision,
          comment: comment.value,
          score: Number(score.value),
        });
        close();
        toastOk(decision === "accept" ? "Accepted" : "Revision requested");
        data = await api.submissions(ctx.params.id);
        draw();
      } catch (ex) {
        err.textContent = ex.message;
      }
      return false;
    };
    openModal({
      title: `Review: ${sub.learnerId}`,
      wide: true,
      body: h(
        "div",
        { class: "stack" },
        h(
          "div",
          null,
          h("h4", null, "Reflection"),
          h(
            "div",
            { class: "card card-body", style: { whiteSpace: "pre-wrap" } },
            sub.reflection || "(none)",
          ),
        ),
        h(
          "div",
          null,
          h("h4", null, "Evidence runs"),
          sub.evidence?.length
            ? h(
                "ul",
                { class: "list card" },
                sub.evidence.map((e) =>
                  h(
                    "li",
                    { class: "list-item" },
                    h("span", { class: "mono" }, e.featureId),
                    h("span", { class: "grow small mut" }, dateTime(e.at)),
                    h(
                      "button",
                      { class: "btn sm", onClick: () => showRun(sub.learnerId, e) },
                      "Inspect inputs",
                    ),
                  ),
                ),
              )
            : h("p", { class: "mut" }, "No evidence runs recorded."),
        ),
        sub.feedback?.length
          ? h(
              "div",
              null,
              h("h4", null, "Earlier feedback"),
              ...sub.feedback.map((f) =>
                h(
                  "div",
                  { class: ["feedback", f.decision] },
                  h("div", { class: "small mut" }, `${f.decision} · ${relTime(f.at)}`),
                  f.comment,
                ),
              ),
            )
          : null,
        h(
          "div",
          { class: "grid cols-2" },
          h(
            "div",
            { class: "field" },
            h("label", { class: "label", for: "rv-s" }, `Score (out of ${data.task.points})`),
            score,
          ),
        ),
        h(
          "div",
          { class: "field" },
          h("label", { class: "label", for: "rv-c" }, "Comment"),
          comment,
        ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Ask for revision",
          keepOpen: true,
          onClick: (e, close) => decide("revise", close),
        },
        {
          label: "Accept",
          primary: true,
          keepOpen: true,
          onClick: (e, close) => decide("accept", close),
        },
      ],
    });
  }

  function draw() {
    const subs = data.submissions;
    wrap.replaceChildren(
      pageHead({
        title: data.task.title,
        crumbs: [{ label: "Task manager", href: "#/trainer/tasks" }, { label: "Submissions" }],
        sub: `${data.task.requirements.map((r) => `${r.featureId} ×${r.minRuns}`).join(" · ")} · ${data.task.points} points`,
      }),
      subs.length
        ? h(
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
                    ["Learner", "Status", "Requirements", "Submitted", ""].map((x) =>
                      h("th", null, x),
                    ),
                  ),
                ),
                h(
                  "tbody",
                  null,
                  subs.map((s) =>
                    h(
                      "tr",
                      null,
                      h("td", null, s.learnerId),
                      h(
                        "td",
                        null,
                        statusBadge(s.status),
                        s.late
                          ? h("span", { class: "badge bad", style: { marginLeft: "6px" } }, "late")
                          : null,
                      ),
                      h(
                        "td",
                        { style: { minWidth: "140px" } },
                        progressBar((s.progress.met / Math.max(1, s.progress.total)) * 100, {
                          cls: s.progress.allMet ? "ok" : "",
                          label: "Requirements met",
                        }),
                        h("span", { class: "small mut" }, `${s.progress.met}/${s.progress.total}`),
                      ),
                      h("td", null, s.submittedAt ? relTime(s.submittedAt) : "–"),
                      h(
                        "td",
                        null,
                        s.status === "submitted"
                          ? h(
                              "button",
                              { class: "btn sm primary", onClick: () => review(s) },
                              "Review",
                            )
                          : s.status === "accepted"
                            ? h("span", { class: "small mut" }, `${s.score}/${data.task.points}`)
                            : null,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )
        : emptyState({
            iconName: "clipboard",
            title: "No one has started this task yet",
            body: "Learners appear here once they press Start.",
          }),
    );
  }
  draw();
  return wrap;
}
