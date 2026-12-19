// Quiz runner: one question at a time, answers kept locally until submit, results with explanations.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { load, save, remove } from "../lib/storage.mjs";
import { bind } from "../lib/shortcuts.mjs";
import { confirmDialog } from "../lib/modal.mjs";
import { ring } from "../lib/charts.mjs";
import { clock } from "../lib/format.mjs";
import { setBusy } from "../lib/dom.mjs";
import { navigate } from "../lib/router.mjs";
import { toast, fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Quiz";
let cleanup = [];
export function dispose() {
  for (const f of cleanup) {
    try {
      f();
    } catch {
      /* ignore */
    }
  }
  cleanup = [];
}

export async function render(ctx) {
  const quizId = ctx.params.id;
  let attempt;
  try {
    attempt = await api.startQuiz(quizId);
  } catch (e) {
    return h(
      "div",
      { class: "page narrow" },
      emptyState({
        iconName: "help",
        title: "Cannot open this quiz",
        body: e.message,
        action: h("a", { class: "btn", href: "#/quizzes" }, "Back to quizzes"),
      }),
    );
  }
  const key = `quiz.${attempt.attemptId}`;
  const saved = load(key, { answers: {}, flags: [], at: 0 });
  const st = {
    i: Math.min(saved.at || 0, attempt.questions.length - 1),
    answers: saved.answers || {},
    flags: new Set(saved.flags || []),
    submitting: false,
  };
  const wrap = h("div", { class: "page narrow" });
  const persist = () => save(key, { answers: st.answers, flags: [...st.flags], at: st.i });
  const answered = () => attempt.questions.filter((q) => st.answers[q.id] !== undefined).length;

  const timeEl = h("span", { class: "badge", role: "timer" });
  const tick = () => {
    const left = Math.max(0, Math.round((Date.parse(attempt.expiresAt) - Date.now()) / 1000));
    timeEl.textContent = `${clock(left)} left`;
    timeEl.className = `badge ${left < 300 ? "bad" : ""}`;
  };
  tick();
  const timerId = setInterval(tick, 1000);
  cleanup.push(() => clearInterval(timerId));

  function dots() {
    return h(
      "div",
      { class: "chips", role: "group", "aria-label": "Question navigator" },
      attempt.questions.map((q, i) =>
        h(
          "button",
          {
            class: ["chip", i === st.i && "on"],
            "aria-label": `Question ${i + 1}${st.answers[q.id] !== undefined ? ", answered" : ""}${st.flags.has(q.id) ? ", flagged" : ""}`,
            "aria-current": i === st.i ? "step" : null,
            style: {
              minWidth: "38px",
              justifyContent: "center",
              ...(i !== st.i && st.answers[q.id] !== undefined
                ? { background: "var(--brand-soft)", borderColor: "var(--brand)" }
                : {}),
              ...(st.flags.has(q.id) ? { outline: "2px solid var(--accent)" } : {}),
            },
            onClick: () => {
              st.i = i;
              persist();
              draw();
            },
          },
          String(i + 1),
        ),
      ),
    );
  }

  function draw() {
    const q = attempt.questions[st.i];
    const last = st.i === attempt.questions.length - 1;
    const opts = q.options.map((o, k) =>
      h(
        "label",
        {
          class: "req",
          style: {
            cursor: "pointer",
            ...(st.answers[q.id] === k
              ? { borderColor: "var(--brand)", background: "var(--brand-soft)" }
              : {}),
          },
        },
        h("input", {
          type: "radio",
          name: `q-${q.id}`,
          value: k,
          checked: st.answers[q.id] === k,
          onChange: () => {
            st.answers[q.id] = k;
            persist();
            draw();
          },
        }),
        h("kbd", null, String(k + 1)),
        h("span", null, o),
      ),
    );
    wrap.replaceChildren(
      pageHead({
        title: attempt.title,
        sub: `Question ${st.i + 1} of ${attempt.questions.length} · ${answered()} answered`,
        actions: [timeEl],
      }),
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-body stack" },
          h("h2", { id: "qtext" }, q.text),
          h(
            "fieldset",
            { "aria-labelledby": "qtext", style: { border: 0, padding: 0, margin: 0 } },
            h("div", { class: "stack-sm" }, ...opts),
          ),
          h(
            "div",
            { class: "row between" },
            h(
              "div",
              { class: "row" },
              h(
                "button",
                {
                  class: "btn",
                  disabled: st.i === 0,
                  onClick: () => {
                    st.i--;
                    persist();
                    draw();
                  },
                },
                icon("chevron-left", { size: 14 }),
                "Back",
              ),
              h(
                "button",
                {
                  class: "btn primary",
                  disabled: last,
                  onClick: () => {
                    st.i++;
                    persist();
                    draw();
                  },
                },
                "Next",
                icon("chevron-right", { size: 14 }),
              ),
            ),
            h(
              "div",
              { class: "row" },
              h(
                "button",
                {
                  class: "btn ghost",
                  "aria-pressed": String(st.flags.has(q.id)),
                  onClick: () => {
                    st.flags.has(q.id) ? st.flags.delete(q.id) : st.flags.add(q.id);
                    persist();
                    draw();
                  },
                },
                icon("flag", { size: 14 }),
                st.flags.has(q.id) ? "Unflag" : "Flag for review",
              ),
              h("button", { class: "btn primary", onClick: submit }, "Submit quiz"),
            ),
          ),
        ),
      ),
      h("div", { class: "mt-4" }, dots()),
      h("p", { class: "small mut mt-3" }, "Keys: 1–4 choose, ← → move, F flags."),
    );
  }

  async function submit() {
    if (st.submitting) return;
    const blank = attempt.questions.length - answered();
    const flagged = st.flags.size;
    const msg = `${blank ? `${blank} question${blank === 1 ? " is" : "s are"} unanswered and will count as wrong. ` : ""}${flagged ? `${flagged} flagged. ` : ""}Submit now?`;
    if (
      !(await confirmDialog({
        title: "Submit your answers?",
        message: msg,
        confirmLabel: "Submit",
      }))
    )
      return;
    st.submitting = true;
    try {
      const res = await api.submitQuiz(attempt.attemptId, st.answers);
      remove(key);
      showResult(res);
    } catch (e) {
      st.submitting = false;
      toastFail("Could not submit", e.message);
      if (e.status === 404 || e.status === 410) {
        remove(key);
        navigate("/quizzes");
      }
    }
  }

  function showResult(r) {
    dispose();
    const missed = r.detail.filter((d) => !d.ok);
    const review = r.detail.map((d) =>
      h(
        "div",
        {
          class: ["card", "mb-3"],
          style: { borderLeft: `4px solid var(${d.ok ? "--ok" : "--bad"})` },
        },
        h(
          "div",
          { class: "card-body stack-sm" },
          h("div", { style: { fontWeight: 650 } }, `${d.n}. ${d.text}`),
          h(
            "div",
            { class: "stack-sm" },
            d.options.map((o, k) =>
              h(
                "div",
                {
                  class: ["req", k === d.correct && "met"],
                  style:
                    k === d.chosen && k !== d.correct
                      ? { borderColor: "var(--bad)", background: "var(--bad-soft)" }
                      : {},
                },
                icon(k === d.correct ? "check-circle" : k === d.chosen ? "x" : "minus", {
                  size: 16,
                }),
                h("span", null, o),
                h("span", { class: "spacer" }),
                k === d.chosen && h("span", { class: "small mut" }, "your answer"),
              ),
            ),
          ),
          d.chosen === null &&
            h("div", { class: "small", style: { color: "var(--warn)" } }, "You left this blank."),
          h("div", { class: "callout" }, d.why),
        ),
      ),
    );
    const placement = r.placement;
    wrap.replaceChildren(
      pageHead({
        title: r.title,
        sub: "Results",
        crumbs: [{ label: "Quizzes", href: "#/quizzes" }, { label: "Results" }],
      }),
      h(
        "div",
        { class: "card mb-4" },
        h(
          "div",
          { class: "card-body row" },
          ring({
            pct: r.pct,
            size: 110,
            thickness: 12,
            colour: r.pass ? "var(--ok)" : "var(--warn)",
            label: "Score",
          }),
          h(
            "div",
            { style: { flex: 1, minWidth: "220px" } },
            h(
              "h2",
              null,
              placement
                ? "Placement check done"
                : r.pass
                  ? r.pct === 100
                    ? "Full marks!"
                    : "You passed"
                  : "Not quite yet",
            ),
            h(
              "p",
              { class: "mut-2", style: { margin: 0 } },
              `${r.correct} of ${r.total} correct · pass mark ${r.passPct}% · ${clock(r.seconds)} taken`,
            ),
            h(
              "div",
              { class: "row mt-3" },
              h("a", { class: "btn", href: "#/quizzes" }, "All quizzes"),
              !placement &&
                h(
                  "button",
                  {
                    class: "btn primary",
                    onClick: () =>
                      navigate(`/quiz/${encodeURIComponent(r.quizId)}`, { replace: false }),
                  },
                  "Retake",
                ),
            ),
          ),
        ),
      ),
      placement &&
        h(
          "div",
          { class: "card mb-4" },
          h("div", { class: "card-head" }, h("h2", null, "Where to start")),
          h(
            "div",
            { class: "card-body stack-sm" },
            placement.startWith.length
              ? h(
                  "ul",
                  { class: "list" },
                  placement.startWith.map((t) =>
                    h(
                      "a",
                      { class: "list-item", href: `#/tracks/${t.trackId}` },
                      icon("route", { size: 18 }),
                      h("div", { class: "grow title" }, t.title),
                      icon("chevron-right", { size: 14 }),
                    ),
                  ),
                )
              : h(
                  "p",
                  null,
                  "You answered every question correctly. Try the track quizzes for a deeper check.",
                ),
            placement.alreadyGood.length
              ? h(
                  "p",
                  { class: "small mut-2" },
                  `Looks comfortable already: ${placement.alreadyGood.map((t) => t.title).join(", ")}.`,
                )
              : null,
            h("p", { class: "small mut" }, placement.note),
          ),
        ),
      missed.length && !placement
        ? h(
            "div",
            { class: "callout warn mb-4" },
            h("strong", null, `${missed.length} to revisit`),
            "Read the explanations below, then run the matching steps in the track and try again.",
          )
        : null,
      h("h2", { class: "mb-3" }, "Review"),
      ...review,
    );
    toast({
      title: r.pass ? "Quiz passed" : "Quiz finished",
      body: `${r.pct}%`,
      kind: r.pass ? "ok" : "info",
    });
  }

  draw();
  cleanup.push(
    bind("1", "Choose option 1", () => pick(0), { group: "Quiz" }),
    bind("2", "Choose option 2", () => pick(1), { group: "Quiz" }),
    bind("3", "Choose option 3", () => pick(2), { group: "Quiz" }),
    bind("4", "Choose option 4", () => pick(3), { group: "Quiz" }),
    bind(
      "arrowright",
      "Next question",
      () => {
        if (st.i < attempt.questions.length - 1) {
          st.i++;
          persist();
          draw();
        }
      },
      { group: "Quiz" },
    ),
    bind(
      "arrowleft",
      "Previous question",
      () => {
        if (st.i > 0) {
          st.i--;
          persist();
          draw();
        }
      },
      { group: "Quiz" },
    ),
    bind(
      "f",
      "Flag the question",
      () => {
        const q = attempt.questions[st.i];
        st.flags.has(q.id) ? st.flags.delete(q.id) : st.flags.add(q.id);
        persist();
        draw();
      },
      { group: "Quiz" },
    ),
  );
  function pick(k) {
    const q = attempt.questions[st.i];
    if (k < q.options.length && !st.submitting) {
      st.answers[q.id] = k;
      persist();
      draw();
    }
  }
  return wrap;
}
