// Batch 51 (part 1): screens for routes that batches 48-50 built and nothing used yet. Every rule stays on the server; these screens ask, show the answer
// and show the refusal.
//   /privacy                       SXSEC017/018  consent per purpose, ask for a copy of your data, ask for erasure; administrators decide, hand over, run retention
//   /c/:cid/roleplay               AI001-AI025   the persona catalogue, start a role-play, your sessions
//   /c/:cid/roleplay/:sid          AI006         the conversation, the observation sheet (staff), endorse (assessor), submit as evidence (student)
//   /scenarios/director            AI026         a seeded plan of suggested events; apply it to a company's calendar
import { html, raw, esc } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  stat,
  statusBadge,
  badge,
  empty,
  can,
  field,
} from "./components.js";
import { toast, confirmAction, askText, onSubmit, saveBlob } from "./dom.js";
import { label, date, dateTime, today, isIsoDate } from "./format.js";
import { wireActions } from "./forms.js";
import { renderData } from "./view-batch41.js";
import * as h from "./helpers51.js";

const enc = encodeURIComponent;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const guard = (me, ...perms) => {
  if (!can(me, ...perms))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};
const btn = (text, act, data = {}, cls = "btn") =>
  html`<button
    class="${cls}"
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
const SR = (x) => html`<span class="sr-only"> ${x}</span>`;
const short = (id) => (id ? String(id).slice(0, 8) : "");
const result = (id) => html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const show = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus?.();
  }
};

// ============================================================================================ /privacy
export async function privacy(ctx) {
  const { api, me } = ctx;
  const admin = can(me, "user.manage");
  const [consents, exportsRes, erasuresRes, users, retention] = (
    await Promise.allSettled([
      api.get("/privacy/consents"),
      api.get("/privacy/exports"),
      api.get("/privacy/erasures"),
      admin ? api.get("/users", { limit: 200 }) : Promise.resolve(null),
      admin ? api.get("/privacy/retention") : Promise.resolve(null),
    ])
  ).map((r) => (r.status === "fulfilled" ? r.value : null));
  const cons = consents?.consents || {},
    exps = asItems(exportsRes),
    eras = asItems(erasuresRes);
  const people = new Map(asItems(users).map((u) => [u.id, u.name || u.email]));
  const who = (id) => (id === (me.user_id || me.id) ? "You" : people.get(id) || short(id));
  const ownErasureOpen = h.hasOpenErasure(eras, me.user_id || me.id);

  const consentPanel = html`<section class="panel" aria-labelledby="h-cons">
    <h2 id="h-cons">Your consent</h2>
    <p class="hint">
      A feature that needs your consent stays on until you say no. Each answer is recorded, and the
      latest one counts from the next request.
    </p>
    ${table({
      caption: "Consent by purpose",
      rows: h.CONSENT_PURPOSES,
      columns: [
        {
          label: "Purpose",
          rowHeader: true,
          render: (p) => html`<strong>${p.title}</strong><br /><span class="hint">${p.text}</span>`,
        },
        {
          label: "Now",
          render: (p) => {
            const s = h.consentState(cons, p.id);
            return html`${badge(h.consentText(s), h.consentTone(s))}${s.since
              ? html`<br /><span class="hint">since ${date(s.since)}</span>`
              : ""}`;
          },
        },
        {
          label: "Change",
          render: (p) => {
            const s = h.consentState(cons, p.id);
            return s.on
              ? btn(
                  html`Withdraw${SR(p.title)}`,
                  "consent-no",
                  { purpose: p.id, title: p.title },
                  "btn btn-quiet",
                )
              : btn(
                  html`Give consent again${SR(p.title)}`,
                  "consent-yes",
                  { purpose: p.id },
                  "btn btn-quiet",
                );
          },
        },
      ],
    })}
  </section>`;

  const exportPanel = html`<section class="panel" aria-labelledby="h-exp">
    <h2 id="h-exp">A copy of your data</h2>
    <p class="hint">
      An administrator who is not you approves the request first. Once approved you can download the
      copy one time.
    </p>
    <form id="f-exp" class="inline-form" novalidate>
      ${field({
        id: "exp-reason",
        name: "reason",
        label: "Why do you want it?",
        required: true,
      })}<button class="btn btn-primary" type="submit">Ask for a copy</button>
    </form>
    ${table({
      caption: "Data export requests",
      rows: exps,
      emptyText: "No export requests.",
      columns: [
        { label: "Asked", rowHeader: true, render: (r) => dateTime(r.created_at) },
        ...(admin
          ? [
              {
                label: "For",
                render: (r) => r.subject_name || r.subject_email || who(r.subject_user_id),
              },
            ]
          : []),
        { label: "Reason", key: "reason" },
        { label: "State", render: (r) => badge(r.status, h.requestTone(r.status)) },
        {
          label: "Change",
          render: (r) =>
            html`${h.exportMoves(r, me, admin).includes("decide")
              ? html`${btn(
                  html`Approve${SR("export request")}`,
                  "exp-approve",
                  { id: r.id },
                  "btn btn-quiet",
                )}
                ${btn(
                  html`Refuse${SR("export request")}`,
                  "exp-refuse",
                  { id: r.id },
                  "btn btn-quiet",
                )}`
              : ""}${h.exportMoves(r, me, admin).includes("fulfil")
              ? btn("Download once", "exp-fulfil", { id: r.id })
              : ""}${r.status === "FULFILLED" && r.export_sha256
              ? html`<span class="hint">Fingerprint ${String(r.export_sha256).slice(0, 12)}</span>`
              : ""}`,
        },
      ],
    })}
  </section>`;

  const erasePanel = html`<section class="panel" aria-labelledby="h-era">
    <h2 id="h-era">Erase my account</h2>
    <p class="hint">
      Erasing de-identifies your account. Records the institution must keep, such as the audit trail
      and decided assessments, are kept without your name. A different administrator must approve
      it, and it cannot be undone.
    </p>
    ${ownErasureOpen
      ? notice("info", "You already have an erasure request waiting.")
      : html`<form id="f-era" class="inline-form" novalidate>
          ${field({
            id: "era-reason",
            name: "reason",
            label: "Why do you want it?",
            required: true,
          })}<button class="btn btn-danger" type="submit">Ask for erasure</button>
        </form>`}
    ${table({
      caption: "Erasure requests",
      rows: eras,
      emptyText: "No erasure requests.",
      columns: [
        { label: "Asked", rowHeader: true, render: (r) => dateTime(r.created_at) },
        ...(admin ? [{ label: "Person", render: (r) => who(r.subject_user_id) }] : []),
        { label: "Reason", key: "reason" },
        { label: "State", render: (r) => badge(r.status, h.requestTone(r.status)) },
        {
          label: "Decision",
          render: (r) =>
            r.decision_reason ? r.decision_reason : r.decided_at ? date(r.decided_at) : "",
        },
        {
          label: "Change",
          render: (r) =>
            html`${h.erasureMoves(r, me, admin).includes("decide")
              ? html`${btn(
                  html`Approve${SR("erasure")}`,
                  "era-approve",
                  { id: r.id },
                  "btn btn-quiet",
                )}
                ${btn(html`Refuse${SR("erasure")}`, "era-refuse", { id: r.id }, "btn btn-quiet")}`
              : ""}${h.erasureMoves(r, me, admin).includes("execute")
              ? btn("Carry it out", "era-exec", { id: r.id }, "btn btn-danger")
              : ""}${r.report
              ? html`<details>
                  <summary>What was erased and kept</summary>
                  ${renderData(r.report)}
                </details>`
              : ""}`,
        },
      ],
    })}
  </section>`;

  const adminPanels = admin
    ? html` <section class="panel" aria-labelledby="h-blk">
          <h2 id="h-blk">Before erasing someone</h2>
          <form id="f-blk" class="inline-form" novalidate>
            <div class="field">
              <label for="blk-user">Person</label
              ><select id="blk-user" name="user_id" required>
                <option value="">Choose a person</option>
                ${[...people].map(([id, n]) => html`<option value="${id}">${n}</option>`)}
              </select>
            </div>
            <button class="btn" type="submit">What would stop it?</button>
          </form>
          ${result("blk-out")}
        </section>
        <section class="panel" aria-labelledby="h-ret">
          <h2 id="h-ret">How long records are kept</h2>
          <p class="hint">
            A rule says how many days a kind of record is kept. Running retention removes only logs
            and scan results; sessions, print logs and the audit trail are reported, never deleted.
            The audit trail must be kept at least 365 days.
          </p>
          ${table({
            caption: "Retention rules",
            rows: asItems(retention),
            emptyText: "No rules are set.",
            columns: [
              { label: "Records", rowHeader: true, render: (r) => h.retentionText(r.subject) },
              { label: "Kept for (days)", num: true, key: "days" },
              { label: "Past the rule now", num: true, key: "expired" },
              {
                label: "Run removes them",
                render: (r) => (r.purgeable ? "Yes" : "No, report only"),
              },
            ],
          })}
          <form id="f-ret" class="inline-form" novalidate>
            <div class="field">
              <label for="ret-subject">Records</label
              ><select id="ret-subject" name="subject" required>
                <option value="">Choose</option>
                ${(retention?.subjects || Object.keys(h.RETENTION_TEXT)).map(
                  (s) => html`<option value="${s}">${h.retentionText(s)}</option>`,
                )}
              </select>
            </div>
            ${field({
              id: "ret-days",
              name: "days",
              label: "Keep for (days)",
              type: "number",
              required: true,
              attrs: ' inputmode="numeric" min="1"',
            })}<button class="btn btn-primary" type="submit">Save rule</button>
          </form>
          <div class="actions">
            <button class="btn btn-danger" type="button" data-act="ret-run">
              Run retention now
            </button>
          </div>
          ${result("ret-out")}
        </section>`
    : "";

  const calendarPanel = html`<section class="panel" aria-labelledby="h-cal">
    <h2 id="h-cal">Calendar feed</h2>
    <p class="hint">
      Download your deadlines, scenario-run
      deadlines${me.role === "student" ? ", assessment dates and attachment dates" : ""} as an .ics
      file for your own calendar. It is a one-way copy, built for the date you choose.
    </p>
    <form id="f-ics" class="inline-form" novalidate>
      ${field({
        id: "ics-asof",
        name: "as_of",
        label: "As of",
        type: "date",
        value: today(),
        required: true,
      })}
      ${field({
        id: "ics-days",
        name: "within_days",
        label: "Days ahead",
        type: "number",
        value: "60",
        attrs: ' inputmode="numeric" min="1" max="365"',
      })}<button class="btn" type="submit">Download calendar</button>
    </form>
  </section>`;

  return {
    title: "Privacy and data",
    nav: "security",
    body: html`${pageHeader("Privacy and data", {
      sub: "Your consent, a copy of your data, erasure and your calendar.",
      actions: html`<a class="btn btn-quiet" href="#/security">Account and security</a>`,
    })}
    ${consentPanel}${exportPanel}${erasePanel}${adminPanels}${calendarPanel}`,
    mount(root) {
      wireActions(
        root,
        {
          "consent-no": async (d) => {
            if (
              !(await confirmAction(
                `Withdraw consent for "${d.title}"? The feature stops working for you from your next request.`,
                { confirmText: "Withdraw", danger: false },
              ))
            )
              return false;
            await api.post("/privacy/consents", { purpose: d.purpose, granted: false });
            return "Consent withdrawn.";
          },
          "consent-yes": async (d) => {
            await api.post("/privacy/consents", { purpose: d.purpose, granted: true });
            return "Consent recorded.";
          },
          "exp-approve": async (d) => {
            await api.post(`/privacy/exports/${enc(d.id)}/decision`, { approve: true });
            return "Approved.";
          },
          "exp-refuse": async (d) => {
            const r = await askText("Refuse this export request", {
              label: "Reason",
              danger: true,
              confirmText: "Refuse",
              check: (t) => h.reasonProblem(t),
            });
            if (r === null) return false;
            await api.post(`/privacy/exports/${enc(d.id)}/decision`, { approve: false, reason: r });
            return "Refused.";
          },
          "exp-fulfil": async (d) => {
            if (
              !(await confirmAction(
                "Download your data now? You can only do this once for this request.",
                { confirmText: "Download", danger: false },
              ))
            )
              return false;
            const r = await api.post(`/privacy/exports/${enc(d.id)}/fulfil`, {});
            saveBlob(
              new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" }),
              h.exportFileName(d.id),
            );
            return `Downloaded. Fingerprint ${String(r.sha256 || "").slice(0, 12)}.`;
          },
          "era-approve": async (d) => {
            if (
              !(await confirmAction(
                "Approve this erasure? Once it is carried out the person's account is de-identified for good.",
                { confirmText: "Approve" },
              ))
            )
              return false;
            await api.post(`/privacy/erasures/${enc(d.id)}/decision`, { approve: true });
            return "Approved. It still has to be carried out.";
          },
          "era-refuse": async (d) => {
            const r = await askText("Refuse this erasure request", {
              label: "Reason",
              danger: true,
              confirmText: "Refuse",
              check: (t) => h.reasonProblem(t),
            });
            if (r === null) return false;
            await api.post(`/privacy/erasures/${enc(d.id)}/decision`, {
              approve: false,
              reason: r,
            });
            return "Refused.";
          },
          "era-exec": async (d) => {
            if (
              !(await confirmAction(
                "Carry out this erasure now? The account is de-identified and this cannot be undone.",
                { confirmText: "Erase the account" },
              ))
            )
              return false;
            const r = await api.post(`/privacy/erasures/${enc(d.id)}/execute`, {});
            return `Done: ${r.status || "COMPLETED"}.`;
          },
          "ret-run": async () => {
            if (
              !(await confirmAction(
                "Run the retention rules now? Logs and scan results past their rule are removed for good.",
                { confirmText: "Run retention" },
              ))
            )
              return false;
            const r = await api.post("/privacy/retention/apply", {});
            show(root, "ret-out", html`${notice("info", "Retention ran.")}${renderData(r.purged)}`);
            return "Retention ran.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      onSubmit(root, "#f-exp", async (d) => {
        const p = h.reasonProblem(d.reason);
        if (p) throw new Error(p);
        await api.post("/privacy/exports", { reason: d.reason.trim() });
        toast("Request sent.");
        ctx.refresh();
      });
      onSubmit(root, "#f-era", async (d) => {
        const p = h.reasonProblem(d.reason);
        if (p) throw new Error(p);
        await api.post("/privacy/erasures", { reason: d.reason.trim() });
        toast("Request sent.");
        ctx.refresh();
      });
      onSubmit(root, "#f-blk", async (d) => {
        if (!d.user_id) throw new Error("Choose a person.");
        const r = await api.get("/privacy/erasures/blockers", { user_id: d.user_id });
        show(
          root,
          "blk-out",
          (r.blockers || []).length
            ? html`${notice("error", "These would stop the erasure:")}
                <ul class="plain">
                  ${r.blockers.map((b) => html`<li>${b}</li>`)}
                </ul>`
            : notice("success", "Nothing stops this person being erased."),
        );
      });
      onSubmit(root, "#f-ret", async (d) => {
        const b = h.retentionBody(d);
        await api.put(`/privacy/retention/${enc(b.subject)}`, { days: b.days });
        toast("Rule saved.");
        ctx.refresh();
      });
      onSubmit(root, "#f-ics", async (d) => {
        if (!isIsoDate(d.as_of)) throw new Error("Choose a real date.");
        const q = { as_of: d.as_of };
        if (String(d.within_days || "").trim()) q.within_days = d.within_days.trim();
        const text = await api.text("/me/calendar.ics", q);
        saveBlob(new Blob([text], { type: "text/calendar" }), "my-lab-calendar.ics");
        toast("Calendar downloaded.");
      });
    },
  };
}

// ============================================================================================ role-play
const PERSONA_PAGE = (c, sid) => `#/c/${enc(c.id)}/roleplay${sid ? "/" + enc(sid) : ""}`;

export async function roleplays(ctx) {
  const { api, company: c, me } = ctx,
    P = `/companies/${enc(c.id)}`;
  const [cat, sessions] = await Promise.all([
    api.get("/personas"),
    api.get(`${P}/persona-sessions`, { limit: 200 }),
  ]);
  const personas = asItems(cat),
    list = asItems(sessions);
  return {
    title: "Role-play",
    company: c,
    tab: "roleplay",
    body: html`${pageHeader("Role-play practice", {
        sub: "Talk to a customer, supplier, manager or other persona. They answer from facts of their own, by rules and not by a language model, and the score is for your practice only.",
      })}
      ${notice(
        "info",
        "These conversations are rule-based. The persona reacts to what you offer (an apology, a remedy, a date, a question) and gets impatient with what irritates it. Nothing here decides a competency.",
      )}
      <section class="panel" aria-labelledby="h-new">
        <h2 id="h-new">Start a conversation</h2>
        <form id="f-start" class="stack" novalidate>
          <div class="field">
            <label for="p-persona"
              >Who do you want to talk to?<span class="req"> (required)</span></label
            >
            <select id="p-persona" name="persona" required>
              <option value="">Choose a persona</option>
              ${personas.map(
                (p) =>
                  html`<option value="${p.key}">
                    ${p.title}: ${p.tone}, likes
                    ${(p.likes || []).join(", ") || "nothing in particular"}, irritated by
                    ${p.irritated_by}
                  </option>`,
              )}
            </select>
          </div>
          <div class="field">
            <label for="p-assessed">Should an assessor be able to observe it?</label
            ><select id="p-assessed" name="assessed">
              <option value="false">No, practice only</option>
              <option value="true">Yes, it can become evidence</option>
            </select>
            <p class="hint">
              An observed conversation gets an observation sheet for staff. It decides nothing by
              itself.
            </p>
          </div>
          ${field({
            id: "p-seed",
            name: "seed",
            label: "Seed (optional)",
            type: "number",
            attrs: ' inputmode="numeric" min="0"',
            hint: "The same seed gives the same situation, so a class can try the same case.",
          })}
          <div class="actions"><button class="btn btn-primary" type="submit">Start</button></div>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-list">
        <h2 id="h-list">
          ${me.role === "student" ? "Your conversations" : "Conversations in this company"}
        </h2>
        ${table({
          caption: "Role-plays",
          rows: list,
          emptyText: "No conversations yet.",
          columns: [
            {
              label: "Persona",
              rowHeader: true,
              render: (s) => html`<a href="${PERSONA_PAGE(c, s.id)}">${s.title}</a>`,
            },
            { label: "Situation", key: "situation" },
            { label: "State", render: (s) => badge(s.status, h.sessionTone(s.status)) },
            { label: "Turns", num: true, key: "turns_used" },
            {
              label: "Practice score",
              num: true,
              render: (s) => (s.score === null || s.score === undefined ? "" : s.score),
            },
            { label: "Observed", render: (s) => (s.assessed ? "Yes" : "No") },
          ],
        })}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-start", async (d) => {
        if (!d.persona) throw new Error("Choose a persona.");
        const body = { persona: d.persona, assessed: d.assessed === "true" };
        const seed = h.seedFrom(d.seed);
        if (seed !== undefined) body.seed = seed;
        const s = await api.post(`${P}/persona-sessions`, body);
        ctx.nav(PERSONA_PAGE(c, s.id));
      });
    },
  };
}

const turnLine = (t) =>
  html`<li class="turn turn-${t.speaker === "STUDENT" ? "me" : "them"}">
    <strong>${t.speaker === "STUDENT" ? "You" : "Them"}:</strong> ${t.text}${t.speaker ===
      "PERSONA" && t.mood_after !== undefined
      ? html` <span class="hint">(${h.moodText(t.mood_after)})</span>`
      : ""}
  </li>`;

export async function roleplay(ctx) {
  const { api, company: c, me, params } = ctx;
  const s = await api.get(`/persona-sessions/${enc(params.sid)}`);
  const canReadAll = can(me, "assessment.read_all"),
    canDecide = can(me, "assessment.decide");
  const finished = !h.SESSION_OPEN(s);
  const endorsement =
    finished && s.assessed
      ? await api.get(`/persona-sessions/${enc(s.id)}/endorsement`).catch(() => null)
      : null;
  const moves = h.roleplayMoves(s, endorsement, { role: me.role, canDecide, canReadAll });
  const sheet = moves.includes("observation")
    ? await api.get(`/persona-sessions/${enc(s.id)}/observation`).catch(() => null)
    : null;
  const comps = moves.includes("endorse")
    ? asItems(await api.get("/competencies", { limit: 200 }).catch(() => []))
    : [];
  const transcript = s.transcript || [];
  return {
    title: `${s.title}`,
    company: c,
    tab: "roleplay",
    body: html`${pageHeader(s.title, {
        sub: `${s.situation}`,
        actions: html`<a class="btn btn-quiet" href="${PERSONA_PAGE(c)}">All conversations</a>`,
      })}
      <dl class="stats">
        ${stat("State", badge(s.status, h.sessionTone(s.status)))}${stat(
          "Turns left",
          s.turns_left,
        )}${stat("Their mood", h.moodText(s.mood), "From upset to pleased")}${stat(
          "Practice score",
          s.score ?? "Not scored yet",
        )}
      </dl>
      <section class="panel" aria-labelledby="h-talk">
        <h2 id="h-talk">The conversation</h2>
        <ol class="plain transcript" aria-live="polite">
          ${transcript.map(turnLine)}
        </ol>
        ${moves.includes("say")
          ? html`<form id="f-say" class="stack" novalidate>
              ${field({
                id: "say-text",
                name: "text",
                label: "What do you say?",
                type: "textarea",
                required: true,
                hint: "An apology, a remedy, a date or a question all count. Vague answers and excuses irritate them.",
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Say it</button> ${btn(
                  "End the conversation",
                  "rp-close",
                  {},
                  "btn btn-quiet",
                )}
              </div>
            </form>`
          : notice(
              "info",
              `This conversation is finished (${label(s.status)}).${s.wanted ? ` They wanted: ${s.wanted.join(", ")}.` : ""}`,
            )}
      </section>
      ${sheet
        ? html`<section class="panel" aria-labelledby="h-obs">
            <h2 id="h-obs">Observation sheet</h2>
            <p class="hint">For the assessor. It decides nothing.</p>
            ${renderData(sheet.dimensions)}${table({
              caption: "Checks",
              rows: sheet.checks || [],
              columns: [
                { label: "Check", rowHeader: true, key: "check" },
                {
                  label: "Seen",
                  render: (k) => (k.seen ? badge("seen", "good") : badge("not seen", "muted")),
                },
              ],
            })}
          </section>`
        : ""}
      ${s.assessed && finished && endorsement
        ? html`<section class="panel" aria-labelledby="h-end">
            <h2 id="h-end">As evidence</h2>
            <p>
              ${badge(
                endorsement.status.replace("_", " "),
                h.requestTone(endorsement.status === "NOT_ENDORSED" ? "REQUESTED" : "APPROVED"),
              )}${endorsement.assessor_note
                ? html` <span>Assessor's note: ${endorsement.assessor_note}</span>`
                : ""}
            </p>
            ${moves.includes("endorse")
              ? html`<form id="f-end" class="stack" novalidate>
                  <div class="field">
                    <label for="e-comp">Competency<span class="req"> (required)</span></label
                    ><select id="e-comp" name="competency_id" required>
                      <option value="">Choose</option>
                      ${comps.map(
                        (k) =>
                          html`<option value="${k.id}">
                            ${k.code ? k.code + " " : ""}${k.title || k.name}
                          </option>`,
                      )}
                    </select>
                  </div>
                  ${field({
                    id: "e-note",
                    name: "note",
                    label: "Your note",
                    type: "textarea",
                    required: true,
                    hint: "Why this conversation shows the competency. The student sees it.",
                  })}
                  <div class="actions">
                    <button class="btn btn-primary" type="submit">
                      Endorse as possible evidence
                    </button>
                  </div>
                </form>`
              : ""}
            ${moves.includes("promote")
              ? html`<p>
                    An assessor has endorsed this conversation. You can submit it as your own
                    evidence.
                  </p>
                  ${btn("Submit as my evidence", "rp-promote", {}, "btn btn-primary")}`
              : ""}
            ${endorsement.status === "PROMOTED"
              ? html`<p>This conversation has been submitted as evidence.</p>`
              : ""}
          </section>`
        : ""}`,
    mount(root) {
      onSubmit(root, "#f-say", async (d) => {
        const p = h.sayProblem(d.text);
        if (p) throw new Error(p);
        await api.post(`/persona-sessions/${enc(s.id)}/say`, { text: d.text.trim() });
        ctx.refresh();
      });
      onSubmit(root, "#f-end", async (d) => {
        if (!d.competency_id) throw new Error("Choose a competency.");
        const p = h.reasonProblem(d.note, { what: "a note", max: 1000 });
        if (p) throw new Error(p);
        await api.post(`/persona-sessions/${enc(s.id)}/endorse`, {
          competency_id: d.competency_id,
          note: d.note.trim(),
        });
        toast("Endorsed.");
        ctx.refresh();
      });
      wireActions(
        root,
        {
          "rp-close": async () => {
            if (
              !(await confirmAction(
                "End the conversation now? You are scored on what you have done so far.",
                { confirmText: "End it", danger: false },
              ))
            )
              return false;
            await api.post(`/persona-sessions/${enc(s.id)}/close`, {});
            return "Conversation ended.";
          },
          "rp-promote": async () => {
            await api.post(`/persona-sessions/${enc(s.id)}/promote`, {});
            return "Submitted as evidence for assessment.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ scenario director
export async function director(ctx) {
  const { api, me, query } = ctx;
  guard(me, "company.manage");
  const companies = asItems(await api.get("/companies", { limit: 200 }).catch(() => []));
  return {
    title: "Scenario director",
    nav: "scenarios",
    body: html`${pageHeader("Scenario director", {
        sub: "A seeded list of events a trainer might put in front of a class: a complaint, a regulator's request, a price rise. The plan is a suggestion; nothing is created until you apply it.",
        actions: html`<a class="btn btn-quiet" href="#/scenarios">Scenarios</a>`,
      })}
      <section class="panel" aria-labelledby="h-plan">
        <h2 id="h-plan">Make a plan</h2>
        <form id="f-plan" class="inline-form" novalidate>
          ${field({
            id: "d-seed",
            name: "seed",
            label: "Seed",
            type: "number",
            value: query.seed || "",
            attrs: ' inputmode="numeric" min="0"',
            hint: "The same seed gives the same plan.",
          })}
          ${field({
            id: "d-events",
            name: "events",
            label: "Events",
            type: "number",
            value: "4",
            attrs: ' inputmode="numeric" min="1" max="20"',
          })}${field({
            id: "d-days",
            name: "days",
            label: "Over how many days",
            type: "number",
            value: "30",
            attrs: ' inputmode="numeric" min="1" max="365"',
          })} <button class="btn btn-primary" type="submit">Make the plan</button>
        </form>
        ${result("plan-out")}
      </section>
      <section class="panel" aria-labelledby="h-apply">
        <h2 id="h-apply">Put the plan on a company's calendar</h2>
        <p class="hint">
          Uses the same seed, events and days as the plan above. Applying the same plan twice adds
          nothing the second time.
        </p>
        <form id="f-apply" class="inline-form" novalidate>
          <div class="field">
            <label for="a-co">Company<span class="req"> (required)</span></label
            ><select id="a-co" name="company_id" required>
              <option value="">Choose a company</option>
              ${companies.map((k) => html`<option value="${k.id}">${k.name}</option>`)}
            </select>
          </div>
          ${field({
            id: "a-start",
            name: "start_date",
            label: "Day 1 is",
            type: "date",
            value: today(),
            required: true,
          })}
          <button class="btn btn-primary" type="submit">Apply to the calendar</button>
        </form>
        ${result("apply-out")}
      </section>`,
    mount(root) {
      const planBody = () =>
        h.directorBody({
          seed: root.querySelector("#d-seed").value,
          events: root.querySelector("#d-events").value,
          days: root.querySelector("#d-days").value,
        });
      onSubmit(root, "#f-plan", async () => {
        const plan = await api.post("/scenario-director/plan", planBody());
        show(
          root,
          "plan-out",
          html`<p class="hint">Seed ${plan.seed}. ${plan.note || ""}</p>
            ${table({
              caption: "Suggested events",
              rows: plan.events || [],
              columns: [
                { label: "Day", num: true, rowHeader: true, key: "day" },
                { label: "Event", key: "event" },
                { label: "Who raises it", render: (e) => label(e.persona) },
                { label: "Area", render: (e) => label(e.area) },
                {
                  label: "Difficulty",
                  render: (e) =>
                    badge(
                      e.difficulty,
                      e.difficulty === "HARD" ? "bad" : e.difficulty === "MEDIUM" ? "warn" : "good",
                    ),
                },
              ],
            })}`,
        );
      });
      onSubmit(root, "#f-apply", async (d) => {
        if (!d.company_id) throw new Error("Choose a company.");
        if (!isIsoDate(d.start_date)) throw new Error("Choose a real start date.");
        const r = await api.post("/scenario-director/apply", {
          company_id: d.company_id,
          start_date: d.start_date,
          ...planBody(),
        });
        show(
          root,
          "apply-out",
          html`${notice(
            "success",
            `${(r.created || []).length || r.created || 0} event(s) added to the calendar. ${(r.skipped || []).length || r.skipped || 0} were already there.`,
          )}${renderData(r)}`,
        );
      });
    },
  };
}
