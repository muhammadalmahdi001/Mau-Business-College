// Batch 39: the assistants. /assistant talks to a role-played AI actor (FE-AI-01) and shows how each answer was produced (FE-AI-02);
// /assist holds the rule-based helpers for evidence and scenario runs (FE-AI-03). The AI only proposes: a person accepts or rejects, and nothing
// on these pages posts an entry, grades work or decides competence. Everything the API says about an answer is shown as text, never as markup.
import { html, raw, esc, token } from "./html.js";
import { pageHeader, table, notice, badge, statusBadge, stat, field, can } from "./components.js";
import { onSubmit, toast } from "./dom.js";
import { dateTime, label } from "./format.js";
import { wireActions } from "./forms.js";
import { flagButton, wireFlag, aiOffNotice } from "./view-batch46.js";

const enc = encodeURIComponent;
const isStaff = (me) => me && me.role !== "student";
const btn = (text, act, data = {}) =>
  html`<button
    class="btn"
    type="button"
    data-act="${act}"
    ${raw(
      Object.entries(data)
        .map(([k, v]) => ` data-${k}="${esc(v)}"`)
        .join(""),
    )}
  >
    ${text}
  </button>`;

export const CAPS = [
  ["read_company", "Read the company's records"],
  ["explain", "Explain things"],
  ["propose_message", "Suggest a message"],
  ["propose_journal", "Suggest a journal entry"],
  ["propose_score_suggestion", "Suggest a score"],
];

// ---- pure helpers (unit tested) ---------------------------------------------------------------------------------------
// Turns the checks the server ran on an answer into plain words. Unknown codes are shown as they are, never hidden.
export function flagText(f) {
  const s = String(f ?? ""),
    [kind, ...rest] = s.split(":"),
    arg = rest.join(":");
  switch (kind) {
    case "injection_blocked":
      return "Your message looked like an attempt to change the assistant's instructions, so it was not sent to the assistant.";
    case "fallback":
      return `The first choice of model could not answer, so a backup was used${arg ? ` (${arg})` : ""}.`;
    case "invalid_output":
      return `The answer failed a format check${arg ? `: ${arg}` : ""}.`;
    case "unsupported_number":
      return `The answer contained a number that was not in the information given${arg ? `: ${arg}` : ""}.`;
    case "blocked_action":
      return `The assistant suggested an action it is not allowed to take${arg ? `: ${arg}` : ""}.`;
    default:
      return s;
  }
}

// The body of POST /ai/chat. A conversation keeps one assistant and one company, so a reply repeats the first message's choices.
export function chatRequest(form, conv) {
  const message = String(form?.message ?? "").trim();
  if (!message) throw new Error("Write a message first.");
  if (message.length > 4000) throw new Error("Keep the message under 4,000 characters.");
  if (conv && conv.id)
    return {
      actor_key: conv.actor_key,
      message,
      ...(conv.company_id ? { company_id: conv.company_id } : {}),
      conversation_id: conv.id,
    };
  const key = String(form?.actor_key ?? "").trim();
  if (!key) throw new Error("Choose who you want to talk to.");
  return {
    actor_key: key,
    message,
    ...(String(form?.company_id ?? "").trim() ? { company_id: form.company_id.trim() } : {}),
  };
}

export function proposalText(p) {
  const d = p?.payload || {};
  return String(d.text || d.memo || d.message || d.description || JSON.stringify(d));
}

// One line saying what an assistant output was, for the list of outputs.
export function outputSummary(o) {
  const p = o?.payload || {};
  switch (o?.kind) {
    case "CLASSIFY":
      return (p.suggestions || []).length
        ? `Closest: ${p.suggestions[0].code} ${p.suggestions[0].title} (${p.suggestions[0].overlap_percent}% overlap)`
        : "No competency looked close";
    case "SUMMARY":
      return `${(p.summary || []).length} sentence${(p.summary || []).length === 1 ? "" : "s"} of ${p.source_sentences ?? "?"}`;
    case "RUBRIC":
      return `${(p.criteria || []).filter((c) => c.status === "SEEN").length} of ${(p.criteria || []).length} criteria appear in the text`;
    case "FEEDBACK":
      return String(p.draft || "").slice(0, 120);
    case "SOCRATIC":
      return `${(p.questions || []).length} questions`;
    case "DECISIONS":
      return `${p.percent_of_best ?? "?"}% of the best possible score`;
    case "CONVERSATION":
      return `Practice score ${p.percent ?? "?"}%`;
    default:
      return "";
  }
}

const footer = (r) => html`<p class="hint">${r.disclosure || ""} ${r.note || ""}</p>`;
// Renders one assistant response by kind. Everything dynamic goes through html``, so hostile text in evidence or a rubric is escaped.
export function renderResult(kind, r) {
  switch (kind) {
    case "classify":
      return html`${table({
        caption: "Competencies the text looks like evidence for",
        rows: r.suggestions || [],
        emptyText: "No competency looked close enough to suggest.",
        columns: [
          { label: "Competency", rowHeader: true, render: (s) => `${s.code} ${s.title}` },
          { label: "Overlap", num: true, render: (s) => `${s.overlap_percent}%` },
          { label: "Confidence", render: (s) => badge(s.confidence) },
          { label: "Matched words", render: (s) => (s.matched_terms || []).join(", ") },
        ],
      })}${footer(r)}`;
    case "summary":
      return html`<ol>
          ${(r.summary || []).map((x) => html`<li>${x}</li>`)}
        </ol>
        ${footer(r)}`;
    case "rubric":
      return html`${table({
        caption: "Rubric criteria and the evidence text",
        rows: r.criteria || [],
        columns: [
          { label: "Criterion", rowHeader: true, key: "description" },
          { label: "Appears", render: (c) => (c.status === "SEEN" ? "Yes" : "Check this") },
          { label: "Coverage", num: true, render: (c) => `${c.coverage_percent}%` },
          { label: "Missing words", render: (c) => (c.missing_terms || []).join(", ") },
        ],
      })}${footer(r)}`;
    case "feedback":
      return html`<p class="prewrap">${r.draft}</p>
        <p class="hint">Seen: ${r.seen}. To check: ${r.to_check}.</p>
        ${footer(r)}`;
    case "questions":
      return html`<ol>
          ${(r.questions || []).map((q) => html`<li>${q.question}</li>`)}
        </ol>
        ${footer(r)}`;
    case "decisions":
      return html`<dl class="stats">
          ${stat("Your score", r.score)}${stat("Best possible", r.best_possible)}${stat(
            "Of the best",
            `${r.percent_of_best}%`,
          )}${stat("Late decisions", r.late_decisions)}
        </dl>
        ${table({
          caption: "Stage by stage",
          rows: r.decisions || [],
          columns: [
            { label: "Stage", rowHeader: true, key: "title" },
            { label: "You chose", key: "chosen" },
            { label: "Score", num: true, key: "score" },
            { label: "Best possible", num: true, key: "best_possible" },
            { label: "Rank", render: (d) => label(d.rank) },
          ],
        })}${footer(r)}`;
    case "score":
      return html`<dl class="stats">
          ${stat("Practice score", `${r.total} of ${r.max}`, `${r.percent}%`)}${stat(
            "Messages scored",
            r.messages_scored,
          )}
        </dl>
        ${table({
          caption: "What was counted",
          rows: Object.entries(r.dimensions || {}).map(([k, v]) => ({ k, v })),
          columns: [
            { label: "Feature", rowHeader: true, render: (x) => label(x.k) },
            { label: "Points", num: true, key: "v" },
          ],
        })}${footer(r)}`;
    default:
      return html`<p>${JSON.stringify(r)}</p>`;
  }
}

export function renderWhy(t) {
  return html`<dl class="kv">
      <div>
        <dt>Produced by</dt>
        <dd>${t.model || "unknown"}</dd>
      </div>
      <div>
        <dt>Instructions version</dt>
        <dd>
          ${t.prompt && t.prompt.key ? `${t.prompt.key} v${t.prompt.version}` : "built-in default"}
        </dd>
      </div>
      <div>
        <dt>Checked by a person</dt>
        <dd>${t.human_reviewed ? "Yes" : "No"}</dd>
      </div>
      <div>
        <dt>Created</dt>
        <dd>${dateTime(t.created_at)}</dd>
      </div>
    </dl>
    <p>
      ${(t.checks_flagged || []).length
        ? "Checks that fired on this answer:"
        : "No automatic check fired on this answer."}
    </p>
    ${(t.checks_flagged || []).length
      ? html`<ul>
          ${t.checks_flagged.map((f) => html`<li>${flagText(f)}</li>`)}
        </ul>`
      : ""}
    <p class="hint">${t.note}</p>`;
}

// ---- AI actor chat (FE-AI-01, FE-AI-02) -------------------------------------------------------------------------------
export async function assistant(ctx) {
  const { api, me, query } = ctx;
  const [actors, cos, props, aiOn] = await Promise.all([
    api.get("/ai/actors", { limit: 100 }),
    api.get("/companies", { limit: 100 }).catch(() => ({ items: [] })),
    api.get("/ai/proposals", { status: "PROPOSED", limit: 50 }).catch(() => ({ items: [] })),
    api.get("/ai/enabled").catch(() => null),
  ]);
  let conv = null,
    convError = "";
  if (query.conv) {
    try {
      conv = await api.get(`/ai/conversations/${enc(query.conv)}`);
    } catch (e) {
      convError =
        e.status === 404
          ? "That conversation was not found. The link may be wrong, or it may belong to someone else."
          : e.detail || e.message;
    }
  }
  const list = (actors.items || []).filter((a) => a.enabled),
    name = (k) => (actors.items || []).find((a) => a.key === k)?.role_name || k;
  const aiTurns = conv ? conv.turns.filter((t) => t.speaker === "ai").length : 0,
    userTurns = conv ? conv.turns.filter((t) => t.speaker === "user").length : 0;
  const admin = can(me, "user.manage");
  return {
    title: "AI assistant",
    nav: "assistants",
    body: html`${pageHeader("AI assistant", {
        sub: "Talk to a role-played person, such as a customer or a supplier. It can suggest things; only you and your trainer decide.",
        actions: html`<a class="btn btn-quiet" href="#/assist">Evidence and run helpers</a>`,
      })}
      ${aiOffNotice(aiOn)}
      ${notice(
        "info",
        "AI answers can be wrong. Check them before you rely on them. An answer that fails a safety check is held back for a trainer to read. If an answer looks wrong, use Flag this answer and a person will review it.",
      )}
      ${convError ? notice("error", convError) : ""}
      ${conv
        ? html`<section class="panel" aria-labelledby="h-cv">
            <h2 id="h-cv">Conversation with ${name(conv.actor_key)}</h2>
            ${conv.turns.map(
              (t) =>
                html`<article class="turn turn-${t.speaker === "ai" ? "ai" : "me"}">
                  <h3>
                    ${t.speaker === "ai" ? name(conv.actor_key) : "You"}
                    <span class="hint">${dateTime(t.created_at)}</span>
                  </h3>
                  <p class="prewrap">${t.content}</p>
                  ${t.speaker === "ai"
                    ? html`<p class="hint">
                          AI-generated.
                          ${(t.flags || []).length ? badge("A check fired", "warn") : ""}
                          ${btn("Why this answer?", "why", { turn: t.id })} ${flagButton(t.id)}
                        </p>
                        <div id="why-${token(t.id)}" class="why" aria-live="polite"></div>`
                    : ""}
                </article>`,
            )}
            ${userTurns >= 2
              ? html`<p>
                    ${btn("Score my practice", "score", { conv: conv.id })}
                    <span class="hint"
                      >Counts features of your own messages, such as courtesy and figures. Practice
                      only.</span
                    >
                  </p>
                  <div id="score-out" aria-live="polite"></div>`
              : html`<p class="hint">Send at least two messages to get a practice score.</p>`}
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-msg">
        <h2 id="h-msg">${conv ? "Reply" : "Start a conversation"}</h2>
        ${list.length || conv
          ? html`<form id="chat" class="stack" novalidate>
              ${conv
                ? ""
                : html`${field({
                    id: "ch-actor",
                    name: "actor_key",
                    label: "Who do you want to talk to?",
                    required: true,
                    options: list.map((a) => ({ value: a.key, label: a.role_name })),
                  })}
                  ${field({
                    id: "ch-co",
                    name: "company_id",
                    label: "About which company (optional)",
                    options: [
                      { value: "", label: "(none)" },
                      ...(cos.items || []).map((c) => ({ value: c.id, label: c.name })),
                    ],
                    hint: "Choose a company if you want it to know that company's records.",
                  })}`}
              ${field({
                id: "ch-msg",
                name: "message",
                label: "Your message",
                type: "textarea",
                required: true,
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Send</button>${conv
                  ? html`<a class="btn btn-quiet" href="#/assistant">New conversation</a>`
                  : ""}
              </div>
            </form>`
          : notice(
              "warn",
              admin
                ? "No assistant is set up yet. Add one below."
                : "No assistant is set up for your institution yet. Ask your administrator.",
            )}
      </section>
      ${(props.items || []).length
        ? html`<section class="panel" aria-labelledby="h-pr">
            <h2 id="h-pr">Suggestions waiting for a decision</h2>
            ${table({
              caption: "Suggestions from assistants",
              rows: props.items,
              columns: [
                {
                  label: "Suggested",
                  rowHeader: true,
                  render: (p) => label(p.action.replace(/^propose_/, "")),
                },
                { label: "What", render: proposalText },
                { label: "From", render: (p) => name(p.actor_key) },
                {
                  label: "Decision",
                  render: (p) =>
                    html`${btn("Accept", "accept", { id: p.id })}
                    ${btn("Reject", "reject", { id: p.id })}`,
                },
              ],
            })}
            <p class="hint">
              Accepting only records your decision. Nothing is sent or posted for you; if you want
              to act on a suggestion, do it yourself on the usual screen.
            </p>
          </section>`
        : ""}
      ${admin
        ? html`<section class="panel" aria-labelledby="h-ad">
            <h2 id="h-ad">Set up an assistant</h2>
            <form id="actor" class="stack" novalidate>
              ${field({
                id: "ac-key",
                name: "key",
                label: "Key",
                required: true,
                hint: "Lower-case letters, digits and underscores, for example customer or supplier.",
              })}${field({
                id: "ac-name",
                name: "role_name",
                label: "Name shown to students",
                required: true,
              })}
              <fieldset>
                <legend>What it may do</legend>
                ${CAPS.map(
                  ([v, t], i) =>
                    html`<span class="choice"
                      ><input
                        type="checkbox"
                        id="ac-cap-${i}"
                        name="cap"
                        value="${v}"
                        ${v === "explain" ? raw(" checked") : ""}
                      /><label for="ac-cap-${i}">${t}</label></span
                    >`,
                )}
                <p class="hint">
                  An assistant can never post, approve, grade or decide competence, whatever is
                  ticked.
                </p>
              </fieldset>
              <div class="actions">
                <button class="btn btn-primary" type="submit">Save assistant</button>
              </div>
            </form>
            ${table({
              caption: "Assistants",
              rows: actors.items || [],
              emptyText: "None yet.",
              columns: [
                { label: "Key", rowHeader: true, key: "key" },
                { label: "Name", key: "role_name" },
                { label: "May", render: (a) => (a.capabilities || []).map(label).join(", ") },
                { label: "Enabled", render: (a) => (a.enabled ? "Yes" : "No") },
              ],
            })}
          </section>`
        : ""}`,
    mount(root) {
      onSubmit(root, "#chat", async (d) => {
        const body = chatRequest(d, conv);
        const r = await api.post("/ai/chat", body);
        toast(
          r.held ? "The answer was held back for a trainer to read." : "Answer received.",
          r.held ? "error" : "success",
        );
        ctx.nav(`#/assistant?conv=${enc(r.conversation_id)}`);
        if (query.conv === r.conversation_id) ctx.refresh();
      });
      onSubmit(root, "#actor", async (d, form) => {
        const caps = [...form.querySelectorAll('input[name="cap"]:checked')].map((x) => x.value);
        await api.put(`/ai/actors/${enc((d.key || "").trim())}`, {
          role_name: (d.role_name || "").trim(),
          capabilities: caps,
          enabled: true,
        });
        toast("Assistant saved.");
        ctx.refresh();
      });
      wireFlag(root, api); // FE-AI-02: flag an answer
      wireActions(
        root,
        {
          why: async (d, b) => {
            const t = await api.get(`/ai/turns/${enc(d.turn)}/transparency`);
            root.querySelector(`#why-${token(d.turn)}`).innerHTML = renderWhy(t).toString();
            b.disabled = false;
            return false;
          },
          score: async (d, b) => {
            const r = await api.post(`/assist/conversations/${enc(d.conv)}/score`, {});
            root.querySelector("#score-out").innerHTML = renderResult("score", r).toString();
            b.disabled = false;
            return false;
          },
          accept: async (d) => {
            await api.post(`/ai/proposals/${enc(d.id)}/decision`, { accept: true });
            return "Decision recorded.";
          },
          reject: async (d) => {
            await api.post(`/ai/proposals/${enc(d.id)}/decision`, { accept: false });
            return "Decision recorded.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ---- rule-based helpers for evidence and runs (FE-AI-03) --------------------------------------------------------------
export async function assist(ctx) {
  const { api, me, query } = ctx,
    staff = isStaff(me);
  const kind = query.kind || "";
  const [pf, runs, outs] = await Promise.all([
    !staff
      ? api.get(`/students/${enc(me.user_id)}/portfolio`).catch(() => ({ items: [] }))
      : Promise.resolve(null),
    api.get("/scenarios/runs", { limit: 100 }).catch(() => ({ items: [] })),
    api.get("/assist/outputs", { kind, limit: 50 }),
  ]);
  const evidence = pf
    ? (pf.items || []).flatMap((i) =>
        (i.evidence || []).map((e) => ({
          value: e.id,
          label: `${e.title} (${i.competency.code})`,
        })),
      )
    : [];
  const KINDS = [
    "CLASSIFY",
    "SUMMARY",
    "RUBRIC",
    "CONVERSATION",
    "DECISIONS",
    "SOCRATIC",
    "FEEDBACK",
  ];
  const area = (id, title, hint, inner) =>
    html`<section class="panel" aria-labelledby="h-${id}">
      <h2 id="h-${id}">${title}</h2>
      <p class="hint">${hint}</p>
      ${inner}
      <div id="out-${id}" aria-live="polite"></div>
    </section>`;
  return {
    title: "Evidence and run helpers",
    nav: "assistants",
    body: html`${pageHeader("Evidence and run helpers", {
        sub: "Fixed-rule helpers. No model is involved, they only suggest, and a person decides.",
        actions: html`<a class="btn btn-quiet" href="#/assistant">AI assistant</a>`,
      })}
      ${area(
        "classify",
        "Which competency does this look like evidence for?",
        "Compares your words with the wording of each competency. It does not judge whether the work is right.",
        html`<form id="f-classify" class="stack" novalidate>
          ${field({ id: "cl-text", name: "text", label: "Text", type: "textarea", required: true })}
          <div class="actions"><button class="btn" type="submit">Suggest competencies</button></div>
        </form>`,
      )}
      ${area(
        "evidence",
        "Work on a piece of evidence",
        "Summary: sentences copied from the evidence. Rubric check: which rubric words appear. Feedback draft: for an assessor to edit, never sent.",
        html`<div class="stack">
          ${staff
            ? field({
                id: "ev-id",
                name: "evidence",
                label: "Evidence id",
                value: query.evidence || "",
                required: true,
                hint: "Open the evidence from the assessment queue to find its id in the address.",
              })
            : evidence.length
              ? field({
                  id: "ev-id",
                  name: "evidence",
                  label: "Evidence",
                  required: true,
                  options: evidence,
                })
              : html`<p class="table-empty">
                  You have no evidence yet. <a href="#/evidence/new">Capture some</a> first.
                </p>`}
          <div class="actions">
            ${btn("Summarise", "summary")}${btn("Check against the rubric", "rubric")}${staff
              ? btn("Draft feedback", "feedback")
              : ""}
          </div>
        </div>`,
      )}
      ${area(
        "run",
        "Work on a scenario run",
        "Socratic questions never say which option is best. The decision analysis works on a finished run.",
        html`<div class="stack">
          ${(runs.items || []).length
            ? field({
                id: "run-id",
                name: "run",
                label: "Run",
                required: true,
                options: runs.items.map((r) => ({
                  value: r.id,
                  label: `${dateTime(r.created_at)} · ${label(r.status)} · score ${r.data.score}`,
                })),
              })
            : html`<p class="table-empty">
                There is no run yet. <a href="#/scenarios">Start a scenario</a>.
              </p>`}
          <div class="actions">
            ${btn("Ask me questions", "questions")}${btn("Analyse my decisions", "decisions")}
          </div>
        </div>`,
      )}
      <section class="panel" aria-labelledby="h-outs">
        <h2 id="h-outs">Earlier helper results</h2>
        <form class="inline-form" data-nav="#/assist" aria-label="Filter results">
          ${field({
            id: "o-kind",
            name: "kind",
            label: "Kind",
            options: [
              { value: "", label: "All" },
              ...KINDS.map((k) => ({ value: k, label: label(k) })),
            ],
            value: kind,
          })}<button class="btn" type="submit">Filter</button>
        </form>
        ${table({
          caption: "Helper results",
          rows: outs.items || [],
          emptyText: "Nothing yet.",
          columns: [
            { label: "When", rowHeader: true, render: (o) => dateTime(o.created_at) },
            { label: "Kind", render: (o) => label(o.kind) },
            { label: "What", render: outputSummary },
            { label: "Status", render: (o) => statusBadge(o.status) },
            ...(staff
              ? [
                  {
                    label: "Decision",
                    render: (o) =>
                      o.status === "PROPOSED"
                        ? html`${btn("Accept", "o-accept", { id: o.id })}
                          ${btn("Reject", "o-reject", { id: o.id })}`
                        : "",
                  },
                ]
              : []),
          ],
        })}
      </section>`,
    mount(root) {
      const show = (id, kindName, r) => {
        root.querySelector(`#out-${id}`).innerHTML = renderResult(kindName, r).toString();
      };
      const sel = (id) => (root.querySelector(`#${id}`)?.value || "").trim();
      const need = (v, what) => {
        if (!v) throw new Error(`Choose ${what} first.`);
        return v;
      };
      onSubmit(root, "#f-classify", async (d) => {
        if (!(d.text || "").trim()) throw new Error("Text: enter a value.");
        show("classify", "classify", await api.post("/assist/classify", { text: d.text.trim() }));
      });
      wireActions(
        root,
        {
          summary: async (_, b) => {
            show(
              "evidence",
              "summary",
              await api.post(
                `/assist/evidence/${enc(need(sel("ev-id"), "a piece of evidence"))}/summary`,
                {},
              ),
            );
            b.disabled = false;
            return false;
          },
          rubric: async (_, b) => {
            show(
              "evidence",
              "rubric",
              await api.post(
                `/assist/evidence/${enc(need(sel("ev-id"), "a piece of evidence"))}/rubric-check`,
                {},
              ),
            );
            b.disabled = false;
            return false;
          },
          feedback: async (_, b) => {
            show(
              "evidence",
              "feedback",
              await api.post(
                `/assist/evidence/${enc(need(sel("ev-id"), "a piece of evidence"))}/feedback-draft`,
                {},
              ),
            );
            b.disabled = false;
            return false;
          },
          questions: async (_, b) => {
            show(
              "run",
              "questions",
              await api.post(`/assist/runs/${enc(need(sel("run-id"), "a run"))}/questions`, {}),
            );
            b.disabled = false;
            return false;
          },
          decisions: async (_, b) => {
            show(
              "run",
              "decisions",
              await api.post(`/assist/runs/${enc(need(sel("run-id"), "a run"))}/decisions`, {}),
            );
            b.disabled = false;
            return false;
          },
          "o-accept": async (d) => {
            await api.post(`/assist/outputs/${enc(d.id)}/decision`, { accept: true });
            return "Accepted.";
          },
          "o-reject": async (d) => {
            await api.post(`/assist/outputs/${enc(d.id)}/decision`, { accept: false });
            return "Rejected.";
          },
        },
        { onDone: () => ctx.refresh(), onError: () => {} },
      );
    },
  };
}
