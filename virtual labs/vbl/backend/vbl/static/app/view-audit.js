// Batch 37: audit and assurance (FE-AUD-01). /c/:cid/audit lists and plans engagements; /c/:cid/audit/:eid is the workspace for one:
// objectives, risk, materiality, evidence, sampling, working papers, findings with recommendations and follow-up, control tests,
// substantive tests and an audit-trail review. Routes are in api/routes_mgmt_audit.py; the service decides who may do what
// (students file work in their own company, only staff complete an engagement) and its message is shown as given.
import { html } from "./html.js";
import { pageHeader, table, notice, stat, amount, badge, statusBadge, can } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { label, date, pct } from "./format.js";
import { companyHref } from "./layout.js";
import { panelForm, mountForm, wireActions } from "./forms.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const TONE = {
  LOW: "good",
  MEDIUM: "warn",
  HIGH: "bad",
  CRITICAL: "bad",
  EFFECTIVE: "good",
  NOT_EFFECTIVE: "bad",
  OPEN: "warn",
  IN_PROGRESS: "warn",
  RESOLVED: "good",
};
const tone = (s) => badge(s, TONE[s] || "neutral");
const scale = (name) => ({
  name,
  label: `${name[0].toUpperCase() + name.slice(1)} (1 low to 5 high)`,
  type: "select",
  required: true,
  value: "3",
  options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) })),
});
const D = {
  name: "obtained_at",
  label: "Date obtained",
  type: "date",
  required: true,
  value: "today",
};

// Pure: "1.5" per cent -> 150 basis points (the unit the routes use). Throws a message a person can act on.
export function pctToBp(value, what) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100)
    throw new Error(`${what}: enter a percentage from 0 to 100.`);
  return Math.round(n * 100);
}
// Pure: the number of risks in each band, for the summary line.
export function riskBands(risks) {
  const out = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const r of risks) if (r.level in out) out[r.level] += 1;
  return out;
}

// ---- list and plan --------------------------------------------------------------------------------------------------------------------
export async function engagements(ctx) {
  const { api, company: c, query } = ctx,
    P = `${base(c)}/audit/engagements`;
  const status = ["PLANNING", "FIELDWORK", "COMPLETE"].includes(query.status) ? query.status : "";
  const rows = await api.listAll(P, status ? { status } : {});
  const spec = {
    id: "f-plan",
    title: "Plan an engagement",
    fields: [
      {
        name: "type",
        label: "Type",
        type: "select",
        required: true,
        value: "EXTERNAL",
        options: [
          { value: "EXTERNAL", label: "External audit" },
          { value: "INTERNAL", label: "Internal audit" },
        ],
      },
      { name: "period_start", label: "Period starts", type: "date", required: true },
      { name: "period_end", label: "Period ends", type: "date", required: true },
      {
        name: "scope",
        label: "Scope",
        type: "textarea",
        required: true,
        hint: "What is being audited and why.",
      },
    ],
  };
  return {
    title: "Audit and assurance",
    company: c,
    tab: "audit",
    body: html`${pageHeader("Audit and assurance", {
        sub: "Plan an engagement, file the work against it, and complete it when the file is ready.",
      })}
      <form
        class="filters"
        data-nav="${companyHref(c.id, "/audit")}"
        aria-label="Engagement status"
      >
        <div class="field">
          <label for="status">Show</label
          ><select id="status" name="status">
            ${[
              ["", "All"],
              ["PLANNING", "Planning"],
              ["FIELDWORK", "Fieldwork"],
              ["COMPLETE", "Complete"],
            ].map(
              ([v, t]) =>
                html`<option value="${v}" ${v === status ? html` selected` : ""}>${t}</option>`,
            )}
          </select>
        </div>
        <button class="btn" type="submit">Show</button>
      </form>
      ${table({
        caption: "Engagements",
        rows,
        emptyText: "No engagements yet. Plan one below.",
        columns: [
          {
            label: "Period",
            rowHeader: true,
            render: (e) =>
              html`<a href="${companyHref(c.id, "/audit/" + enc(e.id))}"
                >${date(e.period_start)} to ${date(e.period_end)}</a
              >`,
          },
          { label: "Type", render: (e) => label(e.type) },
          { label: "Scope", key: "scope" },
          { label: "Status", render: (e) => statusBadge(e.status) },
        ],
      })}
      ${panelForm({
        id: spec.id,
        title: spec.title,
        fields: spec.fields,
        currency: c.currency,
        submitText: "Plan engagement",
        open: !rows.length,
      })}`,
    mount(root) {
      mountForm(root, "#" + spec.id, spec.fields, c.currency, async (b) => {
        const r = await api.post(P, b);
        toast("Engagement planned.");
        ctx.nav(companyHref(c.id, "/audit/" + enc(r.id)));
      });
    },
  };
}

// ---- one engagement ---------------------------------------------------------------------------------------------------------------------
async function recommendations(api, c, findings) {
  return Promise.all(
    findings.map(async (f) => {
      const recs = (await api.get(`${base(c)}/audit/findings/${enc(f.id)}/recommendations`)).items;
      return {
        ...f,
        recs: await Promise.all(
          recs.map(async (r) => ({
            ...r,
            follow: await api.get(`${base(c)}/audit/recommendations/${enc(r.id)}/followups`),
          })),
        ),
      };
    }),
  );
}

export async function engagement(ctx) {
  const { api, company: c, params, me } = ctx,
    B = base(c),
    E = `${B}/audit/engagements/${enc(params.eid)}`,
    cur = c.currency;
  const items = (p) => api.get(`${E}/${p}`).then((r) => r.items);
  const [
    e,
    objectives,
    risks,
    mat,
    evidence,
    papers,
    rawFindings,
    ctests,
    stests,
    reviews,
    accounts,
  ] = await Promise.all([
    api.get(E),
    items("objectives"),
    items("risks"),
    api.get(`${E}/materiality`).catch(() => null),
    items("evidence"),
    items("working-papers"),
    items("findings"),
    items("control-tests"),
    items("substantive-tests"),
    items("trail-reviews"),
    api.listAll(`${B}/accounts`),
  ]);
  const findings = await recommendations(api, c, rawFindings);
  const ref = new Map(papers.map((p) => [p.id, p.ref])),
    done = e.status === "COMPLETE";
  const acct = accounts
    .filter((a) => a.active)
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  const allRecs = findings.flatMap((f) => f.recs.map((r) => ({ ...r, finding: f })));
  const bands = riskBands(risks);
  const sev = [
    ["LOW", "Low"],
    ["MEDIUM", "Medium"],
    ["HIGH", "High"],
    ["CRITICAL", "Critical"],
  ].map(([value, l]) => ({ value, label: l }));
  const prio = sev.slice(0, 3);

  // Each spec: a form, and what it sends. Money fields arrive as minor units, percentages are converted to basis points here.
  const specs = done
    ? []
    : [
        {
          id: "f-obj",
          title: "Add an objective",
          fields: [{ name: "description", label: "Objective", type: "text", required: true }],
          done: "Objective added.",
          call: (b) => api.post(`${E}/objectives`, b),
        },
        {
          id: "f-risk",
          title: "Assess a risk",
          done: "Risk assessed.",
          fields: [
            { name: "area", label: "Area", type: "text", required: true },
            {
              name: "category",
              label: "Category",
              type: "select",
              required: true,
              value: "FINANCIAL",
              options: ["FINANCIAL", "OPERATIONAL", "COMPLIANCE", "FRAUD"].map((v) => ({
                value: v,
                label: label(v),
              })),
            },
            scale("likelihood"),
            scale("impact"),
          ],
          call: (b) =>
            api.post(`${E}/risks`, {
              ...b,
              likelihood: Number(b.likelihood),
              impact: Number(b.impact),
            }),
        },
        {
          id: "f-fraud",
          title: "Fraud risk: pressure, opportunity, rationalisation",
          done: "Fraud risk assessed.",
          fields: [
            { name: "area", label: "Area", type: "text", required: true },
            scale("pressure"),
            scale("opportunity"),
            scale("rationalization"),
          ],
          call: (b) =>
            api.post(`${E}/fraud-risks`, {
              area: b.area,
              pressure: Number(b.pressure),
              opportunity: Number(b.opportunity),
              rationalization: Number(b.rationalization),
            }),
        },
        {
          id: "f-mat",
          title: mat ? "Recompute materiality" : "Compute materiality",
          done: "Materiality computed.",
          fields: [
            {
              name: "benchmark",
              label: "Benchmark taken from the ledger",
              type: "select",
              required: true,
              value: "REVENUE",
              options: [
                { value: "REVENUE", label: "Revenue" },
                { value: "NET_PROFIT", label: "Net profit" },
                { value: "TOTAL_ASSETS", label: "Total assets" },
              ],
            },
            {
              name: "percentage",
              label: "Percentage of the benchmark",
              type: "decimal",
              required: true,
              hint: "For example 1 for 1%.",
            },
            {
              name: "performance",
              label: "Performance materiality, per cent of materiality",
              type: "decimal",
              value: "75",
            },
            {
              name: "trivial",
              label: "Clearly trivial, per cent of materiality",
              type: "decimal",
              value: "5",
            },
          ],
          call: (b) =>
            api.post(`${E}/materiality`, {
              benchmark: b.benchmark,
              percentage_bp: pctToBp(b.percentage, "Percentage"),
              ...(b.performance !== undefined
                ? { performance_pct_bp: pctToBp(b.performance, "Performance materiality") }
                : {}),
              ...(b.trivial !== undefined
                ? { trivial_pct_bp: pctToBp(b.trivial, "Clearly trivial") }
                : {}),
            }),
        },
        {
          id: "f-evid",
          title: "Record evidence",
          done: "Evidence recorded.",
          fields: [
            { name: "description", label: "What was obtained", type: "text", required: true },
            { name: "source", label: "Source", type: "text", required: true },
            D,
          ],
          call: (b) => api.post(`${E}/evidence`, b),
        },
        {
          id: "f-sample",
          title: "Draw a sample",
          done: "Sample drawn.",
          fields: [
            {
              name: "account_code",
              label: "Account to sample",
              type: "lookup",
              required: true,
              options: acct,
              hint: "The population is every journal line posted to this account in the period.",
            },
            {
              name: "method",
              label: "Method",
              type: "select",
              required: true,
              value: "RANDOM",
              options: [
                { value: "RANDOM", label: "Random" },
                { value: "SYSTEMATIC", label: "Systematic (every nth)" },
              ],
            },
            { name: "sample_size", label: "Sample size", type: "number", required: true, min: 1 },
            { name: "seed", label: "Seed (optional, repeats the same sample)", type: "number" },
          ],
          call: (b) => api.post(`${E}/samples`, b),
          then: (r, root) => {
            const out = root.querySelector("#sample-out");
            out.innerHTML = html`<h2>
                Sample drawn: ${r.items.length} of ${r.population_size} lines
              </h2>
              ${table({
                caption: "Sample",
                rows: r.items,
                columns: [
                  { label: "Journal", key: "number", rowHeader: true },
                  { label: "Date", render: (x) => date(x.date) },
                  { label: "Amount", num: true, render: (x) => amount(x.amount_minor, cur) },
                ],
              })}`.toString();
            out.hidden = false;
          },
        },
        {
          id: "f-wp",
          title: "File a working paper",
          done: "Working paper filed.",
          fields: [
            {
              name: "ref",
              label: "Reference",
              type: "text",
              required: true,
              hint: "For example WP-1. Each reference is used once.",
            },
            { name: "title", label: "Title", type: "text", required: true },
            {
              name: "content",
              label: "What was done and concluded",
              type: "textarea",
              required: true,
            },
          ],
          call: (b) => api.post(`${E}/working-papers`, b),
        },
        {
          id: "f-find",
          title: "Record a finding",
          done: "Finding recorded.",
          fields: [
            { name: "description", label: "Finding", type: "textarea", required: true },
            {
              name: "severity",
              label: "Severity",
              type: "select",
              required: true,
              value: "MEDIUM",
              options: sev,
            },
            {
              name: "working_paper_ref",
              label: "Supported by working paper (optional)",
              type: "select",
              options: papers.map((p) => ({ value: p.ref, label: `${p.ref} ${p.title}` })),
            },
          ],
          call: (b) => api.post(`${E}/findings`, b),
        },
        ...(findings.length
          ? [
              {
                id: "f-rec",
                title: "Recommend a fix",
                done: "Recommendation added.",
                fields: [
                  {
                    name: "finding_id",
                    label: "Finding",
                    type: "select",
                    required: true,
                    options: findings.map((f) => ({
                      value: f.id,
                      label: `${f.severity}: ${String(f.description).slice(0, 60)}`,
                    })),
                  },
                  {
                    name: "recommendation",
                    label: "Recommendation",
                    type: "textarea",
                    required: true,
                  },
                  {
                    name: "priority",
                    label: "Priority",
                    type: "select",
                    required: true,
                    value: "MEDIUM",
                    options: prio,
                  },
                ],
                call: (b) =>
                  api.post(`${B}/audit/findings/${enc(b.finding_id)}/recommendations`, {
                    recommendation: b.recommendation,
                    priority: b.priority,
                  }),
              },
            ]
          : []),
        ...(allRecs.length
          ? [
              {
                id: "f-fu",
                title: "Follow up a recommendation",
                done: "Follow-up recorded.",
                fields: [
                  {
                    name: "recommendation_id",
                    label: "Recommendation",
                    type: "select",
                    required: true,
                    options: allRecs.map((r) => ({
                      value: r.id,
                      label: String(r.recommendation).slice(0, 70),
                    })),
                  },
                  {
                    name: "status",
                    label: "Status now",
                    type: "select",
                    required: true,
                    value: "IN_PROGRESS",
                    options: [
                      { value: "OPEN", label: "Open" },
                      { value: "IN_PROGRESS", label: "In progress" },
                      { value: "RESOLVED", label: "Resolved" },
                    ],
                  },
                  { name: "date", label: "Date", type: "date", required: true, value: "today" },
                  { name: "note", label: "Note", type: "text" },
                ],
                call: (b) =>
                  api.post(`${B}/audit/recommendations/${enc(b.recommendation_id)}/followups`, {
                    status: b.status,
                    date: b.date,
                    ...(b.note ? { note: b.note } : {}),
                  }),
              },
            ]
          : []),
        {
          id: "f-ct",
          title: "Test a control",
          done: "Control test recorded.",
          fields: [
            { name: "control_description", label: "Control tested", type: "text", required: true },
            { name: "sample_size", label: "Items tested", type: "number", required: true, min: 1 },
            {
              name: "exceptions_found",
              label: "Exceptions found",
              type: "number",
              required: true,
              min: 0,
            },
            {
              name: "tolerable",
              label: "Tolerable deviation rate, per cent",
              type: "decimal",
              required: true,
              hint: "The conclusion is worked out from the deviation rate; you do not choose it.",
            },
          ],
          call: (b) =>
            api.post(`${E}/control-tests`, {
              control_description: b.control_description,
              sample_size: b.sample_size,
              exceptions_found: b.exceptions_found ?? 0,
              tolerable_rate_bp: pctToBp(b.tolerable, "Tolerable rate"),
            }),
        },
        {
          id: "f-st",
          title: "Substantive test of a balance",
          done: "Substantive test recorded.",
          fields: [
            {
              name: "account_code",
              label: "Account",
              type: "lookup",
              required: true,
              options: acct,
            },
            {
              name: "tested_minor",
              label: "Balance you verified",
              type: "money",
              required: true,
              hint: "It is compared with the real ledger balance at the end of the period.",
            },
            {
              name: "tolerance_minor",
              label: "Tolerance (leave blank to use materiality)",
              type: "money",
            },
          ],
          call: (b) => api.post(`${E}/substantive-tests`, b),
        },
      ];

  const actions = [];
  if (e.status === "PLANNING")
    actions.push(html`<button class="btn" type="button" data-act="start">Start fieldwork</button>`);
  if (!done && can(me, "assurance.manage"))
    actions.push(
      html`<button class="btn btn-primary" type="button" data-act="close">
        Complete engagement
      </button>`,
    );
  const sect = (id, title, ...kids) =>
    html`<section class="panel" aria-labelledby="h-${id}">
      <h2 id="h-${id}">${title}</h2>
      ${kids}
    </section>`;
  const form = (id) => {
    const s = specs.find((x) => x.id === id);
    return s
      ? panelForm({ id, title: s.title, fields: s.fields, currency: cur, submitText: "Save" })
      : "";
  };

  return {
    title: "Audit engagement",
    company: c,
    tab: "audit",
    body: html`${pageHeader(
        `${label(e.type)} audit, ${date(e.period_start)} to ${date(e.period_end)}`,
        {
          sub: e.scope,
          actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/audit")}"
              >All engagements</a
            >${actions}`,
        },
      )}
      <p>Status: ${statusBadge(e.status)}</p>
      ${done
        ? notice("info", "This engagement is complete. Nothing more can be filed against it.")
        : ""}
      ${sect(
        "obj",
        "Objectives",
        table({
          caption: "Objectives",
          rows: objectives,
          emptyText: "No objectives yet.",
          columns: [{ label: "Objective", key: "description", rowHeader: true }],
        }),
        form("f-obj"),
      )}
      ${sect(
        "risk",
        "Risk",
        html`<p>${bands.HIGH} high, ${bands.MEDIUM} medium, ${bands.LOW} low.</p>`,
        table({
          caption: "Risks",
          rows: risks,
          emptyText: "No risks assessed yet.",
          columns: [
            { label: "Area", key: "area", rowHeader: true },
            { label: "Category", render: (r) => label(r.category) },
            {
              label: "Basis",
              render: (r) =>
                r.detail
                  ? `P${r.detail.pressure} O${r.detail.opportunity} R${r.detail.rationalization}`
                  : `L${r.likelihood} x I${r.impact}`,
            },
            { label: "Score", num: true, key: "score" },
            { label: "Level", render: (r) => tone(r.level) },
          ],
        }),
        form("f-risk"),
        form("f-fraud"),
      )}
      ${sect(
        "mat",
        "Materiality",
        mat
          ? html`<dl class="stats">
              ${stat(
                "Benchmark",
                `${label(mat.benchmark)} ${amount(mat.benchmark_value_minor, cur)}`,
              )}${stat("At", pct(mat.percentage_bp / 100, 2))}${stat(
                "Materiality",
                amount(mat.materiality_minor, cur),
              )}${stat(
                "Performance materiality",
                amount(mat.performance_materiality_minor, cur),
              )}${stat("Clearly trivial", amount(mat.trivial_threshold_minor, cur))}
            </dl>`
          : notice(
              "info",
              "Materiality has not been computed yet. Substantive tests use it as their tolerance.",
            ),
        form("f-mat"),
      )}
      ${sect(
        "evid",
        "Evidence",
        table({
          caption: "Evidence",
          rows: evidence,
          emptyText: "No evidence recorded yet.",
          columns: [
            { label: "Obtained", rowHeader: true, render: (x) => date(x.obtained_at) },
            { label: "What", key: "description" },
            { label: "Source", key: "source" },
          ],
        }),
        form("f-evid"),
      )}
      ${sect(
        "samp",
        "Sampling",
        html`<div id="sample-out" class="panel" aria-live="polite" hidden></div>`,
        form("f-sample"),
      )}
      ${sect(
        "wp",
        "Working papers",
        papers.length
          ? papers.map(
              (p) =>
                html`<details class="panel">
                  <summary><strong>${p.ref}</strong> ${p.title}</summary>
                  <p>${p.content}</p>
                </details>`,
            )
          : html`<p class="table-empty">
              No working papers yet. At least one is needed before the engagement can be completed.
            </p>`,
        form("f-wp"),
      )}
      ${sect(
        "find",
        "Findings and recommendations",
        findings.length
          ? findings.map(
              (f) =>
                html`<article class="panel">
                  <h3>${tone(f.severity)} ${f.description}</h3>
                  ${f.working_paper_id
                    ? html`<p class="hint">Working paper ${ref.get(f.working_paper_id) || ""}</p>`
                    : ""}
                  ${f.recs.length
                    ? html`<ul>
                        ${f.recs.map(
                          (r) =>
                            html`<li>
                              ${tone(r.priority)} ${r.recommendation}
                              (${tone(r.follow.current_status)}${r.follow.history.length
                                ? html`, last note
                                  ${date(r.follow.history[r.follow.history.length - 1].date)}`
                                : ""})
                            </li>`,
                        )}
                      </ul>`
                    : html`<p class="hint">No recommendation yet.</p>`}
                </article>`,
            )
          : html`<p class="table-empty">No findings yet.</p>`,
        form("f-find"),
        form("f-rec"),
        form("f-fu"),
      )}
      ${sect(
        "ct",
        "Control tests",
        table({
          caption: "Control tests",
          rows: ctests,
          emptyText: "No control tests yet.",
          columns: [
            { label: "Control", key: "control_description", rowHeader: true },
            { label: "Tested", num: true, key: "sample_size" },
            { label: "Exceptions", num: true, key: "exceptions_found" },
            { label: "Deviation", num: true, render: (t) => pct(t.deviation_rate_bp / 100, 2) },
            { label: "Tolerable", num: true, render: (t) => pct(t.tolerable_rate_bp / 100, 2) },
            { label: "Conclusion", render: (t) => tone(t.conclusion) },
          ],
        }),
        form("f-ct"),
      )}
      ${sect(
        "st",
        "Substantive tests",
        table({
          caption: "Substantive tests",
          rows: stests,
          emptyText: "No substantive tests yet.",
          columns: [
            { label: "Account", key: "account_code", rowHeader: true },
            { label: "Ledger", num: true, render: (t) => amount(t.recorded_minor, cur) },
            { label: "Verified", num: true, render: (t) => amount(t.tested_minor, cur) },
            { label: "Difference", num: true, render: (t) => amount(t.variance_minor, cur) },
            {
              label: "Within tolerance",
              render: (t) =>
                badge(t.within_tolerance ? "Yes" : "No", t.within_tolerance ? "good" : "bad"),
            },
          ],
        }),
        form("f-st"),
      )}
      ${sect(
        "trail",
        "Audit trail review",
        html`<p>
          Re-checks the tamper-evident audit log and the ledger's own integrity, and files the
          result.
        </p>`,
        table({
          caption: "Trail reviews",
          rows: reviews,
          emptyText: "No review run yet.",
          columns: [
            { label: "Run", rowHeader: true, render: (r) => date(r.created_at) },
            {
              label: "Audit log chain",
              render: (r) => (r.chain_ok ? "Intact" : `Broken: ${r.chain_detail || ""}`),
            },
            {
              label: "Ledger integrity",
              render: (r) =>
                r.integrity_ok ? "No issues" : `${(r.integrity_issues || []).length} issue(s)`,
            },
          ],
        }),
        done
          ? ""
          : html`<p>
              <button class="btn" type="button" data-act="trail">Run a review now</button>
            </p>`,
      )}`,
    mount(root) {
      for (const s of specs)
        mountForm(root, "#" + s.id, s.fields, cur, async (b) => {
          const r = await s.call(b);
          toast(s.done);
          if (s.then) s.then(r, root);
          else ctx.refresh();
        });
      wireActions(
        root,
        {
          start: async () => {
            await api.post(`${E}/start-fieldwork`, {});
            return "Fieldwork started.";
          },
          close: async () => {
            if (
              !(await confirmAction(
                "Complete this engagement? Nothing more can be filed against it afterwards.",
                { confirmText: "Complete engagement", danger: false },
              ))
            )
              return false;
            await api.post(`${E}/close`, {});
            return "Engagement complete.";
          },
          trail: async () => {
            const r = await api.post(`${E}/trail-reviews`, {});
            return r.chain_ok && r.integrity_ok
              ? "Review filed: no problems found."
              : "Review filed: problems were found. See the table.";
          },
        },
        { onDone: ctx.refresh },
      );
    },
  };
}
