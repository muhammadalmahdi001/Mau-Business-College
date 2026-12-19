// Batch 33: competencies, evidence capture, my files, results and decision history, portfolio export.
import { rubricSpec, rubricPanel, wireRubric } from "./view-more.js";
import { html } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  empty,
  statusBadge,
  badge,
  field,
  can,
  pager,
} from "./components.js";
import { date, dateTime, label, today } from "./format.js";
import { onSubmit, saveBlob, toast, confirmAction } from "./dom.js";
import { companyHref } from "./layout.js";

const enc = encodeURIComponent;
export const SOURCE_TYPES = [
  ["SCENARIO_ACTIVITY", "Scenario or simulation activity"],
  ["TRANSACTION", "Transactions I posted"],
  ["DOCUMENT", "A document I prepared"],
  ["SUBMISSION", "A written submission"],
  ["WORKPLACE", "Workplace or attachment evidence"],
];
const forbidden = (detail) => Object.assign(new Error("forbidden"), { status: 403, detail });

// How the server derives a competency's status (competency service `_status`): the page explains it in words, from the same facts.
export function derivation(status, evidence) {
  const decisions = (evidence || []).flatMap((e) =>
    (e.decisions || []).map((d) => ({ ...d, title: e.title })),
  );
  const reason =
    {
      NOT_STARTED: "No evidence has been captured for this competency yet.",
      IN_PROGRESS: "Evidence exists but none has been submitted to an assessor.",
      PENDING_ASSESSMENT: "The latest submission is waiting for an assessor's decision.",
      NOT_YET_COMPETENT:
        "No decision so far has been Competent, and the latest attempt was Not yet competent. Read the feedback, improve the evidence and submit again.",
      COMPETENT: "At least one attempt was judged Competent by a human assessor.",
    }[status] || "The status is worked out from decisions; it is never typed in.";
  return { reason, decisions };
}

// FE-DASH-03: per unit, how many competencies sit in each status. `statuses` maps competency id -> status; a missing one counts as not started.
export function progressByUnit(units, comps, statuses) {
  return (units || [])
    .map((u) => {
      const inUnit = (comps || []).filter((c) => c.unit_id === u.id);
      const n = (s) =>
        inUnit.filter((c) => (statuses.get ? statuses.get(c.id) : statuses[c.id]) === s).length;
      const competent = n("COMPETENT"),
        pending = n("PENDING_ASSESSMENT"),
        notYet = n("NOT_YET_COMPETENT"),
        inProgress = n("IN_PROGRESS");
      return {
        unit: u,
        total: inUnit.length,
        competent,
        pending,
        notYet,
        inProgress,
        notStarted: inUnit.length - competent - pending - notYet - inProgress,
        share: inUnit.length ? Math.round((competent / inUnit.length) * 100) : 0,
      };
    })
    .filter((r) => r.total > 0);
}

export async function competencies(ctx) {
  const { api, me } = ctx;
  const [progs, comps] = await Promise.all([
    api.listAll("/programmes"),
    api.listAll("/competencies", {}, 500),
  ]);
  const unitsBy = new Map();
  await Promise.all(
    progs.map(async (p) =>
      unitsBy.set(p.id, await api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    ),
  );
  const status = new Map();
  if (me.role === "student") {
    await Promise.all(
      comps.slice(0, 60).map(async (c) => {
        try {
          status.set(
            c.id,
            await api.get(`/students/${enc(me.user_id)}/competencies/${enc(c.id)}/status`),
          );
        } catch {
          /* not allowed or gone */
        }
      }),
    );
  }
  const byUnit = (u) => comps.filter((c) => c.unit_id === u.id);
  return {
    title: "Competencies",
    nav: "competencies",
    body: html`${pageHeader("Competencies", {
      sub: "Programmes, units and the competencies you are assessed on",
      actions: can(me, "evidence.create")
        ? html`<a class="btn btn-primary" href="#/evidence/new">Capture evidence</a>`
        : "",
    })}
    ${progs.length
      ? progs.map(
          (p) =>
            html`<section class="panel" aria-labelledby="p-${p.id.slice(0, 8)}">
              <h2 id="p-${p.id.slice(0, 8)}">${p.code} ${p.name}</h2>
              ${(unitsBy.get(p.id) || []).length
                ? (unitsBy.get(p.id) || []).map(
                    (u) =>
                      html`<h3>${u.code} ${u.name}</h3>
                        ${table({
                          caption: `Competencies in ${u.name}`,
                          rows: byUnit(u),
                          emptyText: "No competencies in this unit yet.",
                          columns: [
                            {
                              label: "Competency",
                              rowHeader: true,
                              render: (c) =>
                                html`<a href="#/competencies/${enc(c.id)}"
                                  >${c.code} ${c.title}</a
                                >`,
                            },
                            ...(me.role === "student"
                              ? [
                                  {
                                    label: "My status",
                                    render: (c) =>
                                      status.has(c.id) ? statusBadge(status.get(c.id)) : "",
                                  },
                                ]
                              : []),
                            { label: "Version", num: true, key: "current_version" },
                          ],
                        })}`,
                  )
                : html`<p class="table-empty">No units yet.</p>`}
            </section>`,
        )
      : empty(
          "No programmes yet",
          "Programmes appear here once your institution has set them up.",
        )}`,
  };
}

export async function competency(ctx) {
  const { api, me, params } = ctx;
  const id = params.id;
  const [all, rubric, maps] = await Promise.all([
    api.listAll("/competencies", {}, 500),
    api.get(`/competencies/${enc(id)}/rubric`).catch(() => null),
    api.get(`/competencies/${enc(id)}/mappings`).catch(() => ({ items: [] })),
  ]);
  const c = all.find((x) => x.id === id);
  if (!c) throw Object.assign(new Error("gone"), { status: 404 });
  let status = null,
    evidence = [];
  if (me.role === "student") {
    status = await api
      .get(`/students/${enc(me.user_id)}/competencies/${enc(id)}/status`)
      .catch(() => null);
    const pf = await api.get(`/students/${enc(me.user_id)}/portfolio`).catch(() => ({ items: [] }));
    evidence = (pf.items || []).find((i) => i.competency.id === id)?.evidence || [];
  }
  const d = status ? derivation(status, evidence) : null;
  const crit = rubric?.criteria || [];
  const canRubric = can(me, "rubric.manage");
  const versions = canRubric
    ? (await api.get(`/competencies/${enc(id)}/rubric/versions`).catch(() => ({ items: [] })))
        .items || []
    : [];
  const rspec = canRubric ? rubricSpec(id, rubric?.criteria ? rubric : null) : null;
  return {
    title: c.title,
    nav: "competencies",
    mount: rspec ? (root) => wireRubric(root, rspec, ctx) : undefined,
    body: html`${pageHeader(`${c.code} ${c.title}`, {
        sub: c.learning_outcome || c.description || "Competency",
        actions: html`<a class="btn btn-quiet" href="#/competencies">All competencies</a>${can(
            me,
            "evidence.create",
          )
            ? html`<a class="btn btn-primary" href="#/evidence/new?competency=${enc(id)}"
                >Capture evidence</a
              >`
            : ""}`,
      })}
      ${d
        ? html`<section class="panel" aria-labelledby="h-st">
            <h2 id="h-st">My status ${statusBadge(status)}</h2>
            <p>${d.reason}</p>
            <p class="hint">Status is worked out from assessor decisions. Nobody can type it in.</p>
            ${table({
              caption: "Decisions on my evidence",
              rows: d.decisions,
              emptyText: "No decisions yet.",
              columns: [
                { label: "Evidence", rowHeader: true, key: "title" },
                { label: "Attempt", num: true, key: "attempt_no" },
                { label: "Outcome", render: (x) => statusBadge(x.outcome) },
                { label: "Feedback", key: "feedback" },
                { label: "Decided", render: (x) => date(x.decided_at) },
              ],
            })}
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-rb">
        <h2 id="h-rb">Rubric</h2>
        ${crit.length
          ? html`<p>
                ${rubric.title}. Every criterion must be met to be judged Competent. Up to
                ${rubric.max_attempts} attempts.
              </p>
              <ol>
                ${crit.map((x) => html`<li>${x.description}</li>`)}
              </ol>`
          : html`<p>No rubric has been set for this competency yet.</p>`}
      </section>
      ${rspec ? rubricPanel(rspec, versions) : ""}
      <section class="panel" aria-labelledby="h-mp">
        <h2 id="h-mp">Mapped standards</h2>
        ${table({
          caption: "Standards this competency maps to",
          rows: maps.items || [],
          emptyText: "No mappings recorded.",
          columns: [
            {
              label: "Standard",
              rowHeader: true,
              render: (m) => m.standard || m.framework || m.code || "",
            },
            { label: "Reference", render: (m) => m.reference || m.clause || m.external_ref || "" },
          ],
        })}
      </section>`,
  };
}

export async function newEvidence(ctx) {
  const { api, me, query } = ctx;
  if (!can(me, "evidence.create")) throw forbidden("Only students can capture evidence.");
  const [comps, companies] = await Promise.all([
    api.listAll("/competencies", {}, 500),
    api
      .get("/companies", { limit: 100 })
      .then((p) => p.items)
      .catch(() => []),
  ]);
  return {
    title: "Capture evidence",
    nav: "competencies",
    body: html`${pageHeader("Capture evidence", {
      sub: "Write up what you did so an assessor can judge it. You submit it for assessment afterwards.",
    })}
    ${comps.length
      ? html`<form id="new-ev" class="stack" novalidate>
          ${field({
            id: "competency_id",
            label: "Competency",
            required: true,
            value: query.competency || "",
            options: [
              { value: "", label: "Choose a competency" },
              ...comps.map((c) => ({ value: c.id, label: `${c.code} ${c.title}` })),
            ],
          })}
          ${field({
            id: "title",
            label: "Title",
            required: true,
            hint: "For example: Bank reconciliation, April.",
          })}
          ${field({
            id: "source_type",
            label: "Kind of evidence",
            required: true,
            options: SOURCE_TYPES.map(([value, l]) => ({ value, label: l })),
          })}
          ${field({
            id: "source_ref",
            label: "Where it came from",
            required: true,
            value: `activity:${today()}`,
            hint: "A short reference such as a scenario name or document number.",
          })}
          ${companies.length
            ? field({
                id: "company_id",
                label: "Company it relates to",
                options: [
                  { value: "", label: "None" },
                  ...companies.map((c) => ({ value: c.id, label: c.name })),
                ],
              })
            : ""}
          ${field({
            id: "content",
            label: "What you did and what you found",
            type: "textarea",
            required: true,
            hint: "Be specific: figures, dates, decisions and why you made them.",
          })}
          <div class="field">
            <label for="attach">Attach a file (optional)</label
            ><input id="attach" name="attach" type="file" />
            <p class="hint">
              Stored in the Lab. Its name and fingerprint are added to the evidence text.
            </p>
          </div>
          <div class="actions">
            <button class="btn btn-primary" type="submit">Save evidence</button
            ><a class="btn btn-quiet" href="#/portfolio">Cancel</a>
          </div>
        </form>`
      : empty(
          "No competencies to capture evidence against",
          "Ask your trainer to set up the programme.",
        )}`,
    mount(root) {
      onSubmit(root, "#new-ev", async (d, form) => {
        for (const k of ["competency_id", "title", "content", "source_ref"])
          if (!(d[k] || "").trim()) throw new Error("Fill in every required field.");
        const body = {
          competency_id: d.competency_id,
          title: d.title.trim(),
          content: d.content.trim(),
          source_type: d.source_type,
          source_ref: d.source_ref.trim(),
        };
        if (d.company_id) body.company_id = d.company_id;
        const f = form.querySelector("#attach")?.files?.[0];
        if (f) {
          const up = await uploadFile(api, f, d.company_id);
          body.content += `\n\nAttached file: ${up.name || f.name} (id ${up.id}, fingerprint ${String(up.sha256 || up.checksum || "").slice(0, 16)})`;
        }
        const res = await api.post("/evidence", body);
        toast("Evidence saved.");
        ctx.nav(`#/evidence/${enc(res?.id || res?.evidence_id)}`);
      });
    },
  };
}

// Uploads go as base64 JSON (the API's limit is VBL_MAX_BODY, 1 MB by default), so large files are refused here with a clear message.
export async function uploadFile(api, file, company_id) {
  if (file.size > 700 * 1024)
    throw new Error("That file is too large. The Lab accepts files up to about 700 KB.");
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000)
    bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return api.post("/storage/files", {
    name: file.name,
    data_base64: btoa(bin),
    ...(company_id ? { company_id } : {}),
  });
}

export async function files(ctx) {
  const { api } = ctx;
  const page = await api.get("/storage/files", { limit: 100 });
  const rows = page.items || [];
  return {
    title: "My files",
    nav: "files",
    body: html`${pageHeader("My files", {
        sub: `${page.total} file${page.total === 1 ? "" : "s"}`,
      })}
      <form id="upload" class="inline-form">
        <div class="field">
          <label for="f-file">Upload a file</label
          ><input id="f-file" name="file" type="file" required />
        </div>
        <button class="btn btn-primary" type="submit">Upload</button>
      </form>
      ${table({
        caption: "Stored files",
        rows,
        emptyText: "No files yet.",
        columns: [
          { label: "Name", rowHeader: true, key: "name" },
          { label: "Size (bytes)", num: true, render: (f) => f.size ?? f.size_bytes ?? "" },
          { label: "Uploaded", render: (f) => dateTime(f.created_at) },
          {
            label: "Actions",
            render: (f) =>
              html`<button
                  class="btn btn-quiet"
                  type="button"
                  data-dl="${f.id}"
                  data-name="${f.name}"
                >
                  Download</button
                ><button class="btn btn-quiet" type="button" data-rm="${f.id}">Delete</button>`,
          },
        ],
      })}`,
    mount(root) {
      onSubmit(root, "#upload", async (d, form) => {
        const f = form.querySelector("#f-file").files[0];
        if (!f) throw new Error("Choose a file first.");
        await uploadFile(api, f);
        toast("File uploaded.");
        ctx.refresh();
      });
      root.addEventListener("click", async (ev) => {
        const dl = ev.target.closest("[data-dl]"),
          rm = ev.target.closest("[data-rm]");
        try {
          if (dl)
            saveBlob(
              await api.blob(`/storage/files/${enc(dl.dataset.dl)}/content`),
              dl.dataset.name || "file",
            );
          if (
            rm &&
            (await confirmAction("Delete this file? This cannot be undone.", {
              confirmText: "Delete file",
            }))
          ) {
            await api.del(`/storage/files/${enc(rm.dataset.rm)}`);
            toast("File deleted.");
            ctx.refresh();
          }
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

export async function results(ctx) {
  const { api, me, query } = ctx;
  if (me.role === "student") {
    const pf = await api.get(`/students/${enc(me.user_id)}/portfolio`);
    const rows = (pf.items || [])
      .flatMap((i) =>
        i.evidence.flatMap((e) =>
          (e.decisions || []).map((d) => ({ ...d, competency: i.competency, evidence: e })),
        ),
      )
      .sort((a, b) => String(b.decided_at).localeCompare(String(a.decided_at)));
    return {
      title: "My results",
      nav: "results",
      body: html`${pageHeader("My results", {
        sub: "Every assessor decision on your evidence, with the feedback",
      })}
      ${table({
        caption: "My assessment results",
        rows,
        emptyText: "No decisions yet. Submit evidence from your portfolio to be assessed.",
        columns: [
          {
            label: "Evidence",
            rowHeader: true,
            render: (r) => html`<a href="#/evidence/${enc(r.evidence.id)}">${r.evidence.title}</a>`,
          },
          { label: "Competency", render: (r) => `${r.competency.code}` },
          { label: "Attempt", num: true, key: "attempt_no" },
          { label: "Outcome", render: (r) => statusBadge(r.outcome) },
          { label: "Feedback", render: (r) => r.feedback || "" },
          { label: "Decided", render: (r) => date(r.decided_at) },
        ],
      })}
      ${rows.some((r) => r.outcome === "NOT_YET_COMPETENT")
        ? notice(
            "info",
            "Not yet competent is not a fail. Use the feedback, improve the evidence and submit it again.",
          )
        : ""}`,
    };
  }
  if (!can(me, "assessment.decide", "evidence.read_all"))
    throw forbidden("Decision history is for assessors and trainers.");
  const offset = Math.max(0, parseInt(query.offset || "0", 10) || 0);
  const status = query.status || "";
  const [dec, att] = await Promise.all([
    api.get("/assessments/decisions", { limit: 25, offset }),
    api.get("/assessments/attempts", { limit: 25, status }),
  ]);
  return {
    title: "Decision history",
    nav: "results",
    body: html`${pageHeader("Decision history", {
        sub: "Decided and open attempts in your institution",
      })}
      <section class="panel" aria-labelledby="h-dec">
        <h2 id="h-dec">Decisions</h2>
        ${table({
          caption: "Assessment decisions",
          rows: dec.items,
          emptyText: "No decisions yet.",
          columns: [
            { label: "Decided", rowHeader: true, render: (r) => dateTime(r.decided_at) },
            { label: "Attempt", num: true, key: "attempt_no" },
            { label: "Outcome", render: (r) => statusBadge(r.outcome) },
            { label: "Submitted", render: (r) => dateTime(r.submitted_at) },
          ],
        })}
        ${pager(dec, (o) => `#/results?offset=${o}`)}
      </section>
      <section class="panel" aria-labelledby="h-att">
        <h2 id="h-att">Attempts</h2>
        <form class="inline-form" data-nav="#/results" aria-label="Filter attempts">
          ${field({
            id: "f-status",
            name: "status",
            label: "Status",
            value: status,
            options: [
              { value: "", label: "All" },
              { value: "SUBMITTED", label: "Submitted" },
              { value: "DECIDED", label: "Decided" },
            ],
          })}<button class="btn" type="submit">Show</button>
        </form>
        ${table({
          caption: "Assessment attempts",
          rows: att.items,
          emptyText: "No attempts.",
          columns: [
            { label: "Submitted", rowHeader: true, render: (r) => dateTime(r.submitted_at) },
            { label: "Attempt", num: true, key: "attempt_no" },
            { label: "Status", render: (r) => statusBadge(r.status) },
          ],
        })}
      </section>`,
  };
}

// FE-CMP-07: the portfolio as a JSON download (the schema the API publishes) and a print view (the browser's print dialog; print styles hide the chrome).
export function portfolioActions() {
  return html`<button class="btn btn-quiet" type="button" id="pf-json">Download (JSON)</button
    ><button class="btn btn-quiet" type="button" id="pf-print">Print</button>`;
}
export function mountPortfolioActions(root, api, me) {
  root.querySelector("#pf-json")?.addEventListener("click", async () => {
    try {
      saveBlob(await api.blob(`/portfolio/${enc(me.user_id)}`), "portfolio.json");
    } catch (e) {
      toast(e.detail || e.message, "error");
    }
  });
  root.querySelector("#pf-print")?.addEventListener("click", () => window.print());
}

export { companyHref, badge, label };
