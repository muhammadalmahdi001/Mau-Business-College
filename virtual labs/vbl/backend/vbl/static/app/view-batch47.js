// Batch 47: screens for features whose backend already existed (frontend only, plus one read route for competency version history).
//   dashboard panels          FE-DASH-01  what to do next, and a competency heatmap (students)         insightPanels(), loadInsight()
//   /admin/curriculum/versions FE-ADM-03  every version of a competency, what changed, revise with a reason, rubric versions
//   /admin/curriculum/mappings FE-ADM-03  occupational-task mappings per competency, with the gaps shown
//   /c/:cid/crm               FE-SAL-08   hub: funnel, pipeline, targets, every CRM record kind, what needs attention
//   /c/:cid/work/:area        FE-ENT-03/04/05  generic hubs for project records, document records, workplace writing
//   /c/:cid/budgets/cash      FE-BUD-01   cash budget planner (opening position, planned movement, expected closing); cashBudgetPanel() for the detail page
//   /c/:cid/reports/builder   FE-ANL-04   point-and-click report builder (saved report + schedule)
// Every rule stays on the server. These screens ask, show the answer and show the refusal.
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
  amount,
} from "./components.js";
import { toast, askText, confirmAction, onSubmit } from "./dom.js";
import { label, date, dateTime, today, money, toMinor } from "./format.js";
import { mountForm, wireActions } from "./forms.js";
import { moneyField, wireMoney, moneyProblem } from "./inputs.js";
import { companyHref } from "./layout.js";
import { renderData } from "./view-batch41.js";
import { t } from "./i18n.js";
import * as h from "./helpers47.js";

const enc = encodeURIComponent;
const PC = (c) => `/companies/${enc(c.id)}`;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const T = (m) => t(m.key, m.vars); // a {key, vars} message from the helpers
const STAFF = ["institution_admin", "trainer", "assessor", "qa"];
const forbid = (detail) =>
  Object.assign(new Error("forbidden"), {
    status: 403,
    detail: detail || t("Your role cannot open this page."),
  });
const guardRole = (me, roles = STAFF) => {
  if (!roles.includes(me.role) && !can(me, "*")) throw forbid();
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

// ============================================================================================ FE-DASH-01: recommendations and heatmap
export async function loadInsight(api, me) {
  const [progs, comps, coach, companies] = await Promise.all([
    api.listAll("/programmes"),
    api.listAll("/competencies", {}, 500),
    api.get(`/coach/students/${enc(me.user_id)}/difficulty/recommendation`).catch(() => null),
    api.get("/companies", { limit: 1 }).catch(() => null),
  ]);
  const units = (
    await Promise.all(
      progs.map((p) => api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    )
  ).flat();
  const shown = comps.slice(0, 120),
    statuses = new Map();
  await Promise.all(
    shown.map(async (c) => {
      try {
        const v = await api.get(`/students/${enc(me.user_id)}/competencies/${enc(c.id)}/status`);
        statuses.set(c.id, typeof v === "string" ? v : v?.status);
      } catch {
        /* not allowed or gone */
      }
    }),
  );
  return {
    units,
    comps: shown,
    statuses,
    coach,
    companyCount: companies && typeof companies.total === "number" ? companies.total : null,
    cut: comps.length - shown.length,
  };
}

export function recommendationsPanel(recs) {
  return html`<section class="panel" aria-labelledby="h-recs">
    <h2 id="h-recs">${t("What to do next")}</h2>
    ${recs.length
      ? html`<ol class="recs">
            ${recs.map(
              (r) =>
                html`<li class="rec rec-${r.tone}">
                  <strong>${T(r.text)}</strong>
                  <p class="hint">${T(r.why)}</p>
                  <a class="btn btn-quiet" href="${r.href}">${T(r.cta)}${SR(T(r.text))}</a>
                </li>`,
            )}
          </ol>
          <p class="hint">
            ${t(
              "These come from fixed rules over your own results. They are suggestions, not decisions: your assessor decides when you are competent.",
            )}
          </p>`
      : html`<p>
          ${t("Nothing is waiting on you. Capture evidence from your work to keep moving.")}
        </p>`}
  </section>`;
}

export function heatmapPanel(model, { cut = 0 } = {}) {
  const tot = h.heatmapTotals(model);
  if (!model.length) return "";
  return html`<section class="panel wide" aria-labelledby="h-heat">
    <h2 id="h-heat">${t("Competency heatmap")}</h2>
    <p>
      ${t("{n} of {total} competencies are marked competent ({share}%).", {
        n: tot.COMPETENT,
        total: tot.total,
        share: tot.share,
      })}
    </p>
    <ul class="legend" aria-label="${t("Key")}">
      ${h.STATUS_ORDER.map((s) => {
        const i = h.statusInfo(s);
        return html`<li>
          <span class="heat-cell heat-${i.cls}"
            ><span aria-hidden="true">${i.mark}</span> ${t(i.text)}: ${tot[s]}</span
          >
        </li>`;
      })}
    </ul>
    ${table({
      caption: t("Competency heatmap by unit"),
      rows: model,
      columns: [
        {
          label: t("Unit"),
          rowHeader: true,
          render: (r) => `${r.unit.code} ${r.unit.name}`.trim(),
        },
        {
          label: t("Competencies"),
          render: (r) =>
            html`<ul class="heat-cells">
              ${r.cells.map(
                (c) =>
                  html`<li>
                    <a
                      class="heat-cell heat-${c.info.cls}"
                      href="#/competencies/${enc(c.id)}"
                      title="${c.title}: ${t(c.info.text)}"
                      ><span aria-hidden="true">${c.info.mark}</span> ${c.code}<span class="sr-only"
                        >: ${c.title}, ${t(c.info.text)}</span
                      ></a
                    >
                  </li>`,
              )}
            </ul>`,
        },
        { label: t("Done"), num: true, render: (r) => `${r.competent}/${r.total}` },
      ],
    })}
    ${cut > 0
      ? html`<p class="hint">
          ${t("Showing the first {n} competencies. Open Competencies for the rest.", { n: 120 })}
        </p>`
      : ""}
    <p><a href="#/competencies">${t("Open competencies")}</a></p>
  </section>`;
}

// Both panels for the dashboard, from one load.
export function insightPanels(insight) {
  if (!insight) return [];
  const model = h.heatmapModel(insight.units, insight.comps, insight.statuses);
  return [
    recommendationsPanel(h.recommendations(insight)),
    heatmapPanel(model, { cut: insight.cut }),
  ];
}

// ============================================================================================ FE-ADM-03: versions and mappings
const curriculumNav = (active) =>
  html`<nav class="subnav" aria-label="${t("Curriculum")}">
    <ul class="inline">
      ${[
        ["rename", "Rename programmes and units", "#/admin/curriculum"],
        ["versions", "Competency versions", "#/admin/curriculum/versions"],
        ["mappings", "Task mappings", "#/admin/curriculum/mappings"],
        ["structure", "Programmes and units", "#/admin/programmes"],
        ["references", "Verified references", "#/admin/curriculum/references"],
        ["rubricmap", "Portal rubric map", "#/admin/curriculum/rubric-map"],
      ].map(
        ([id, text, href]) =>
          html`<li>
            <a
              class="btn btn-quiet"
              href="${href}"
              ${id === active ? html` aria-current="page"` : ""}
              >${t(text)}</a
            >
          </li>`,
      )}
    </ul>
  </nav>`;

async function competencyContext(api, query) {
  const [comps, progs] = await Promise.all([
    api.listAll("/competencies", {}, 500),
    api.listAll("/programmes").catch(() => []),
  ]);
  const units = (
    await Promise.all(
      progs.map((p) => api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    )
  ).flat();
  const unitName = new Map(units.map((u) => [u.id, `${u.code} ${u.name}`.trim()]));
  const sel = comps.find((c) => c.id === query.competency) || null;
  return { comps, unitName, sel };
}
const picker = (action, comps, sel, unitName) =>
  html`<form class="inline-form" data-nav="${action}" aria-label="${t("Choose a competency")}">
    ${field({
      id: "cur-c",
      name: "competency",
      label: t("Competency"),
      options: [
        { value: "", label: t("(choose)") },
        ...comps.map((c) => ({
          value: c.id,
          label: `${c.code} ${c.title}${unitName.get(c.unit_id) ? ` (${unitName.get(c.unit_id)})` : ""}`,
        })),
      ],
      value: sel?.id || "",
    })}
    <button class="btn" type="submit">${t("Show")}</button>
  </form>`;

export async function competencyVersions(ctx) {
  const { api, me, query } = ctx;
  guardRole(me);
  const { comps, unitName, sel } = await competencyContext(api, query);
  let body;
  if (!sel) {
    body = html`<section class="panel" aria-labelledby="h-all">
      <h2 id="h-all">${t("All competencies")}</h2>
      ${table({
        caption: t("Competencies and their current version"),
        rows: comps,
        emptyText: t("No competencies yet."),
        columns: [
          {
            label: t("Competency"),
            rowHeader: true,
            render: (c) =>
              html`<a href="#/admin/curriculum/versions?competency=${enc(c.id)}"
                >${c.code} ${c.title}</a
              >`,
          },
          { label: t("Unit"), render: (c) => unitName.get(c.unit_id) || "" },
          { label: t("Version"), num: true, key: "current_version" },
          {
            label: t("History"),
            render: (c) =>
              c.current_version > 1 ? badge(t("Revised"), "warn") : badge(t("Original"), "muted"),
          },
        ],
      })}
    </section>`;
  } else {
    const [versions, rubrics, users] = await Promise.all([
      api.get(`/competencies/${enc(sel.id)}/versions`).then(asItems),
      api
        .get(`/competencies/${enc(sel.id)}/rubric/versions`)
        .then(asItems)
        .catch(() => []),
      can(me, "user.manage") ? api.listAll("/users", {}, 500).catch(() => []) : Promise.resolve([]),
    ]);
    const who = new Map(users.map((u) => [u.id, u.name || u.email]));
    const rows = h.versionRows(versions),
      canRevise = can(me, "competency.manage");
    const fieldName = (k) => t(h.VERSION_FIELDS.find(([x]) => x === k)?.[1] || label(k));
    body = html`<section class="panel" aria-labelledby="h-ver">
        <h2 id="h-ver">${sel.code} ${sel.title}</h2>
        <p class="hint">
          ${unitName.get(sel.unit_id) || ""} ${t("Current version")}: ${sel.current_version}.
          ${t("An edit never overwrites: each one adds a version with the reason for it.")}
        </p>
        ${table({
          caption: t("Versions of this competency"),
          rows,
          emptyText: t("No versions recorded."),
          columns: [
            {
              label: t("Version"),
              num: true,
              rowHeader: true,
              render: (v) =>
                html`${v.version}${v.version === sel.current_version
                  ? html` ${badge(t("current"), "good")}`
                  : ""}`,
            },
            {
              label: t("What changed"),
              render: (v) =>
                v.first
                  ? t("First version")
                  : v.changed.length
                    ? v.changed.map(fieldName).join(", ")
                    : t("Nothing visible (reason only)"),
            },
            { label: t("Why"), render: (v) => v.reason || "" },
            { label: t("By"), render: (v) => who.get(v.created_by) || t("Staff member") },
            { label: t("When"), render: (v) => dateTime(v.created_at) },
            {
              label: t("Detail"),
              render: (v) =>
                html`<details>
                  <summary>${t("Show")}${SR(`${t("version")} ${v.version}`)}</summary>
                  <dl class="kv">
                    <div>
                      <dt>${t("Title")}</dt>
                      <dd>${v.title}</dd>
                    </div>
                    <div>
                      <dt>${t("Description")}</dt>
                      <dd>${v.description || ""}</dd>
                    </div>
                    <div>
                      <dt>${t("Learning outcome")}</dt>
                      <dd>${v.learning_outcome || ""}</dd>
                    </div>
                  </dl>
                  ${v.changed.length
                    ? html`<h3>${t("Before this version")}</h3>
                        <dl class="kv">
                          ${v.changed.map(
                            (k) =>
                              html`<div>
                                <dt>${fieldName(k)}</dt>
                                <dd>
                                  ${v.before[k] || html`<span class="muted">${t("empty")}</span>`}
                                </dd>
                              </div>`,
                          )}
                        </dl>`
                    : ""}
                </details>`,
            },
          ],
        })}
      </section>
      ${canRevise
        ? html`<section class="panel" aria-labelledby="h-rev">
            <h2 id="h-rev">${t("Revise this competency")}</h2>
            <form id="f-rev" class="stack" novalidate>
              ${field({
                id: "rv-title",
                name: "title",
                label: t("Title"),
                required: true,
                value: sel.title,
              })}
              ${field({
                id: "rv-desc",
                name: "description",
                label: t("Description"),
                type: "textarea",
                value: sel.description || "",
              })}
              ${field({
                id: "rv-lo",
                name: "learning_outcome",
                label: t("Learning outcome"),
                type: "textarea",
                value: sel.learning_outcome || "",
              })}
              ${field({
                id: "rv-why",
                name: "reason",
                label: t("Reason for the change"),
                required: true,
                hint: t(
                  "Kept with the version. Students' earlier evidence stays tied to the version it was made against.",
                ),
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">${t("Save as a new version")}</button>
              </div>
            </form>
          </section>`
        : html`<p class="hint">
            ${t("Only an institution administrator can revise a competency.")}
          </p>`}
      <section class="panel" aria-labelledby="h-rub">
        <h2 id="h-rub">${t("Rubric versions")}</h2>
        ${table({
          caption: t("Rubric versions"),
          rows: rubrics,
          emptyText: t("No rubric has been published for this competency."),
          columns: [
            { label: t("Version"), num: true, rowHeader: true, key: "version" },
            { label: t("Title"), key: "title" },
            { label: t("Criteria"), num: true, render: (r) => (r.criteria || []).length },
            { label: t("Attempts allowed"), num: true, key: "max_attempts" },
            { label: t("Published"), render: (r) => dateTime(r.created_at) },
          ],
        })}
      </section>`;
  }
  return {
    title: t("Competency versions"),
    nav: "admin-versions",
    body: html`${pageHeader(t("Competency versions"), {
      sub: t("What each competency said, and when and why it changed."),
    })}${curriculumNav("versions")}${sel
      ? html`<p><a href="#/admin/curriculum/versions">${t("All competencies")}</a></p>`
      : picker("/admin/curriculum/versions", comps, sel, unitName)}${body}`,
    mount(root) {
      if (!sel || !can(me, "competency.manage")) return;
      mountForm(
        root,
        "#f-rev",
        [
          { name: "title", label: "Title", type: "text" },
          { name: "description", label: "Description", type: "text" },
          { name: "learning_outcome", label: "Learning outcome", type: "text" },
          { name: "reason", label: "Reason", type: "text" },
        ],
        "KES",
        async () => {
          const f = root.querySelector("#f-rev"),
            data = Object.fromEntries(new FormData(f));
          const b = h.reviseBody(sel, data);
          await api.put(`/competencies/${enc(sel.id)}`, b);
          toast(t("Saved as version {n}.", { n: (sel.current_version || 0) + 1 }));
          ctx.refresh();
        },
      );
    },
  };
}

export async function competencyMappings(ctx) {
  const { api, me, query } = ctx;
  guardRole(me);
  const { comps, unitName, sel } = await competencyContext(api, query);
  let body,
    editing = null;
  if (!sel) {
    const capped = comps.slice(0, 120),
      mapsById = new Map();
    await Promise.all(
      capped.map(async (c) => {
        try {
          mapsById.set(c.id, await api.listAll(`/competencies/${enc(c.id)}/mappings`, {}, 200));
        } catch {
          /* unreadable: counted as none */
        }
      }),
    );
    const cov = h.mappingCoverage(capped, mapsById);
    body = html`<section class="panel" aria-labelledby="h-cov">
      <h2 id="h-cov">${t("Coverage")}</h2>
      <dl class="stats">
        ${stat(t("Competencies mapped"), cov.mapped)}${stat(t("With no mapping"), cov.gaps)}
      </dl>
      ${table({
        caption: t("Task mappings per competency"),
        rows: cov.rows,
        emptyText: t("No competencies yet."),
        columns: [
          {
            label: t("Competency"),
            rowHeader: true,
            render: (r) =>
              html`<a href="#/admin/curriculum/mappings?competency=${enc(r.comp.id)}"
                >${r.comp.code} ${r.comp.title}</a
              >`,
          },
          { label: t("Unit"), render: (r) => unitName.get(r.comp.unit_id) || "" },
          { label: t("Tasks"), num: true, key: "count" },
          { label: t("Evidence types"), render: (r) => r.types.map((x) => t(label(x))).join(", ") },
          { label: t("Gap"), render: (r) => (r.gap ? badge(t("No mapping"), "bad") : "") },
        ],
      })}
      ${comps.length > capped.length
        ? html`<p class="hint">
            ${t("Showing the first {n} competencies.", { n: capped.length })}
          </p>`
        : ""}
    </section>`;
  } else {
    const maps = await api.listAll(`/competencies/${enc(sel.id)}/mappings`, {}, 200);
    editing = query.edit ? maps.find((m) => m.id === query.edit) : null;
    body = html`<section class="panel" aria-labelledby="h-maps">
        <h2 id="h-maps">${sel.code} ${sel.title}</h2>
        ${table({
          caption: t("Occupational tasks this competency is mapped to"),
          rows: maps,
          emptyText: t("No tasks mapped yet."),
          columns: [
            { label: t("Occupational task"), rowHeader: true, key: "occupational_task" },
            { label: t("Evidence type"), render: (m) => t(label(m.evidence_type)) },
            { label: t("Assessment requirement"), key: "assessment_requirement" },
            { label: t("Official reference"), key: "official_reference" },
            ...(can(me, "competency.manage")
              ? [
                  {
                    label: t("Change"),
                    render: (m) =>
                      html`<a
                          class="btn btn-quiet"
                          href="#/admin/curriculum/mappings?competency=${enc(sel.id)}&edit=${enc(
                            m.id,
                          )}"
                          >${t("Edit")}<span class="sr-only"> ${m.occupational_task}</span></a
                        >
                        <button
                          class="btn btn-quiet"
                          type="button"
                          data-act="mp-del"
                          data-id="${m.id}"
                          data-task="${m.occupational_task}"
                        >
                          ${t("Remove")}<span class="sr-only"> ${m.occupational_task}</span>
                        </button>`,
                  },
                ]
              : []),
          ],
        })}
        <p class="hint">
          ${t(
            "A mapping can be edited, or removed with a reason. A removed mapping stays in the audit trail.",
          )}
        </p>
      </section>
      ${editing
        ? html`<section class="panel" aria-labelledby="h-editmap">
            <h2 id="h-editmap">${t("Edit this mapping")}</h2>
            <form id="f-editmap" class="stack" novalidate>
              ${field({
                id: "em-task",
                name: "occupational_task",
                label: t("Occupational task"),
                required: true,
                value: editing.occupational_task,
              })}
              ${field({
                id: "em-type",
                name: "evidence_type",
                label: t("Evidence type"),
                required: true,
                value: editing.evidence_type,
                options: h.EVIDENCE_TYPES.map(([v, l]) => ({ value: v, label: t(l) })),
              })}
              ${field({
                id: "em-req",
                name: "assessment_requirement",
                label: t("Assessment requirement (optional)"),
                value: editing.assessment_requirement || "",
              })}
              ${field({
                id: "em-ref",
                name: "official_reference",
                label: t("Official reference (optional)"),
                value: editing.official_reference || "",
                hint: t(
                  "Only change this if you have the real reference. The Lab never fills it in.",
                ),
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">${t("Save changes")}</button>
                <a
                  class="btn btn-quiet"
                  href="#/admin/curriculum/mappings?competency=${enc(sel.id)}"
                  >${t("Cancel")}</a
                >
              </div>
            </form>
          </section>`
        : ""}
      ${can(me, "competency.manage")
        ? html`<section class="panel" aria-labelledby="h-addmap">
            <h2 id="h-addmap">${t("Map to an occupational task")}</h2>
            <form id="f-map" class="stack" novalidate>
              ${field({
                id: "mp-task",
                name: "occupational_task",
                label: t("Occupational task"),
                required: true,
                hint: t("What a person does at work that this competency prepares them for."),
              })}
              ${field({
                id: "mp-type",
                name: "evidence_type",
                label: t("Evidence type"),
                required: true,
                options: h.EVIDENCE_TYPES.map(([v, l]) => ({ value: v, label: t(l) })),
              })}
              ${field({
                id: "mp-req",
                name: "assessment_requirement",
                label: t("Assessment requirement (optional)"),
              })}
              ${field({
                id: "mp-ref",
                name: "official_reference",
                label: t("Official reference (optional)"),
                hint: t("For example the unit standard or curriculum clause."),
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">${t("Add mapping")}</button>
              </div>
            </form>
          </section>`
        : ""}`;
  }
  return {
    title: t("Task mappings"),
    nav: "admin-mappings",
    body: html`${pageHeader(t("Task mappings"), {
      sub: t("Which workplace tasks each competency covers, and by what kind of evidence."),
    })}${curriculumNav("mappings")}${sel
      ? html`<p><a href="#/admin/curriculum/mappings">${t("All competencies")}</a></p>`
      : picker("/admin/curriculum/mappings", comps, sel, unitName)}${body}`,
    mount(root) {
      if (!sel || !can(me, "competency.manage")) return;
      const M = `/competencies/${enc(sel.id)}/mappings`;
      wireActions(
        root,
        {
          "mp-del": async (d) => {
            const reason = await askText(`Remove the mapping "${d.task}"`, {
              label: "Reason",
              danger: true,
              confirmText: "Remove it",
              check: (v) => (String(v).trim() ? "" : "Give a reason."),
            });
            if (reason === null) return false;
            await api.del(`${M}/${enc(d.id)}?reason=${enc(reason.trim())}`);
            return "Mapping removed.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      if (editing)
        onSubmit(root, "#f-editmap", async (d) => {
          const b = h.mappingBody(d),
            changed = {};
          for (const k of ["occupational_task", "evidence_type"])
            if (b[k] !== editing[k]) changed[k] = b[k];
          for (const k of ["assessment_requirement", "official_reference"])
            if ((b[k] || "") !== (editing[k] || "")) changed[k] = b[k] || "";
          if (!Object.keys(changed).length) throw new Error("Nothing has changed.");
          await api.put(`${M}/${enc(editing.id)}`, changed);
          toast(t("Mapping saved."));
          ctx.nav(`#/admin/curriculum/mappings?competency=${enc(sel.id)}`);
        });
      mountForm(
        root,
        "#f-map",
        [{ name: "occupational_task", label: "Task", type: "text" }],
        "KES",
        async () => {
          const data = Object.fromEntries(new FormData(root.querySelector("#f-map")));
          await api.post(`/competencies/${enc(sel.id)}/mappings`, h.mappingBody(data));
          toast(t("Mapping added."));
          ctx.refresh();
        },
      );
    },
  };
}

// ============================================================================================ FE-SAL-08, FE-ENT-03/04/05: hubs
// One loader and one card layout serve every hub; each hub then adds the few panels that suit its area.
async function loadArea(api, c, areaId) {
  const area = h.AREAS[areaId];
  const catalogue = await api
    .get("/records/kinds")
    .then(asItems)
    .catch(() => []);
  const meta = new Map(catalogue.map((k) => [k.kind, k]));
  const kinds = area.kinds.filter(([k]) => meta.has(k) || !catalogue.length);
  const settled = await Promise.allSettled(
    kinds.map(([k]) => api.get(`${PC(c)}/records`, { kind: k, limit: 200 })),
  );
  const byKind = {},
    totals = {},
    failed = [];
  kinds.forEach(([k], i) => {
    const r = settled[i];
    if (r.status === "fulfilled") {
      byKind[k] = asItems(r.value);
      totals[k] = typeof r.value?.total === "number" ? r.value.total : byKind[k].length;
    } else {
      byKind[k] = [];
      totals[k] = 0;
      failed.push(k);
    }
  });
  return { area, kinds, meta, byKind, totals, failed };
}

function kindCards(c, L) {
  return html`<ul class="cards">
    ${L.kinds.map(([k, blurb]) => {
      const meta = L.meta.get(k),
        sum = h.kindSummary(L.byKind[k], meta?.statuses || []),
        total = L.totals[k];
      return html`<li class="card">
        <h3>${label(k)}</h3>
        <p class="hint">${t(blurb)}</p>
        <p class="card-count">
          <strong>${total}</strong> ${total === 1 ? t("record") : t("records")}${total > sum.total
            ? html` <span class="muted">(${t("first {n} counted below", { n: sum.total })})</span>`
            : ""}
        </p>
        ${Object.keys(sum.byStatus).length
          ? html`<ul class="chips">
              ${Object.entries(sum.byStatus)
                .filter(([, n]) => n > 0)
                .map(([s, n]) => html`<li>${t(label(s))}: ${n}</li>`)}
            </ul>`
          : ""}
        <p class="actions">
          <a class="btn" href="${companyHref(c.id, "/records", { kind: k })}"
            >${t("Open")}${SR(label(k))}</a
          >
          <a class="btn btn-quiet" href="${companyHref(c.id, "/records/new", { kind: k })}"
            >${t("New")}${SR(label(k))}</a
          >
        </p>
      </li>`;
    })}
  </ul>`;
}

function attentionPanel(c, areaId, L) {
  const items = h.attentionItems(areaId, L.byKind, today());
  return html`<section class="panel" aria-labelledby="h-att">
    <h2 id="h-att">${t("Needs a look")}</h2>
    ${items.length
      ? html`<ul class="plain">
          ${items.map(
            (i) =>
              html`<li>
                <a href="${companyHref(c.id, "/records/" + enc(i.id))}">${i.title}</a>
                <span class="muted">${label(i.kind)} &middot; ${T(i.why)}</span>
              </li>`,
          )}
        </ul>`
      : html`<p>${t("Nothing stands out right now.")}</p>`}
  </section>`;
}

function recentPanel(c, L) {
  const rows = h.recentRecords(L.byKind, 8);
  return html`<section class="panel" aria-labelledby="h-rec">
    <h2 id="h-rec">${t("Recently changed")}</h2>
    ${table({
      caption: t("Recently changed records"),
      rows,
      emptyText: t("Nothing recorded yet."),
      columns: [
        {
          label: t("Record"),
          rowHeader: true,
          render: (r) =>
            html`<a href="${companyHref(c.id, "/records/" + enc(r.id))}">${r.title}</a>`,
        },
        { label: t("Kind"), render: (r) => label(r.kind) },
        { label: t("Status"), render: (r) => statusBadge(r.status) },
        { label: t("Updated"), render: (r) => dateTime(r.updated_at) },
      ],
    })}
  </section>`;
}

const failedNote = (L) =>
  L.failed.length
    ? notice(
        "error",
        t("Some records could not be loaded: {kinds}. Refresh to try again.", {
          kinds: L.failed.map(label).join(", "),
        }),
      )
    : "";

export async function crmHub(ctx) {
  const { api, company: c } = ctx,
    area = h.AREAS.crm,
    period = today().slice(0, 7);
  const [L, pipe, targets, emps] = await Promise.all([
    loadArea(api, c, "crm"),
    api.get(`${PC(c)}/sales/pipeline`).catch(() => null),
    api
      .get(`${PC(c)}/sales/targets`, { period })
      .then((r) => (Array.isArray(r) ? r : asItems(r)))
      .catch(() => null),
    api.listAll(`${PC(c)}/employees`).catch(() => []),
  ]);
  const funnel = h.leadFunnel(L.byKind.lead),
    win = h.winRate(L.byKind.opportunity),
    who = new Map(emps.map((e) => [e.id, e.name]));
  const openLeads = funnel.counts.NEW + funnel.counts.CONTACTED + funnel.counts.QUALIFIED;
  const openOpps = (L.byKind.opportunity || []).filter(
    (o) => !["WON", "LOST"].includes(o.status),
  ).length;
  const stages = pipe?.by_stage
    ? h.OPP_STAGES.filter((s) => pipe.by_stage[s]).map((s) => ({ stage: s, ...pipe.by_stage[s] }))
    : [];
  return {
    title: t(area.title),
    company: c,
    tab: "crm",
    body: html`${pageHeader(t(area.title), {
        sub: t(area.sub),
        actions: html`<a
            class="btn btn-primary"
            href="${companyHref(c.id, "/records/new", { kind: "lead" })}"
            >${t("New lead")}</a
          >
          <a class="btn" href="${companyHref(c.id, "/records/new", { kind: "opportunity" })}"
            >${t("New opportunity")}</a
          >
          <a class="btn btn-quiet" href="${companyHref(c.id, "/tools")}"
            >${t("Commission simulator")}</a
          >`,
      })}
      ${failedNote(L)}
      <dl class="stats">
        ${stat(t("Open leads"), openLeads)}${stat(t("Open opportunities"), openOpps)}${stat(
          t("Weighted pipeline"),
          pipe ? amount(pipe.weighted_minor, c.currency) : "",
          pipe ? `${t("Unweighted")}: ${money(pipe.total_minor, c.currency)}` : "",
        )}${stat(
          t("Win rate"),
          win.rate === null ? t("none decided yet") : `${win.rate}%`,
          `${win.won} ${t("won")}, ${win.lost} ${t("lost")}`,
        )}
      </dl>
      <div class="grid">
        <section class="panel" aria-labelledby="h-fun">
          <h2 id="h-fun">${t("Lead funnel")}</h2>
          ${funnel.total
            ? html`${table({
                  caption: t("Leads by stage"),
                  rows: h.LEAD_STAGES.map((s) => ({ s, n: funnel.counts[s] })),
                  columns: [
                    { label: t("Stage"), rowHeader: true, render: (r) => t(label(r.s)) },
                    { label: t("Leads"), num: true, key: "n" },
                    {
                      label: t("Share"),
                      render: (r) =>
                        html`<progress
                          max="${funnel.total}"
                          value="${r.n}"
                          aria-label="${t(label(r.s))}: ${r.n}"
                        >
                          ${r.n}
                        </progress>`,
                    },
                  ],
                })}
                <p class="hint">
                  ${funnel.conversion === null
                    ? t("No lead has been converted or disqualified yet.")
                    : t("{pct}% of finished leads became customers.", { pct: funnel.conversion })}
                </p>`
            : html`<p>${t("No leads yet.")}</p>`}
        </section>
        <section class="panel" aria-labelledby="h-pipe">
          <h2 id="h-pipe">${t("Pipeline")}</h2>
          ${stages.length
            ? table({
                caption: t("Open opportunities by stage"),
                rows: stages,
                columns: [
                  { label: t("Stage"), rowHeader: true, render: (r) => t(label(r.stage)) },
                  { label: t("Deals"), num: true, key: "count" },
                  {
                    label: t("Value"),
                    num: true,
                    render: (r) => amount(r.value_minor, c.currency),
                  },
                  {
                    label: t("Weighted"),
                    num: true,
                    render: (r) => amount(r.weighted_minor, c.currency),
                  },
                ],
              })
            : html`<p>${t("No open opportunities.")}</p>`}
          ${pipe && Object.keys(pipe.by_month || {}).length
            ? html`<h3>${t("Expected to close")}</h3>
                ${table({
                  caption: t("Open opportunities by expected close month"),
                  rows: Object.entries(pipe.by_month).map(([m, v]) => ({ m, ...v })),
                  columns: [
                    { label: t("Month"), rowHeader: true, key: "m" },
                    { label: t("Deals"), num: true, key: "count" },
                    {
                      label: t("Weighted"),
                      num: true,
                      render: (r) => amount(r.weighted_minor, c.currency),
                    },
                  ],
                })}`
            : ""}
        </section>
        <section class="panel" aria-labelledby="h-tg">
          <h2 id="h-tg">${t("Targets this month")}</h2>
          ${targets && targets.length
            ? table({
                caption: t("Target attainment"),
                rows: targets,
                columns: [
                  {
                    label: t("Rep"),
                    rowHeader: true,
                    render: (r) => who.get(r.employee) || short(r.employee),
                  },
                  {
                    label: t("Target"),
                    num: true,
                    render: (r) => amount(r.target_minor, c.currency),
                  },
                  {
                    label: t("Won"),
                    num: true,
                    render: (r) => amount(r.achieved_minor, c.currency),
                  },
                  {
                    label: t("Reached"),
                    num: true,
                    render: (r) => (r.attainment_pct === null ? "" : `${r.attainment_pct}%`),
                  },
                ],
              })
            : html`<p>${t("No targets set for {period}.", { period })}</p>`}
        </section>
        ${attentionPanel(c, "crm", L)}
      </div>
      <h2>${t("All customer records")}</h2>
      ${kindCards(c, L)}${recentPanel(c, L)}`,
  };
}

export async function workArea(ctx) {
  const { api, company: c, params } = ctx;
  if (params.area === "crm") {
    ctx.nav(companyHref(c.id, "/crm"));
    return { title: t(h.AREAS.crm.title), company: c, tab: "crm", body: "" };
  }
  if (!h.isArea(params.area)) throw Object.assign(new Error("unknown area"), { status: 404 });
  const area = h.AREAS[params.area],
    L = await loadArea(api, c, params.area),
    tab = "work-" + params.area;
  let extra = "";
  if (params.area === "projects") {
    const statuses = h.kindSummary(
      L.byKind.project,
      L.meta.get("project")?.statuses || [],
    ).byStatus;
    extra = html`<section class="panel" aria-labelledby="h-ph">
      <h2 id="h-ph">${t("Projects")}</h2>
      <dl class="stats">${Object.entries(statuses).map(([s, n]) => stat(t(label(s)), n))}</dl>
      <p>
        <a class="btn" href="${companyHref(c.id, "/projects")}"
          >${t("Open project health and status reports")}</a
        >
      </p>
    </section>`;
  } else if (params.area === "documents") {
    const exp = h.expiringDocuments(L.byKind.document, today());
    extra = html`<section class="panel" aria-labelledby="h-exp">
      <h2 id="h-exp">${t("Expired or expiring within 30 days")}</h2>
      ${table({
        caption: t("Documents near their expiry date"),
        rows: exp,
        emptyText: t("No document is near its expiry date."),
        columns: [
          {
            label: t("Document"),
            rowHeader: true,
            render: (d) =>
              html`<a href="${companyHref(c.id, "/records/" + enc(d.id))}">${d.title}</a>`,
          },
          { label: t("Expiry"), render: (d) => date(d.expiry) },
          {
            label: t("State"),
            render: (d) => (d.expired ? badge(t("Expired"), "bad") : badge(t("Expiring"), "warn")),
          },
          { label: t("Status"), render: (d) => statusBadge(d.status) },
        ],
      })}
      <p>
        <a class="btn" href="${companyHref(c.id, "/documents")}"
          >${t("Search and open the document repository")}</a
        >
      </p>
    </section>`;
  }
  return {
    title: t(area.title),
    company: c,
    tab,
    body: html`${pageHeader(t(area.title), { sub: t(area.sub) })}${failedNote(L)}
    ${extra}${attentionPanel(c, params.area, L)}${kindCards(c, L)}${recentPanel(c, L)}`,
  };
}

// ============================================================================================ FE-BUD-01: cash budgets
const acctLabel = (a) => `${a.code} ${a.name}`;
const accountInputs = (accounts, currency, opening) =>
  accounts.map(
    (a) =>
      html`<div class="cash-row" data-acct="${a.code}">
        ${moneyField({ id: `cb-${a.code}`, name: `amt-${a.code}`, label: acctLabel(a), currency })}
        <p class="hint cash-line" aria-live="polite"></p>
      </div>`,
  );

export async function cashBudget(ctx) {
  const { api, company: c, query } = ctx;
  const [accounts, existing] = await Promise.all([
    api.listAll(`${PC(c)}/accounts`),
    api.listAll(`${PC(c)}/budgets`, { type: "CASH" }).catch(() => []),
  ]);
  const { cash, other } = h.splitCashAccounts(accounts),
    from = query.from || `${today().slice(0, 7)}-01`;
  return {
    title: t("Cash budget"),
    company: c,
    tab: "budgets",
    body: html`${pageHeader(t("Plan a cash budget"), {
        sub: t(
          "Say how much cash each bank, cash or mobile-money account should gain over a period, then compare it with what really happened.",
        ),
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/budgets")}"
          >${t("All budgets")}</a
        >`,
      })}
      ${notice(
        "info",
        t(
          "A cash budget plans growth: each amount is the net cash expected to come into the account, 0 or more. The comparison afterwards uses the account's real net movement in the same dates.",
        ),
      )}
      <section class="panel" aria-labelledby="h-cb">
        <h2 id="h-cb">${t("New cash budget")}</h2>
        ${cash.length || other.length
          ? html`<form id="f-cash" class="stack" novalidate>
              ${field({ id: "cb-name", name: "name", label: t("Name"), required: true, value: "" })}
              <div class="grid">
                ${field({
                  id: "cb-from",
                  name: "period_start",
                  label: t("From"),
                  type: "date",
                  required: true,
                  value: from,
                })}${field({
                  id: "cb-to",
                  name: "period_end",
                  label: t("To"),
                  type: "date",
                  required: true,
                  value: query.to || "",
                })}
              </div>
              <fieldset>
                <legend>${t("Cash and bank accounts")}</legend>
                ${cash.length
                  ? accountInputs(cash, c.currency)
                  : html`<p class="hint">
                      ${t("No account looks like cash or bank. Use the other accounts below.")}
                    </p>`}
              </fieldset>
              ${other.length
                ? html`<details>
                    <summary>${t("Other asset accounts")} (${other.length})</summary>
                    <fieldset>
                      <legend class="sr-only">${t("Other asset accounts")}</legend>
                      ${accountInputs(other, c.currency)}
                    </fieldset>
                  </details>`
                : ""}
              <dl class="stats" aria-live="polite">
                <div class="stat">
                  <dt>${t("Opening cash")}</dt>
                  <dd id="cb-open">&ndash;</dd>
                </div>
                <div class="stat">
                  <dt>${t("Planned growth")}</dt>
                  <dd id="cb-plan">&ndash;</dd>
                </div>
                <div class="stat">
                  <dt>${t("Expected closing")}</dt>
                  <dd id="cb-close">&ndash;</dd>
                </div>
              </dl>
              <p class="hint">
                ${t(
                  "Opening cash is each account's balance on the day before the period starts. Closing is opening plus planned growth.",
                )}
              </p>
              <div class="actions">
                <button class="btn btn-primary" type="submit">
                  ${t("Create draft cash budget")}
                </button>
              </div>
            </form>`
          : empty(
              t("No asset accounts to plan"),
              t("A cash budget needs a non-control asset account such as a bank account."),
            )}
      </section>
      <section class="panel" aria-labelledby="h-ecb">
        <h2 id="h-ecb">${t("Cash budgets so far")}</h2>
        ${table({
          caption: t("Cash budgets"),
          rows: existing,
          emptyText: t("No cash budget yet."),
          columns: [
            {
              label: t("Name"),
              rowHeader: true,
              render: (b) =>
                html`<a href="${companyHref(c.id, "/budgets/" + enc(b.id))}">${b.name}</a>`,
            },
            { label: t("From"), render: (b) => date(b.period_start) },
            { label: t("To"), render: (b) => date(b.period_end) },
            { label: t("Status"), render: (b) => statusBadge(b.status) },
          ],
        })}
      </section>`,
    mount(root) {
      const form = root.querySelector("#f-cash");
      if (!form) return;
      let opening = {},
        stamp = 0;
      const rows = [...form.querySelectorAll("[data-acct]")];
      const read = (row) => {
        const v = (row.querySelector("input[data-money]")?.value || "").trim();
        return v && !moneyProblem(v, c.currency) ? toMinor(v, c.currency) : null;
      };
      const redraw = () => {
        let o = 0,
          p = 0;
        for (const row of rows) {
          const planned = read(row);
          const open = Number(opening[row.dataset.acct]) || 0,
            line = row.querySelector(".cash-line");
          if (planned === null) {
            line.textContent = Object.keys(opening).length
              ? `${t("Opening")} ${money(open, c.currency)}`
              : "";
            continue;
          }
          o += open;
          p += planned;
          line.textContent = `${t("Opening")} ${money(open, c.currency)} \u2192 ${t("expected closing")} ${money(open + planned, c.currency)}`;
        }
        root.querySelector("#cb-open").textContent = money(o, c.currency);
        root.querySelector("#cb-plan").textContent = money(p, c.currency);
        root.querySelector("#cb-close").textContent = money(o + p, c.currency);
      };
      const loadOpening = async () => {
        const day = h.dayBefore(form.querySelector("#cb-from").value),
          mine = ++stamp;
        if (!day) return;
        try {
          const tb = await api.get(`${PC(c)}/trial-balance`, { as_at: day });
          if (mine === stamp) {
            opening = h.openingBalances(tb.rows);
            redraw();
          }
        } catch {
          /* the planner still works without opening balances */
        }
      };
      wireMoney(root);
      form.addEventListener("input", redraw);
      form.querySelector("#cb-from").addEventListener("change", loadOpening);
      loadOpening();
      redraw();
      mountForm(
        root,
        "#f-cash",
        [{ name: "name", label: "Name", type: "text" }],
        c.currency,
        async () => {
          const data = Object.fromEntries(new FormData(form)),
            amounts = {};
          for (const [k, v] of Object.entries(data))
            if (k.startsWith("amt-")) amounts[k.slice(4)] = v;
          const r = await api.post(
            `${PC(c)}/budgets`,
            h.cashBudgetBody(
              {
                name: data.name,
                period_start: data.period_start,
                period_end: data.period_end,
                amounts,
              },
              c.currency,
            ),
          );
          toast(t("Cash budget created as a draft."));
          ctx.nav(companyHref(c.id, "/budgets/" + enc(r.id)));
        },
      );
    },
  };
}

// On the budget detail page of a CASH budget: opening, plan, actual, and what the difference means. `tb` is the trial balance the day before the period (or null).
export function cashBudgetPanel(b, v, currency, tb) {
  const opening = tb ? h.openingBalances(tb.rows) : {},
    proj = h.cashProjection(b.lines, opening),
    actual = v ? v.total_actual_minor : null;
  const verdict = new Map((v?.rows || []).map((r) => [r.account, h.cashVerdict(r)]));
  return html`<section class="panel" aria-labelledby="h-cashsum">
    <h2 id="h-cashsum">${t("Cash position")}</h2>
    <dl class="stats">
      ${tb ? stat(t("Opening cash"), amount(proj.opening_minor, currency)) : ""}${stat(
        t("Planned growth"),
        amount(proj.planned_minor, currency),
      )}${tb ? stat(t("Expected closing"), amount(proj.closing_minor, currency)) : ""}
      ${actual === null
        ? ""
        : stat(
            t("Actual growth"),
            amount(actual, currency),
            `${t("Difference")}: ${money(actual - proj.planned_minor, currency)}`,
          )}${tb && actual !== null
        ? stat(t("Actual closing"), amount(proj.opening_minor + actual, currency))
        : ""}
    </dl>
    ${v
      ? table({
          caption: t("Cash plan against actual"),
          rows: v.rows,
          columns: [
            { label: t("Account"), rowHeader: true, render: (r) => `${r.account} ${r.name}` },
            { label: t("Planned"), num: true, render: (r) => amount(r.budget_minor, currency) },
            { label: t("Actual"), num: true, render: (r) => amount(r.actual_minor, currency) },
            {
              label: t("Difference"),
              num: true,
              render: (r) => amount(r.variance_minor, currency),
            },
            { label: t("Reading"), render: (r) => T(verdict.get(r.account) || h.cashVerdict(r)) },
          ],
        })
      : ""}
    <p class="hint">
      ${t(
        "Actual is the account's net movement between the two dates, from posted journals only. More cash than planned counts as favourable.",
      )}
    </p>
  </section>`;
}

// ============================================================================================ FE-ANL-04: report builder
export async function reportBuilder(ctx) {
  const { api, me, company: c, query } = ctx;
  const P = PC(c),
    source = h.DASHBOARD_SOURCES.some(([v]) => v === query.source) ? query.source : "";
  const saved = await api.listAll(`${P}/records`, { kind: "saved_report" }).catch(() => []);
  let existing = query.edit ? saved.find((r) => r.id === query.edit) || null : null;
  if (query.edit && !existing)
    existing = await api.get(`${P}/records/${enc(query.edit)}`).catch(() => null);
  const src = source || existing?.data?.source || "";
  let data = null,
    loadError = "";
  if (src) {
    try {
      data = await api.get(`${P}/reports/dashboards/${enc(src)}`, { today: today() });
    } catch (e) {
      loadError = e.detail || e.message;
    }
  }
  const outline = h.sectionOutline(data),
    chosen = new Set(
      existing && existing.data.source === src && existing.data.sections?.length
        ? existing.data.sections
        : outline.map((s) => s.key),
    );
  const scheds = existing
    ? await api
        .listAll(`${P}/records`, { kind: "report_schedule" })
        .then((r) => r.filter((s) => s.data.report === existing.id))
        .catch(() => [])
    : [];
  const kindText = (s) => `${t(label(s.kind))}${s.detail ? ` (${s.detail})` : ""}`;
  return {
    title: t("Report builder"),
    company: c,
    tab: "reports",
    body: html`${pageHeader(t("Report builder"), {
        sub: t(
          "Pick a dashboard, tick the sections you want, name it and save. Then run it from Reports, or schedule it.",
        ),
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/reports")}"
          >${t("Reports")}</a
        >`,
      })}
      ${query.saved
        ? notice("success", t("Report saved. You can schedule it below."))
        : ""}${loadError ? notice("error", loadError) : ""}
      <section class="panel" aria-labelledby="h-src">
        <h2 id="h-src">${t("1. Where the numbers come from")}</h2>
        <form
          class="inline-form"
          data-nav="${companyHref(c.id, "/reports/builder")}"
          aria-label="${t("Choose a dashboard")}"
        >
          ${existing ? html`<input type="hidden" name="edit" value="${existing.id}" />` : ""}
          ${field({
            id: "rb-src",
            name: "source",
            label: t("Dashboard"),
            options: [
              { value: "", label: t("(choose)") },
              ...h.DASHBOARD_SOURCES.map(([v, l, d]) => ({ value: v, label: `${t(l)}: ${t(d)}` })),
            ],
            value: src,
          })}
          <button class="btn" type="submit">${t("Load sections")}</button>
        </form>
        ${existing && existing.data.source
          ? html`<p class="hint">
              ${t(
                "Editing {name}. Changing the dashboard keeps only sections that exist in the new one.",
                { name: existing.data.name },
              )}
            </p>`
          : ""}
      </section>
      ${data
        ? html`<section class="panel" aria-labelledby="h-sec">
            <h2 id="h-sec">${t("2. What to keep")}</h2>
            <form id="f-rb" class="stack" novalidate>
              ${field({
                id: "rb-name",
                name: "name",
                label: t("Report name"),
                required: true,
                value: existing?.data?.name || "",
              })}
              <fieldset>
                <legend>${t("Sections")}</legend>
                <div class="actions">
                  <button class="btn btn-quiet" type="button" data-act="sec-all">
                    ${t("Select all")}
                  </button>
                  <button class="btn btn-quiet" type="button" data-act="sec-none">
                    ${t("Clear")}
                  </button>
                </div>
                <ul class="plain">
                  ${outline.map(
                    (s) =>
                      html`<li>
                        <label
                          ><input
                            type="checkbox"
                            name="sec-${s.key}"
                            value="1"
                            ${chosen.has(s.key) ? raw(" checked") : ""}
                          />
                          <strong>${label(s.key.replace(/_minor$/, ""))}</strong>
                          <span class="muted">${kindText(s)}</span></label
                        >
                      </li>`,
                  )}
                </ul>
              </fieldset>
              ${existing
                ? field({
                    id: "rb-why",
                    name: "reason",
                    label: t("Reason for the change (optional)"),
                  })
                : ""}
              <div class="actions">
                <button class="btn btn-primary" type="submit">
                  ${existing ? t("Save changes") : t("Save report")}
                </button>
              </div>
            </form>
            <h3>${t("Preview")}</h3>
            <div id="rb-preview" aria-live="polite">
              ${renderData(h.trimSections(data, [...chosen]), c.currency)}
            </div>
          </section>`
        : src && !loadError
          ? ""
          : html`<p class="hint">${t("Choose a dashboard to see its sections.")}</p>`}
      ${existing
        ? html`<section class="panel" aria-labelledby="h-sch">
            <h2 id="h-sch">${t("3. Schedule it")}</h2>
            ${table({
              caption: t("Schedules of this report"),
              rows: scheds,
              emptyText: t("Not scheduled yet."),
              columns: [
                {
                  label: t("How often"),
                  rowHeader: true,
                  render: (s) => t(label(s.data.frequency)),
                },
                { label: t("Next run"), render: (s) => date(s.data.next_run) },
                { label: t("Recipients"), render: (s) => (s.data.recipients || []).join(", ") },
                { label: t("Status"), render: (s) => statusBadge(s.status) },
              ],
            })}
            <form id="f-sch" class="stack" novalidate>
              ${field({
                id: "sc-f",
                name: "frequency",
                label: t("How often"),
                required: true,
                options: h.FREQUENCIES.map(([v, l]) => ({ value: v, label: t(l) })),
              })}
              ${field({
                id: "sc-n",
                name: "next_run",
                label: t("First run"),
                type: "date",
                required: true,
                value: today(),
              })}
              ${field({
                id: "sc-r",
                name: "recipients",
                label: t("Recipients (optional)"),
                hint: t("Email addresses, separated by commas."),
              })}
              <div class="actions">
                <button class="btn btn-primary" type="submit">${t("Add schedule")}</button>
                <a class="btn" href="${companyHref(c.id, "/reports", { run: existing.id })}"
                  >${t("Run it now")}</a
                >
              </div>
            </form>
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-mine">
        <h2 id="h-mine">${t("Your saved reports")}</h2>
        ${table({
          caption: t("Saved reports"),
          rows: saved,
          emptyText: t("No saved reports yet."),
          columns: [
            { label: t("Name"), rowHeader: true, render: (r) => r.data.name },
            { label: t("Dashboard"), render: (r) => t(label(r.data.source || "")) },
            {
              label: t("Sections"),
              num: true,
              render: (r) => (r.data.sections || []).length || t("all"),
            },
            {
              label: t("Open"),
              render: (r) =>
                html`<a
                    class="btn btn-quiet"
                    href="${companyHref(c.id, "/reports/builder", { edit: r.id })}"
                    >${t("Edit")}${SR(r.data.name)}</a
                  >
                  <a class="btn btn-quiet" href="${companyHref(c.id, "/reports", { run: r.id })}"
                    >${t("Run")}${SR(r.data.name)}</a
                  >`,
            },
          ],
        })}
      </section>`,
    mount(root) {
      const form = root.querySelector("#f-rb");
      if (form) {
        const boxes = () => [...form.querySelectorAll('input[type="checkbox"][name^="sec-"]')];
        const picked = () =>
          boxes()
            .filter((b) => b.checked)
            .map((b) => b.name.slice(4));
        const redraw = () => {
          const el = root.querySelector("#rb-preview");
          if (el) el.innerHTML = renderData(h.trimSections(data, picked()), c.currency).toString();
        };
        form.addEventListener("change", redraw);
        wireActions(root, {
          "sec-all": () => {
            boxes().forEach((b) => {
              b.checked = true;
            });
            redraw();
            return false;
          },
          "sec-none": () => {
            boxes().forEach((b) => {
              b.checked = false;
            });
            redraw();
            return false;
          },
        });
        mountForm(
          root,
          "#f-rb",
          [{ name: "name", label: "Name", type: "text" }],
          c.currency,
          async () => {
            const d = Object.fromEntries(new FormData(form)),
              body = h.reportBody({ name: d.name, source: src, sections: picked() });
            if (existing) {
              await api.put(`${P}/records/${enc(existing.id)}`, {
                changes: body,
                reason: String(d.reason || "").trim() || "Edited in the report builder",
              });
              toast(t("Report updated."));
              ctx.nav(companyHref(c.id, "/reports/builder", { edit: existing.id, saved: 1 }));
            } else {
              const r = await api.post(`${P}/records`, { kind: "saved_report", data: body });
              toast(t("Report saved."));
              ctx.nav(companyHref(c.id, "/reports/builder", { edit: r.id, saved: 1 }));
            }
          },
        );
      }
      if (existing)
        mountForm(
          root,
          "#f-sch",
          [{ name: "frequency", label: "How often", type: "text" }],
          c.currency,
          async () => {
            const d = Object.fromEntries(new FormData(root.querySelector("#f-sch")));
            await api.post(`${P}/records`, {
              kind: "report_schedule",
              data: h.scheduleBody({
                report: existing.id,
                frequency: d.frequency,
                next_run: d.next_run,
                recipients: d.recipients,
              }),
            });
            toast(t("Schedule added."));
            ctx.refresh();
          },
        );
    },
  };
}
