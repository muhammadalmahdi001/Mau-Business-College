// Lab brief dock: the scenario text, graded objectives, hints, and the trainer's view of causes and the fix.
import {
  h,
  get,
  post,
  mount,
  badge,
  callout,
  table,
  fmt,
  attempt,
  describeError,
  ApiError,
  isStaff,
  confirmDialog,
  toast,
  levelBadge,
  kv,
} from "./kit.js";

export function scenarioPanel(ctx) {
  const root = h("div", {
    class: "cols c2",
    style: { gridTemplateColumns: "1.1fr 1fr", alignItems: "start" },
  });
  const left = h("div", { class: "stack" });
  const right = h("div", { class: "stack" });
  root.append(left, right);
  let catalogueEntry = null;
  let grading = false;

  const base = () => `/projects/${ctx.projectId()}`;
  const sc = () => ctx.project().scenario;

  async function loadBrief() {
    const s = sc();
    if (!s) {
      mount(left, callout("", "This project is not a graded lab."));
      return;
    }
    if (!catalogueEntry)
      catalogueEntry = await get(`/scenarios/${encodeURIComponent(s.id)}`).catch(() => null);
    draw();
  }

  function draw() {
    const s = sc();
    if (!s) return;
    const grade = s.lastGrade;
    mount(
      left,
      h(
        "section",
        { class: "card" },
        h(
          "div",
          { class: "card-h" },
          h("h3", null, s.title),
          levelBadge(s.level),
          badge(`${s.objectives.reduce((t, o) => t + o.points, 0)} points`),
        ),
        h(
          "div",
          { class: "card-b stack" },
          h("p", null, s.briefing),
          s.faults?.length
            ? h(
                "div",
                null,
                h("h4", null, "What you were told is wrong"),
                s.faults.map((f) => callout("warn", h("b", null, `${f.title}. `), f.symptom)),
              )
            : null,
          h(
            "div",
            { class: "row wrap" },
            (s.topics || []).map((t) => badge(t)),
          ),
        ),
      ),
      objectivesCard(s, grade),
    );
    drawRight();
  }

  function objectivesCard(s, grade) {
    const byId = Object.fromEntries((grade?.results || []).map((r) => [r.id, r]));
    return h(
      "section",
      { class: "card" },
      h(
        "div",
        { class: "card-h" },
        h("h3", null, "Objectives"),
        grade
          ? badge(`${grade.score} of ${grade.max}`, grade.passedAll ? "up" : "warn")
          : badge("not graded yet"),
        h(
          "button",
          { class: "btn primary sm", type: "button", disabled: grading, onclick: runGrade },
          grading ? "Grading…" : "Grade my work",
        ),
      ),
      h(
        "div",
        { class: "card-b" },
        grade?.passedAll
          ? callout(
              "good",
              h("b", null, "Solved. "),
              grade.penaltyPct
                ? `Hints cost ${grade.penaltyPct}% so your final score is ${grade.finalScore}.`
                : `Full marks, no hints used.`,
            )
          : null,
        s.objectives.map((o) => {
          const r = byId[o.id];
          return h(
            "div",
            { class: `objective ${r ? (r.passed ? "pass" : "fail") : ""}` },
            h("span", { class: "mark" }, r ? (r.passed ? "✓" : "✕") : ""),
            h(
              "div",
              { class: "grow" },
              h("div", null, o.title),
              r ? h("div", { class: "small muted" }, r.detail) : null,
            ),
            badge(
              `${r ? (r.points ?? (r.passed ? o.points : 0)) : 0} / ${o.points}`,
              r?.passed ? "up" : "",
            ),
          );
        }),
        grade
          ? h(
              "p",
              { class: "hint", style: { marginTop: "8px" } },
              `${grade.gradedAt ? `Graded ${fmt.ago(new Date(grade.gradedAt).toISOString())}. ` : ""}Marking runs real pings and checks on a copy of your network.`,
            )
          : h(
              "p",
              { class: "hint" },
              "Marking runs real pings and checks on a copy of your network, so fix, then grade.",
            ),
      ),
    );
  }

  async function runGrade() {
    grading = true;
    draw();
    try {
      await post(`${base()}/grade`, {});
      await ctx.refresh({ quiet: true });
    } catch (e) {
      toast(
        e instanceof ApiError && e.status === 429
          ? "Grading is rate limited. Wait a few seconds and try again."
          : describeError(e),
        "err",
      );
    } finally {
      grading = false;
      draw();
    }
  }

  // ---------------------------------------------------------------- hints and trainer tools
  function drawRight() {
    const s = sc();
    const revealed = s.hintsRevealed || [];
    const total = s.hintCount ?? catalogueEntry?.hintCount ?? 0;
    const hintBox = h(
      "section",
      { class: "card" },
      h(
        "div",
        { class: "card-h" },
        h("h3", null, "Hints"),
        badge(`${revealed.length} of ${total} used`),
      ),
      h(
        "div",
        { class: "card-b stack" },
        revealed.length
          ? h(
              "ol",
              { style: { margin: 0, paddingLeft: "20px" } },
              revealed.map((x) => h("li", { style: { marginBottom: "6px" } }, x)),
            )
          : h(
              "p",
              { class: "muted" },
              "No hints used. Start with ping from the affected host, then work outwards one hop at a time.",
            ),
        revealed.length < total
          ? h(
              "div",
              null,
              h(
                "button",
                { class: "btn sm", type: "button", onclick: revealHint },
                `Reveal hint ${revealed.length + 1}`,
              ),
              h("span", { class: "hint" }, " Each hint reduces your final score."),
            )
          : h("p", { class: "hint" }, "That is every hint for this lab."),
      ),
    );
    mount(right, hintBox, isStaff() ? staffCard() : null);
  }

  async function revealHint() {
    if (
      !(await confirmDialog(
        "Reveal a hint",
        "Hints reduce your final score on this lab. Reveal the next one?",
        { confirmLabel: "Reveal" },
      ))
    )
      return;
    const res = await attempt(() => post(`${base()}/hint`, {}));
    if (res) {
      toast(`Hint ${res.number}: score penalty is now ${res.penaltyPct}%`);
      await ctx.refresh({ quiet: true });
      draw();
    }
  }

  function staffCard() {
    const out = h("div", { class: "stack" });
    const owner = ctx.project().owner;
    const q = owner && owner !== undefined ? `?owner=${encodeURIComponent(owner)}` : "";
    return h(
      "section",
      { class: "card" },
      h("div", { class: "card-h" }, h("h3", null, "Trainer tools"), badge("staff only", "info")),
      h(
        "div",
        { class: "card-b stack" },
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              onclick: async () => {
                const r = await attempt(() => get(`${base()}/solution${q}`));
                if (!r) return;
                mount(
                  out,
                  h(
                    "div",
                    { class: "stack" },
                    h("h4", null, "Hidden causes"),
                    h(
                      "ul",
                      { style: { margin: 0, paddingLeft: "18px" } },
                      r.causes.map((c) => h("li", null, c)),
                    ),
                    h("h4", null, "The fix"),
                    r.solution.map((st) =>
                      h(
                        "div",
                        null,
                        h("b", null, st.device),
                        h(
                          "pre",
                          {
                            class: "mono",
                            style: {
                              background: "var(--paper-2)",
                              padding: "8px",
                              borderRadius: "6px",
                            },
                          },
                          (st.shell || st.cli || []).join("\n"),
                        ),
                      ),
                    ),
                  ),
                );
              },
            },
            "Show causes and fix",
          ),
          h(
            "button",
            {
              class: "btn sm danger",
              type: "button",
              onclick: async () => {
                if (
                  !(await confirmDialog(
                    "Apply the solution",
                    "Apply the reference fix to this project and grade it? This overwrites the learner configuration.",
                    { confirmLabel: "Apply fix", danger: true },
                  ))
                )
                  return;
                const r = await attempt(() => post(`${base()}/solve${q}`, {}), {
                  ok: (x) => `Fix applied: ${x.grade.score} of ${x.grade.max}`,
                });
                if (r) {
                  await ctx.refresh({ quiet: true });
                  draw();
                }
              },
            },
            "Apply the fix",
          ),
        ),
        out,
      ),
    );
  }

  ctx.on((t) => {
    if (t === "project" || t === "reset") {
      if (sc()) draw();
    }
  });
  loadBrief();
  return { node: root, onShow: loadBrief };
}
