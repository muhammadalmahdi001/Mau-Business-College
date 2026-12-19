// Batch 40: analytics and dashboards (FE-DASH-06/07/08, FE-ANL-01/02/03, FE-ACC-14). Staff read these; every figure comes from the server.
//   /analytics                    evidence, assessment, coverage, attachment, scenarios and simulation performance; links to the pages below
//   /analytics/cohorts/:id        one cohort: workload, quality and the student-by-competency heatmap
//   /analytics/programmes/:id     one programme: competent rate by competency
//   /analytics/quality            consistency between assessors, assessor workload, coverage gaps (audit readiness)
//   /c/:cid/charts                revenue, expenses and profit by month for one company, drawn as inline SVG (no library)
// The chart and heat helpers are pure (data in, markup out) so the Node tests can check them without a browser.
import { html, raw, token } from "./html.js";
import { pageHeader, table, notice, stat, amount, field, dateRange, badge } from "./components.js";
import { label, money, pct, date, yearStart, yearEnd, isIsoDate } from "./format.js";
import { companyHref } from "./layout.js";

const enc = encodeURIComponent;
const dl = (items) => html`<dl class="stats">${items.map(([n, v, h]) => stat(n, v, h))}</dl>`;
const num = (v, d = 1) =>
  v === null || v === undefined ? "none yet" : String(Math.round(Number(v) * 10 ** d) / 10 ** d);
const rate = (v) => (v === null || v === undefined ? "none yet" : pct(v));
const short = (id) => String(id || "").slice(0, 8);

// ---- pure helpers ---------------------------------------------------------------------------------------------------------------------------
// Horizontal bars for a count distribution { key: count }. The number is always written, so the bar is never the only carrier of the figure.
export function barRows(counts, { caption = "Distribution" } = {}) {
  const rows = Object.entries(counts || {});
  if (!rows.length) return html`<p class="table-empty">Nothing recorded yet.</p>`;
  const max = Math.max(...rows.map(([, n]) => Number(n) || 0), 1);
  return html`<ul class="bars" aria-label="${caption}">
    ${rows.map(
      ([k, n]) =>
        html`<li class="bar-row">
          <span>${label(k)}</span
          ><meter
            class="bar"
            min="0"
            max="${max}"
            value="${Number(n) || 0}"
            aria-label="${label(k)}"
          >
            ${n}</meter
          ><span class="num">${n}</span>
        </li>`,
    )}
  </ul>`;
}

// Heatmap cell: the word is always shown, colour is only a second signal.
export const HEAT = {
  COMPETENT: ["Competent", "good"],
  NOT_YET: ["Not yet", "bad"],
  IN_PROGRESS: ["In progress", "warn"],
  NONE: ["None", "muted"],
};
export function heatCell(status) {
  const [text, tone] = HEAT[status] || HEAT.NONE;
  return html`<span class="heat heat-${token(tone)}">${text}</span>`;
}

// Grouped columns (revenue, expenses) with a dot for net profit, one group per month. Money is in minor units; the baseline is zero.
export function monthlyChart(months, currency = "KES") {
  if (!months || !months.length) return html`<p class="table-empty">No months to draw.</p>`;
  const W = 640,
    H = 260,
    L = 64,
    R = 12,
    T = 14,
    B = 34;
  const vals = months.flatMap((m) => [m.revenue_minor, m.expenses_minor, m.net_profit_minor]);
  const hi = Math.max(0, ...vals),
    lo = Math.min(0, ...vals),
    span = hi - lo || 1;
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / span),
    x0 = y(0);
  const gw = (W - L - R) / months.length,
    bw = Math.max(4, Math.min(28, gw / 3));
  const bar = (v, cx, cls) => {
    const t = y(Math.max(v, 0)),
      h = Math.abs(y(v) - x0);
    return `<rect class="${cls}" x="${cx.toFixed(1)}" y="${t.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, v ? 1 : 0).toFixed(1)}"/>`;
  };
  const ticks = [hi, (hi + lo) / 2, lo]
    .map(
      (v) =>
        `<text class="tick" x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(money(Math.round(v), currency))}</text><line class="grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`,
    )
    .join("");
  const groups = months
    .map((m, i) => {
      const gx = L + gw * i + (gw - 2 * bw) / 2;
      return (
        `${bar(m.revenue_minor, gx, "col-rev")}${bar(m.expenses_minor, gx + bw, "col-exp")}<circle class="dot-net" cx="${(gx + bw).toFixed(1)}" cy="${y(m.net_profit_minor).toFixed(1)}" r="3.5"/>` +
        `<text class="tick" x="${(gx + bw).toFixed(1)}" y="${H - 14}" text-anchor="middle">${esc(m.month.slice(2))}</text>`
      );
    })
    .join("");
  const summary = `Revenue, expenses and net profit for ${months.length} months, from ${months[0].month} to ${months[months.length - 1].month}. The table below has every figure.`;
  return html`<figure class="chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${summary}" focusable="false">
      ${raw(ticks)}
      <line class="axis" x1="${L}" x2="${W - R}" y1="${x0.toFixed(1)}" y2="${x0.toFixed(1)}" />
      ${raw(groups)}
    </svg>
    <figcaption class="hint">
      <span class="key key-rev"></span> Revenue <span class="key key-exp"></span> Expenses
      <span class="key key-net"></span> Net profit
    </figcaption>
  </figure>`;
}
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

// ---- /analytics -----------------------------------------------------------------------------------------------------------------------------
export async function overview(ctx) {
  const { api } = ctx;
  const [ev, as, cov, att, sc, sim, cohorts, programmes] = await Promise.all([
    api.get("/analytics/evidence"),
    api.get("/analytics/assessments"),
    api.get("/analytics/coverage"),
    api.get("/analytics/attachment"),
    api.get("/analytics/scenarios"),
    api.get("/analytics/simulation-performance"),
    api
      .get("/cohorts")
      .then((r) => r.items)
      .catch(() => []),
    api
      .get("/programmes")
      .then((r) => r.items)
      .catch(() => []),
  ]);
  const p = att.placements || {},
    a = att.attendance || {},
    lg = att.logbooks || {},
    tk = att.tasks || {},
    inc = att.incidents || {},
    fb = att.employer_feedback || {};
  return {
    title: "Analytics",
    nav: "analytics",
    body: html`${pageHeader("Analytics", {
        sub: "Read-only figures for your institution. They are worked out when you open the page.",
      })}
      <section class="panel" aria-labelledby="h-go">
        <h2 id="h-go">Dashboards</h2>
        <ul class="plain">
          <li>
            <a href="#/analytics/quality"
              >Assessment quality: consistency, assessor workload, coverage gaps</a
            >
          </li>
          ${programmes.map(
            (x) =>
              html`<li>
                <a href="#/analytics/programmes/${enc(x.id)}">Programme ${x.code}: ${x.name}</a>
              </li>`,
          )}
          ${cohorts.map(
            (x) =>
              html`<li>
                <a href="#/analytics/cohorts/${enc(x.id)}"
                  >Cohort ${x.name}: workload and heatmap</a
                >
              </li>`,
          )}
        </ul>
      </section>
      <section class="panel" aria-labelledby="h-ev">
        <h2 id="h-ev">Evidence</h2>
        ${dl([
          ["Items of evidence", String(ev.total)],
          ["Competencies with evidence", String(ev.competencies_with_evidence)],
          ["Average versions", num(ev.avg_versions, 2)],
        ])}
        <h3>By source</h3>
        ${barRows(ev.by_source_type, { caption: "Evidence by source" })}
      </section>
      <section class="panel" aria-labelledby="h-as">
        <h2 id="h-as">Assessment</h2>
        ${dl([
          ["Decisions", String(as.decisions)],
          ["Competent", String(as.competent)],
          ["Not yet competent", String(as.not_yet_competent)],
          ["Competent rate", rate(as.competent_rate_pct)],
          ["Attempts to competence", num(as.avg_attempts_to_competence, 2), "average"],
        ])}
        <h3>Attempts by status</h3>
        ${barRows(as.attempts_by_status, { caption: "Attempts by status" })}
      </section>
      <section class="panel" aria-labelledby="h-cv">
        <h2 id="h-cv">Coverage</h2>
        <p>
          ${cov.fully_covered} of ${cov.total} competencies have a rubric, evidence and a competent
          decision.
        </p>
        ${table({
          caption: "Competencies with gaps",
          rows: cov.competencies.filter((c) => c.gaps.length),
          emptyText: "Every competency is fully covered.",
          columns: [
            { label: "Competency", rowHeader: true, render: (c) => `${c.code} ${c.title}` },
            {
              label: "Missing",
              render: (c) => c.gaps.map((g) => label(g.replace(/^has_/, "no "))).join(", "),
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-at">
        <h2 id="h-at">Attachment</h2>
        ${dl([
          ["Placements", String(p.total ?? 0)],
          ["Completion rate", rate(p.completion_rate_pct)],
          ["Hours logged", String(a.total_hours ?? 0)],
          ["Hours verified", rate(a.verified_pct)],
          ["Logbook entries signed off", rate(lg.signed_off_pct)],
          ["Tasks verified", rate(tk.verified_pct_of_decided)],
          ["Open incidents", String(inc.open ?? 0)],
          ["Employer rating", num(fb.avg_rating, 2), `${fb.n ?? 0} responses`],
        ])}
      </section>
      <section class="panel" aria-labelledby="h-sc">
        <h2 id="h-sc">Scenarios and simulation</h2>
        ${dl([
          ["Scenarios", String(sc.templates?.total ?? 0)],
          ["Runs", String(sc.runs?.total ?? 0)],
          ["Students who ran one", String(sc.runs?.students ?? 0)],
          ["Completed runs", String(sim.completed_runs)],
          ["Mean score", num(sim.score?.mean), `median ${num(sim.score?.median)}`],
        ])}
        ${table({
          caption: "Scenario performance",
          rows: sc.per_template,
          emptyText: "No published scenario yet.",
          columns: [
            { label: "Scenario", rowHeader: true, render: (t) => `${t.title} (v${t.version})` },
            { label: "Runs", num: true, key: "runs" },
            { label: "Completed", num: true, key: "completed" },
            { label: "Completion", num: true, render: (t) => rate(t.completion_rate_pct) },
            { label: "Average score", num: true, render: (t) => num(t.avg_score) },
            { label: "Late-stage choices", num: true, render: (t) => rate(t.late_stage_pct) },
          ],
        })}
        ${sc.never_run_published.length
          ? notice(
              "info",
              `${sc.never_run_published.length} published scenario(s) have never been run.`,
            )
          : ""}
        <h3>Score by difficulty</h3>
        ${table({
          caption: "Score by difficulty",
          rows: Object.entries(sim.by_difficulty || {}).map(([k, v]) => ({ k, ...v })),
          columns: [
            { label: "Difficulty", rowHeader: true, render: (r) => label(r.k) },
            { label: "Runs", num: true, key: "n" },
            { label: "Lowest", num: true, render: (r) => num(r.min) },
            { label: "Median", num: true, render: (r) => num(r.median) },
            { label: "Mean", num: true, render: (r) => num(r.mean) },
            { label: "Highest", num: true, render: (r) => num(r.max) },
          ],
        })}
        <h3>Ranked students</h3>
        ${table({
          caption: "Students ranked by average score",
          rows: sim.students_ranked,
          emptyText: "No completed runs yet.",
          columns: [
            { label: "Student", rowHeader: true, render: (r) => short(r.student_id) },
            { label: "Runs", num: true, key: "runs" },
            { label: "Best", num: true, render: (r) => num(r.best) },
            { label: "Average", num: true, render: (r) => num(r.avg) },
            { label: "Percentile", num: true, render: (r) => num(r.percentile, 0) },
          ],
        })}
        <p class="hint">
          Retried runs: ${sim.improvement?.retried_runs ?? 0}, of which
          ${sim.improvement?.improved ?? 0} improved.
        </p>
      </section>`,
  };
}

// ---- /analytics/cohorts/:id -----------------------------------------------------------------------------------------------------------------
export async function cohort(ctx) {
  const { api, params } = ctx,
    id = params.id;
  const [co, heat, trainers, students] = await Promise.all([
    api.get(`/analytics/cohorts/${enc(id)}`),
    api.get(`/analytics/cohorts/${enc(id)}/heatmap`),
    api.get("/analytics/trainers"),
    api
      .get("/students", { cohort_id: id, limit: 500 })
      .then((r) => r.items)
      .catch(() => []),
  ]);
  const names = new Map(students.map((s) => [s.id, s.name]));
  const mine = (cohorts) => cohorts; // the trainer table lists every cohort so a trainer can compare their own with the others
  return {
    title: "Cohort analytics",
    nav: "analytics",
    body: html`${pageHeader("Cohort analytics", {
        actions: html`<a class="btn btn-quiet" href="#/analytics">All analytics</a>`,
      })}
      ${dl([
        ["Students", String(co.members)],
        ["Decisions", String(co.decisions)],
        ["Competent rate", rate(co.competent_rate_pct)],
        ["Competencies per student", num(co.avg_competencies_per_student, 2), "average achieved"],
      ])}
      <section class="panel" aria-labelledby="h-hm">
        <h2 id="h-hm">Competency heatmap</h2>
        <p class="hint">Each cell is the best result so far for that student and competency.</p>
        ${heat.students.length
          ? table({
              caption: "Students by competency",
              rows: heat.students,
              columns: [
                {
                  label: "Student",
                  rowHeader: true,
                  render: (r) => names.get(r.student_id) || short(r.student_id),
                },
                ...heat.competencies.map((code) => ({
                  label: code,
                  render: (r) => heatCell(r.cells[code]),
                })),
              ],
            })
          : html`<p class="table-empty">This cohort has no students yet.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-wl">
        <h2 id="h-wl">Workload and quality by cohort</h2>
        ${table({
          caption: "Cohorts",
          rows: mine(trainers.cohorts),
          emptyText: "No cohorts.",
          columns: [
            { label: "Cohort", rowHeader: true, key: "cohort" },
            { label: "Students", num: true, key: "students" },
            { label: "Attempts", num: true, key: "attempts" },
            { label: "Decided", num: true, key: "decided" },
            { label: "Pending", num: true, key: "pending" },
            { label: "Competent rate", num: true, render: (r) => rate(r.competent_rate_pct) },
            { label: "Review days", num: true, render: (r) => num(r.avg_turnaround_days, 2) },
            { label: "Oldest pending (days)", num: true, key: "oldest_pending_days" },
          ],
        })}
        <p class="hint">
          ${trainers.total_pending} attempt(s) are waiting for a decision across all cohorts.
        </p>
      </section>`,
  };
}

// ---- /analytics/programmes/:id --------------------------------------------------------------------------------------------------------------
export async function programme(ctx) {
  const { api, params } = ctx,
    id = params.id;
  const [pd, cov] = await Promise.all([
    api.get(`/analytics/programmes/${enc(id)}`),
    api.get("/analytics/coverage", { programme_id: id }),
  ]);
  const gaps = new Map(cov.competencies.map((c) => [c.code, c.gaps]));
  return {
    title: `Programme ${pd.programme}`,
    nav: "analytics",
    body: html`${pageHeader(`Programme ${pd.programme}`, {
        actions: html`<a class="btn btn-quiet" href="#/analytics">All analytics</a>`,
      })}
      ${dl([
        ["Students enrolled", String(pd.students_enrolled)],
        ["Units", String(pd.units)],
        ["Competencies", String(pd.competencies.length)],
        ["Fully covered", `${cov.fully_covered} of ${cov.total}`],
      ])}
      <section class="panel" aria-labelledby="h-cr">
        <h2 id="h-cr">Competencies</h2>
        ${table({
          caption: "Competent rate by competency",
          rows: pd.competencies,
          emptyText: "This programme has no competencies.",
          columns: [
            { label: "Competency", rowHeader: true, render: (c) => `${c.code} ${c.title}` },
            { label: "Decisions", num: true, key: "decisions" },
            { label: "Competent", num: true, key: "competent" },
            { label: "Rate", num: true, render: (c) => rate(c.competent_rate_pct) },
            {
              label: "Gaps",
              render: (c) =>
                (gaps.get(c.code) || []).length
                  ? gaps
                      .get(c.code)
                      .map((g) => label(g.replace(/^has_/, "no ")))
                      .join(", ")
                  : badge("Covered", "good"),
            },
          ],
        })}
      </section>`,
  };
}

// ---- /analytics/quality ---------------------------------------------------------------------------------------------------------------------
export async function quality(ctx) {
  const { api, query } = ctx,
    spread = /^\d+$/.test(query.spread || "") ? query.spread : "30";
  const [cons, asr, cov, users] = await Promise.all([
    api.get("/analytics/consistency", { spread_pct: spread }),
    api.get("/analytics/assessors"),
    api.get("/analytics/coverage"),
    api
      .get("/users", { limit: 500 })
      .then((r) => r.items)
      .catch(() => []),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const who = (id) => names.get(id) || short(id);
  const compNames = new Map(cov.competencies.map((c) => [c.id, `${c.code} ${c.title}`]));
  const flagged = cons.items.filter((x) => x.flagged);
  const ready = cov.total ? Math.round((100 * cov.fully_covered) / cov.total) : null;
  return {
    title: "Assessment quality",
    nav: "analytics",
    body: html`${pageHeader("Assessment quality", {
        sub: "Are assessors judging alike, and is every competency ready to be audited?",
        actions: html`<a class="btn btn-quiet" href="#/analytics">All analytics</a>`,
      })}
      ${dl([
        [
          "Audit readiness",
          ready === null ? "none yet" : `${ready}%`,
          `${cov.fully_covered} of ${cov.total} competencies fully covered`,
        ],
        ["Assessors who decided", String(asr.items.length)],
        ["Inconsistent competencies", String(flagged.length), `spread of ${spread} points or more`],
      ])}
      <section class="panel" aria-labelledby="h-cs">
        <h2 id="h-cs">Consistency between assessors</h2>
        <form class="inline-form" data-nav="#/analytics/quality" aria-label="Spread">
          ${field({
            id: "f-spread",
            name: "spread",
            label: "Flag a spread of at least (points)",
            type: "number",
            value: spread,
            attrs: ' inputmode="numeric" min="1" max="100" step="1"',
          })}<button class="btn" type="submit">Show</button>
        </form>
        ${table({
          caption: "Competencies judged by two or more assessors",
          rows: cons.items,
          emptyText: "No competency has been decided by two assessors yet.",
          columns: [
            {
              label: "Competency",
              rowHeader: true,
              render: (x) => compNames.get(x.competency_id) || short(x.competency_id),
            },
            { label: "Spread", num: true, render: (x) => `${x.spread_pct} points` },
            {
              label: "Competent rate by assessor",
              render: (x) =>
                Object.entries(x.assessor_rates_pct)
                  .map(([a, r]) => `${who(a)} ${pct(r, 0)}`)
                  .join("; "),
            },
            {
              label: "Status",
              render: (x) => (x.flagged ? badge("Inconsistent", "bad") : badge("In line", "good")),
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-ap">
        <h2 id="h-ap">Assessor workload</h2>
        ${table({
          caption: "Decisions per assessor",
          rows: asr.items,
          emptyText: "No decisions yet.",
          columns: [
            { label: "Assessor", rowHeader: true, render: (x) => who(x.assessor_id) },
            { label: "Decisions", num: true, key: "decisions" },
            { label: "Competent rate", num: true, render: (x) => rate(x.competent_rate_pct) },
            {
              label: "Average turnaround (hours)",
              num: true,
              render: (x) => num(x.avg_turnaround_hours, 2),
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-cg">
        <h2 id="h-cg">Coverage gaps</h2>
        ${table({
          caption: "Competencies that are not audit-ready",
          rows: cov.competencies.filter((c) => c.gaps.length),
          emptyText: "Every competency has a rubric, evidence and a competent decision.",
          columns: [
            { label: "Competency", rowHeader: true, render: (c) => `${c.code} ${c.title}` },
            {
              label: "Missing",
              render: (c) => c.gaps.map((g) => label(g.replace(/^has_/, "no "))).join(", "),
            },
          ],
        })}
        <p class="hint">
          To draw a sample for a second look, or to see moderation, appeals and re-assessments, open
          <a href="#/quality">Assessment quality: sampling and registers</a>.
        </p>
      </section>`,
  };
}

// ---- /c/:cid/charts -------------------------------------------------------------------------------------------------------------------------
export async function charts(ctx) {
  const { api, company: c, query } = ctx;
  const from = isIsoDate(query.from) ? query.from : yearStart(),
    to = isIsoDate(query.to) ? query.to : yearEnd();
  let tr = null,
    problem = null;
  try {
    tr = await api.get(`/companies/${enc(c.id)}/analytics/trend`, { from_date: from, to_date: to });
  } catch (e) {
    if (e.status === 422) problem = e.detail;
    else throw e;
  }
  return {
    title: "Monthly charts",
    company: c,
    tab: "charts",
    body: html`${pageHeader("Monthly charts", {
      sub: `${date(from)} to ${date(to)}. Revenue, expenses and net profit by month, from the ledger.`,
    })}
    ${dateRange({ action: companyHref(c.id, "/charts"), from, to })}
    ${problem
      ? notice("error", problem)
      : html` <section class="panel" aria-labelledby="h-ch">
          <h2 id="h-ch">Trend: ${label(tr.direction)}</h2>
          ${monthlyChart(tr.months, c.currency)}
          ${table({
            caption: "Figures behind the chart",
            rows: tr.months,
            columns: [
              { label: "Month", rowHeader: true, key: "month" },
              { label: "Revenue", num: true, render: (m) => amount(m.revenue_minor, c.currency) },
              { label: "Expenses", num: true, render: (m) => amount(m.expenses_minor, c.currency) },
              {
                label: "Net profit",
                num: true,
                render: (m) => amount(m.net_profit_minor, c.currency),
              },
              {
                label: "Revenue change",
                num: true,
                render: (m) => (m.revenue_change_pct === null ? "" : pct(m.revenue_change_pct)),
              },
            ],
          })}
        </section>`}`,
  };
}
