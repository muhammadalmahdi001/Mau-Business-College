import { html, raw } from "./html.js";
import { loadNotes, notesPanel, mountNotes } from "./view-batch51c.js";
import { pageHeader, table, notice, empty, statusBadge, badge, field, can } from "./components.js";
import { date, dateTime, label } from "./format.js";
import { onSubmit } from "./dom.js";
import { portfolioActions, mountPortfolioActions } from "./view-learn.js";

const enc = encodeURIComponent;

export async function portfolio(ctx) {
  const { api, me } = ctx;
  if (me.role !== "student") {
    // staff have no portfolio of their own: send them to the people whose portfolios they can open
    return {
      title: "My portfolio",
      nav: "portfolio",
      body: html`${pageHeader("My portfolio", { sub: "Portfolios belong to students." })}${notice(
          "info",
          "Only students keep a portfolio. Open a person from the Users list to see their work.",
        )}
        <p><a class="btn btn-primary" href="#/admin/users">Users</a></p>`,
    };
  }
  const page = await api.get(`/students/${enc(me.user_id)}/portfolio`);
  const items = page.items || [];
  return {
    title: "My portfolio",
    nav: "portfolio",
    body: html`${pageHeader("My portfolio", {
      sub: "Evidence you have captured, grouped by competency",
      actions: html`<a class="btn btn-primary" href="#/evidence/new">Capture evidence</a
        >${portfolioActions()}`,
    })}
    ${items.length
      ? items.map(
          (it) =>
            html`<section class="panel" aria-labelledby="c-${it.competency.id.slice(0, 8)}">
              <h2 id="c-${it.competency.id.slice(0, 8)}">
                ${it.competency.code} ${it.competency.title} ${statusBadge(it.status)}
              </h2>
              ${table({
                caption: `Evidence for ${it.competency.title}`,
                rows: it.evidence,
                columns: [
                  {
                    label: "Evidence",
                    rowHeader: true,
                    render: (e) => html`<a href="#/evidence/${enc(e.id)}">${e.title}</a>`,
                  },
                  { label: "Source", render: (e) => label(e.source_type) },
                  { label: "Version", num: true, key: "current_version" },
                  { label: "Captured", render: (e) => date(e.created_at) },
                  {
                    label: "Latest decision",
                    render: (e) => {
                      const d = e.decisions?.[e.decisions.length - 1];
                      return d ? statusBadge(d.outcome) : "Not assessed";
                    },
                  },
                ],
              })}
            </section>`,
        )
      : empty(
          "No evidence yet",
          "When you finish a scenario or activity, the evidence you capture appears here, ready to submit to an assessor.",
        )}`,
    mount(root) {
      mountPortfolioActions(root, api, me);
    },
  };
}

export async function evidence(ctx) {
  const { api, me, params } = ctx;
  const e = await api.get(`/evidence/${enc(params.id)}`);
  const mine = e.student_id === me.user_id;
  const v = await api.get(`/evidence/${enc(params.id)}/verify`).catch(() => null);
  const versions = [...(e.versions || [])].reverse();
  return {
    title: e.title,
    nav: mine ? "portfolio" : "assessments",
    body: html`${pageHeader(e.title, {
        sub: `${label(e.source_type)} · captured ${dateTime(e.created_at)}`,
        actions: mine
          ? html`<button class="btn btn-primary" type="button" id="submit-ev">
              Submit for assessment
            </button>`
          : "",
      })}
      <div id="ev-msg" aria-live="polite"></div>
      ${v
        ? v.verified
          ? notice("success", "Integrity check passed: the stored content matches its fingerprint.")
          : notice("error", `Integrity check failed: ${v.detail}`)
        : ""}
      ${versions.map(
        (ver) =>
          html`<section class="panel" aria-label="Version ${ver.version}">
            <h2>Version ${ver.version}</h2>
            <p class="hint">
              ${ver.reason} · ${dateTime(ver.created_at)} · fingerprint
              ${String(ver.hash || "").slice(0, 12)}
            </p>
            <div class="evidence-text">${ver.content}</div>
          </section>`,
      )}
      ${mine
        ? html`<section class="panel" aria-labelledby="h-nv">
            <h2 id="h-nv">Add a new version</h2>
            <p class="hint">
              Use this after feedback. Earlier versions are never changed; the assessor sees the
              newest one when you submit again.
            </p>
            <form id="ver-form" class="stack" novalidate>
              ${field({
                id: "ver-content",
                name: "content",
                label: "Corrected evidence",
                type: "textarea",
                required: true,
                value: versions[0]?.content || "",
              })}${field({
                id: "ver-reason",
                name: "reason",
                label: "What did you change, and why?",
                required: true,
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">Save as a new version</button>
              </div>
            </form>
          </section>`
        : ""}`,
    mount(root) {
      onSubmit(root, "#ver-form", async (d) => {
        if (!(d.content || "").trim() || !(d.reason || "").trim())
          throw new Error("Enter the corrected evidence and the reason for the change.");
        await api.post(`/evidence/${enc(params.id)}/versions`, {
          content: d.content,
          reason: d.reason,
        });
        ctx.refresh();
      });
      const btn = root.querySelector("#submit-ev");
      if (!btn) return;
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          const r = await api.post(`/assessments/submit/${enc(params.id)}`);
          root.querySelector("#ev-msg").innerHTML = notice(
            "success",
            "Submitted. An assessor will review this version.",
          ).toString();
          btn.hidden = true;
          return r;
        } catch (err) {
          btn.disabled = false;
          root.querySelector("#ev-msg").innerHTML = notice(
            "error",
            err.detail || "Could not submit.",
          ).toString();
        }
      });
    },
  };
}

export async function queue(ctx) {
  const { api, me } = ctx;
  if (!can(me, "assessment.decide"))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Only assessors can decide on submissions.",
    });
  const rows = await api.get("/assessments/pending");
  return {
    title: "Assessment queue",
    nav: "assessments",
    body: html`${pageHeader("Assessment queue", {
      sub: "Submissions waiting for a human decision. You cannot assess your own work.",
    })}
    ${table({
      caption: "Pending assessments",
      rows,
      emptyText: "Nothing is waiting. New submissions appear here.",
      columns: [
        {
          label: "Submitted",
          rowHeader: true,
          render: (a) => html`<a href="#/assessments/${enc(a.id)}">${dateTime(a.submitted_at)}</a>`,
        },
        { label: "Attempt", num: true, key: "attempt_no" },
        { label: "Evidence version", num: true, key: "evidence_version" },
        { label: "Status", render: (a) => statusBadge(a.status) },
      ],
    })}`,
  };
}

export async function decide(ctx) {
  const { api, me, params } = ctx;
  if (!can(me, "assessment.decide"))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Only assessors can decide on submissions.",
    });
  const pending = await api.get("/assessments/pending");
  const a = pending.find((p) => p.id === params.id);
  if (!a) throw Object.assign(new Error("gone"), { status: 404 });
  const [ev, rubric, ver] = await Promise.all([
    api.get(`/evidence/${enc(a.evidence_id)}`),
    api.get(`/competencies/${enc(a.competency_id)}/rubric`),
    api.get(`/evidence/${enc(a.evidence_id)}/verify`).catch(() => null),
  ]);
  const version =
    (ev.versions || []).find((x) => x.version === a.evidence_version) ||
    ev.versions?.[ev.versions.length - 1];
  const crit = rubric.criteria || [];
  const notes = await loadNotes(api, a.id);
  return {
    title: "Decide on submission",
    nav: "assessments",
    body: html`${pageHeader(ev.title, {
        sub: `Attempt ${a.attempt_no} · evidence version ${a.evidence_version}`,
        actions: html`<a class="btn btn-quiet" href="#/assessments">Back to queue</a>`,
      })}
      ${ver && !ver.verified
        ? notice(
            "error",
            `Integrity check failed (${ver.detail}). Do not assess this evidence; tell your administrator.`,
          )
        : notice("success", "Integrity check passed.")}
      <section class="panel" aria-labelledby="h-ev">
        <h2 id="h-ev">Evidence</h2>
        <div class="evidence-text">${version?.content}</div>
      </section>
      ${notesPanel(notes, crit, a.status)}
      <form id="decide" class="stack" novalidate>
        <fieldset>
          <legend>${rubric.title}: is each criterion met?</legend>
          ${crit.map(
            (c, i) =>
              html`<div class="criterion" role="group" aria-labelledby="crit-${i}">
                <p id="crit-${i}">${c.description}</p>
                <span class="choice"
                  ><input
                    type="radio"
                    id="crit-${i}-yes"
                    name="crit:${c.id}"
                    value="yes"
                    required
                  /><label for="crit-${i}-yes">Met</label></span
                >
                <span class="choice"
                  ><input type="radio" id="crit-${i}-no" name="crit:${c.id}" value="no" /><label
                    for="crit-${i}-no"
                    >Not yet met</label
                  ></span
                >
              </div>`,
          )}
        </fieldset>
        ${field({
          id: "feedback",
          label: "Feedback to the student",
          type: "textarea",
          hint: "Required when any criterion is not yet met. Say what to fix, not only what is wrong.",
        })}
        <p class="hint">
          The outcome is worked out from your answers: Competent only when every criterion is met.
          The decision is final and recorded with your name.
        </p>
        <div class="actions">
          <button class="btn btn-primary" type="submit">Record decision</button>
        </div>
      </form>
      <div id="result" aria-live="polite"></div>`,
    mount(root) {
      mountNotes(root, api, a.id, () => ctx.refresh());
      onSubmit(root, "#decide", async (d, form) => {
        const results = {};
        for (const c of crit) {
          const v = d[`crit:${c.id}`];
          if (!v) throw new Error(`Choose Met or Not yet met for: ${c.description}`);
          results[c.id] = v === "yes";
        }
        if (!Object.values(results).every(Boolean) && !(d.feedback || "").trim())
          throw new Error("Feedback is required when a criterion is not yet met.");
        const out = await api.post(`/assessments/${enc(a.id)}/decision`, {
          criteria_results: results,
          feedback: d.feedback || "",
        });
        form.hidden = true;
        root.querySelector("#result").innerHTML = html`${notice(
            "success",
            `Decision recorded: ${label(out?.outcome || "saved")}.`,
          )}
          <p><a class="btn" href="#/assessments">Back to the queue</a></p>`.toString();
      });
    },
  };
}
