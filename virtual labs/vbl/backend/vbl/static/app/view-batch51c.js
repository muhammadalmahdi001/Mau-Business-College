// Batch 51 (part 3): the remaining batch 40-50 routes that had no screen.
//   /c/:cid/ledger-tools   opening balances, scheduled reversals, adjustment preview, financial-data export, journal source document, parent company, company template
//   /scenarios/tools       overdue runs, a seeded random run, a new revision of a template, how hard a template really is
//   /trainer-dashboard     review queue, competent rate and students at risk
//   /library/catalogue     import a catalogue CSV; edit a unit's reading list
//   /admin/platform-tools  platform administrators: scenario usage, dead-lettered portal events, webhook delivery, storage quota
//   attempt notes          a panel on the assessor's decide screen: notes against a criterion, and taking an attempt into review
import { html, raw, esc } from "./html.js";
import { pageHeader, table, notice, stat, badge, empty, can, field } from "./components.js";
import { toast, confirmAction, askText, onSubmit, saveBlob } from "./dom.js";
import { label, date, dateTime, today, isIsoDate, toMinor, money } from "./format.js";
import { wireActions } from "./forms.js";
import { lookupField, wireLookups } from "./inputs.js";
import { parseCorrectionLines } from "./helpers44.js";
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
const result = (id) => html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const show = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus?.();
  }
};
const adminBack = html`<a class="btn btn-quiet" href="#/admin/system">System administration</a>`;
const staffOnly = (me) => {
  if (!["institution_admin", "trainer", "assessor"].includes(me.role) && !can(me, "*"))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
};
const linesNote = "One line each: account code, D or C, amount. For example 1010, D, 5000.00.";

// ============================================================================================ ledger tools
export async function ledgerTools(ctx) {
  const { api, company: c, me } = ctx,
    P = `/companies/${enc(c.id)}`,
    cur = c.currency;
  const [opening, revs, companies, templates] = await Promise.all([
    api.get(`${P}/opening-balances`).catch(() => null),
    api.get(`${P}/scheduled-reversals`, { limit: 100 }).catch(() => null),
    api.get("/companies", { limit: 200 }).catch(() => null),
    api
      .get("/institution-records", { kind: "company_template", status: "ACTIVE", limit: 100 })
      .catch(() => null),
  ]);
  const revRows = asItems(revs),
    others = asItems(companies).filter((k) => k.id !== c.id),
    tpls = asItems(templates);
  const posted = opening && (opening.journal_id || opening.id || (opening.lines || []).length);
  return {
    title: "Ledger tools",
    company: c,
    tab: "ledgertools",
    body: html`${pageHeader("Ledger tools", {
        sub: "Preview an adjustment, plan a reversal, export your books, and set the company up.",
      })}
      <section class="panel" aria-labelledby="h-op">
        <h2 id="h-op">Opening balances</h2>
        ${posted
          ? html`${notice(
              "info",
              "Opening balances are posted. They are the first entry and cannot be posted again.",
            )}${renderData(opening)}`
          : html` <p class="hint">
                Post the balances the company starts with. It must be the very first entry in the
                books and the debits must equal the credits.
              </p>
              <form id="f-open" class="stack" novalidate>
                ${field({
                  id: "op-date",
                  name: "as_of_date",
                  label: "Balances as at",
                  type: "date",
                  required: true,
                })}
                ${field({
                  id: "op-lines",
                  name: "lines",
                  label: "Lines",
                  type: "textarea",
                  required: true,
                  hint: linesNote,
                })}
                <div class="actions">
                  <button class="btn btn-primary" type="submit">Post opening balances</button>
                </div>
              </form>`}
      </section>
      <section class="panel" aria-labelledby="h-sim">
        <h2 id="h-sim">Preview an adjustment</h2>
        <p class="hint">
          See what an adjustment would do to each account and to profit, without posting anything.
        </p>
        <form id="f-sim" class="stack" novalidate>
          ${field({
            id: "sim-at",
            name: "as_at",
            label: "As at",
            type: "date",
            value: today(),
            required: true,
          })}${field({
            id: "sim-lines",
            name: "lines",
            label: "Lines",
            type: "textarea",
            required: true,
            hint: linesNote,
          })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Show the effect</button>
          </div>
        </form>
        ${result("sim-out")}
      </section>
      <section class="panel" aria-labelledby="h-rev">
        <h2 id="h-rev">Scheduled reversals</h2>
        ${table({
          caption: "Scheduled reversals",
          rows: revRows,
          emptyText: "Nothing is scheduled.",
          columns: [
            { label: "Reverse on", rowHeader: true, render: (r) => date(r.reverse_date) },
            {
              label: "Journal",
              render: (r) =>
                html`<a href="#/c/${c.id}/journals/${r.journal_id}"
                  >${String(r.journal_id || "").slice(0, 8)}</a
                >`,
            },
            { label: "Reason", key: "reason" },
            {
              label: "State",
              render: (r) =>
                badge(
                  r.status,
                  r.status === "PENDING"
                    ? "warn"
                    : r.status === "DONE" || r.status === "EXECUTED"
                      ? "good"
                      : "muted",
                ),
            },
            {
              label: "Change",
              render: (r) =>
                r.status === "PENDING"
                  ? btn(
                      html`Cancel${SR("scheduled reversal")}`,
                      "rv-cancel",
                      { id: r.id },
                      "btn btn-quiet",
                    )
                  : "",
            },
          ],
        })}
        <form id="f-sched" class="stack" novalidate>
          <h3>Schedule a reversal</h3>
          ${field({
            id: "sc-j",
            name: "journal_id",
            label: "Journal id",
            required: true,
            hint: "Open a posted journal; its id is the last part of the address.",
          })}
          ${field({
            id: "sc-d",
            name: "reverse_date",
            label: "Reverse on",
            type: "date",
            required: true,
          })}${field({ id: "sc-r", name: "reason", label: "Reason", required: true })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Schedule it</button>
          </div>
        </form>
        <form id="f-exec" class="inline-form" novalidate>
          ${field({
            id: "ex-d",
            name: "as_of_date",
            label: "Run every reversal due on",
            type: "date",
            value: today(),
            required: true,
          })}<button class="btn" type="submit">Run due reversals</button>
        </form>
        ${result("exec-out")}
      </section>
      <section class="panel" aria-labelledby="h-exp">
        <h2 id="h-exp">Export financial data</h2>
        <p class="hint">
          Journals and balances for a period, as a file. Each export is recorded in the audit trail.
        </p>
        <form id="f-exp" class="inline-form" novalidate>
          ${field({
            id: "ex-from",
            name: "from_date",
            label: "From",
            type: "date",
            required: true,
          })}${field({
            id: "ex-to",
            name: "to_date",
            label: "To",
            type: "date",
            value: today(),
            required: true,
          })}
          <div class="field">
            <label for="ex-fmt">Format</label
            ><select id="ex-fmt" name="format">
              ${h.exportFormats.map(([v, t]) => html`<option value="${v}">${t}</option>`)}
            </select>
          </div>
          <button class="btn btn-primary" type="submit">Download</button>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-src">
        <h2 id="h-src">A journal's source document</h2>
        <form id="f-src" class="inline-form" novalidate>
          ${field({ id: "src-j", name: "journal_id", label: "Journal id", required: true })}<button
            class="btn"
            type="submit"
          >
            Show the document
          </button>
        </form>
        ${result("src-out")}
      </section>
      <section class="panel" aria-labelledby="h-set">
        <h2 id="h-set">Set the company up</h2>
        ${can(me, "company.manage")
          ? html`<form id="f-parent" class="inline-form" novalidate>
              <div class="field">
                <label for="par">Parent company</label
                ><select id="par" name="parent_company_id">
                  <option value="">None: detach from any parent</option>
                  ${others.map((k) => html`<option value="${k.id}">${k.name}</option>`)}
                </select>
                <p class="hint">
                  Putting this company under another makes it a subsidiary in the other's roll-up.
                </p>
              </div>
              <button class="btn" type="submit">Save</button>
            </form>`
          : html`<p class="hint">
              Only a trainer or administrator can put this company under another.
            </p>`}
        ${tpls.length
          ? html`<form id="f-tpl" class="inline-form" novalidate>
              <div class="field">
                <label for="tpl">Company template</label
                ><select id="tpl" name="template_id" required>
                  <option value="">Choose a template</option>
                  ${tpls.map(
                    (t) =>
                      html`<option value="${t.id}">
                        ${t.data?.name || t.data?.title || t.id.slice(0, 8)}
                      </option>`,
                  )}
                </select>
                <p class="hint">
                  Adds the template's departments, products and customers. Apply it to an empty
                  company: it adds, it does not merge.
                </p>
              </div>
              <button class="btn" type="submit">Apply it</button>
            </form>`
          : ""}
      </section>`,
    mount(root) {
      const lines = (text) => parseCorrectionLines(text, cur);
      onSubmit(root, "#f-open", async (d) => {
        if (!isIsoDate(d.as_of_date)) throw new Error("Choose a real date.");
        await api.post(`${P}/opening-balances`, {
          as_of_date: d.as_of_date,
          lines: lines(d.lines),
        });
        toast("Opening balances posted.");
        ctx.refresh();
      });
      onSubmit(root, "#f-sim", async (d) => {
        if (!isIsoDate(d.as_at)) throw new Error("Choose a real date.");
        const r = await api.post(`${P}/adjustments/simulate`, {
          lines: lines(d.lines),
          as_at: d.as_at,
        });
        show(
          root,
          "sim-out",
          html`${table({
              caption: "Effect on each account",
              rows: r.lines || [],
              columns: [
                { label: "Account", rowHeader: true, render: (x) => `${x.account} ${x.name}` },
                { label: "Now", num: true, render: (x) => money(x.current_balance_minor, cur) },
                { label: "Change", num: true, render: (x) => money(x.delta_minor, cur) },
                { label: "After", num: true, render: (x) => money(x.projected_balance_minor, cur) },
              ],
            })}
            <p>
              Net profit would change by <strong>${money(r.net_profit_impact_minor, cur)}</strong>.
              Nothing has been posted.
            </p>`,
        );
      });
      wireActions(
        root,
        {
          "rv-cancel": async (d) => {
            const r = await askText("Cancel this scheduled reversal", {
              label: "Reason",
              danger: true,
              confirmText: "Cancel it",
              check: (t) => h.reasonProblem(t),
            });
            if (r === null) return false;
            await api.post(`${P}/scheduled-reversals/${enc(d.id)}/cancel`, { reason: r });
            return "Cancelled.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      onSubmit(root, "#f-sched", async (d) => {
        if (!isIsoDate(d.reverse_date)) throw new Error("Choose a real date.");
        const p = h.reasonProblem(d.reason);
        if (p) throw new Error(p);
        await api.post(`${P}/journals/${enc(d.journal_id.trim())}/schedule-reversal`, {
          reverse_date: d.reverse_date,
          reason: d.reason.trim(),
        });
        toast("Scheduled.");
        ctx.refresh();
      });
      onSubmit(root, "#f-exec", async (d) => {
        if (!isIsoDate(d.as_of_date)) throw new Error("Choose a real date.");
        const r = await api.post(`${P}/scheduled-reversals/execute`, { as_of_date: d.as_of_date });
        show(root, "exec-out", html`${notice("info", "Due reversals were run.")}${renderData(r)}`);
      });
      onSubmit(root, "#f-exp", async (d) => {
        if (!isIsoDate(d.from_date) || !isIsoDate(d.to_date)) throw new Error("Choose real dates.");
        if (d.from_date > d.to_date) throw new Error("From must not be after To.");
        const q = { from_date: d.from_date, to_date: d.to_date, format: d.format };
        if (d.format === "csv")
          saveBlob(
            new Blob([await api.text(`${P}/export/financial-data`, q)], { type: "text/csv" }),
            `financial-data-${d.from_date}-to-${d.to_date}.csv`,
          );
        else
          saveBlob(
            new Blob([JSON.stringify(await api.get(`${P}/export/financial-data`, q), null, 2)], {
              type: "application/json",
            }),
            `financial-data-${d.from_date}-to-${d.to_date}.json`,
          );
        toast("Export downloaded.");
      });
      onSubmit(root, "#f-src", async (d) => {
        const r = await api.get(`${P}/journals/${enc(d.journal_id.trim())}/source-document`);
        show(
          root,
          "src-out",
          r ? renderData(r) : notice("info", "This journal has no source document."),
        );
      });
      onSubmit(root, "#f-parent", async (d) => {
        const body = d.parent_company_id
          ? { parent_company_id: d.parent_company_id }
          : { detach: true };
        if (
          !(await confirmAction(
            d.parent_company_id
              ? "Put this company under the chosen parent?"
              : "Detach this company from its parent?",
            { confirmText: "Yes, do it", danger: false },
          ))
        )
          return;
        await api.post(`/companies/${enc(c.id)}/restructure`, body);
        toast("Saved.");
      });
      onSubmit(root, "#f-tpl", async (d) => {
        if (!d.template_id) throw new Error("Choose a template.");
        if (
          !(await confirmAction(
            "Add this template's departments, products and customers to the company?",
            { confirmText: "Apply", danger: false },
          ))
        )
          return;
        const r = await api.post(
          `/companies/${enc(c.id)}/apply-template/${enc(d.template_id)}`,
          {},
        );
        toast(
          `Applied: ${r.departments || 0} departments, ${r.products || 0} products, ${r.customers || 0} customers.`,
        );
      });
    },
  };
}

// ============================================================================================ scenario tools
export async function scenarioTools(ctx) {
  const { api, me, query } = ctx;
  staffOnly(me);
  const tpls = asItems(await api.get("/scenarios/templates", { limit: 200 }).catch(() => null));
  const students = asItems(await api.get("/students", { limit: 500 }).catch(() => null));
  const asOf = query.as_of || today();
  const overdue = await api
    .get("/scenarios/overdue-runs", { as_of: asOf })
    .catch((e) => ({ error: e }));
  const published = tpls.filter((t) => t.status === "PUBLISHED");
  const tplOptions = (list) =>
    list.map((t) => html`<option value="${t.id}">${t.code ? t.code + " " : ""}${t.title}</option>`);
  return {
    title: "Scenario tools",
    nav: "scenarios",
    body: html`${pageHeader("Scenario tools", {
        sub: "Runs that are late, a random run for a student, a new revision of a published scenario, and how hard a scenario proves to be.",
        actions: html`<a class="btn btn-quiet" href="#/scenarios">Scenarios</a>`,
      })}
      <section class="panel" aria-labelledby="h-od">
        <h2 id="h-od">Runs past their deadline</h2>
        <form class="inline-form" data-nav="/scenarios/tools" aria-label="Choose a date">
          ${field({ id: "od-d", name: "as_of", label: "As of", type: "date", value: asOf })}<button
            class="btn"
            type="submit"
          >
            Show
          </button>
        </form>
        ${overdue.error
          ? notice("error", overdue.error.detail || "Could not load the late runs.")
          : table({
              caption: "Late runs",
              rows: asItems(overdue),
              emptyText: "No active run is past its deadline on that date.",
              columns: [
                {
                  label: "Scenario",
                  rowHeader: true,
                  render: (r) =>
                    r.title || r.template_title || String(r.template_id || "").slice(0, 8),
                },
                {
                  label: "Student",
                  render: (r) => r.student_name || r.name || String(r.student_id || "").slice(0, 8),
                },
                {
                  label: "Deadline",
                  render: (r) => (r.deadline ? date(r.deadline) : r.due_at ? date(r.due_at) : ""),
                },
                {
                  label: "Days late",
                  num: true,
                  render: (r) => r.days_overdue ?? r.days_late ?? "",
                },
              ],
            })}
      </section>
      <section class="panel" aria-labelledby="h-rr">
        <h2 id="h-rr">Start a random run</h2>
        <p class="hint">
          Picks a published scenario for the student, seeded so the same seed gives the same choice.
        </p>
        <form id="f-rand" class="stack" novalidate>
          <div class="field">
            <label for="rr-stu">Student (leave empty to start one for yourself)</label
            ><select id="rr-stu" name="student_id">
              <option value="">Myself</option>
              ${students.map(
                (s) => html`<option value="${s.id}">${s.name || s.id.slice(0, 8)}</option>`,
              )}
            </select>
          </div>
          ${field({
            id: "rr-seed",
            name: "seed",
            label: "Seed",
            type: "number",
            required: true,
            attrs: ' inputmode="numeric" min="0"',
          })}${field({
            id: "rr-dom",
            name: "domain",
            label: "Domain (optional)",
            hint: "For example SALES or FINANCE.",
          })}
          <div class="field">
            <label for="rr-dif">Difficulty (optional)</label
            ><select id="rr-dif" name="difficulty">
              <option value="">Any</option>
              <option value="EASY">Easy</option>
              <option value="MEDIUM">Medium</option>
              <option value="HARD">Hard</option>
            </select>
          </div>
          <div class="actions">
            <button class="btn btn-primary" type="submit">Start the run</button>
          </div>
        </form>
        ${result("rand-out")}
      </section>
      <section class="panel" aria-labelledby="h-rv">
        <h2 id="h-rv">Revise a published scenario</h2>
        <p class="hint">
          Makes a new draft copy to edit. The published version stays as it is until the draft is
          approved and published.
        </p>
        ${published.length
          ? html`<form id="f-rev" class="inline-form" novalidate>
              <div class="field">
                <label for="rv-t">Scenario</label
                ><select id="rv-t" name="template_id" required>
                  <option value="">Choose</option>
                  ${tplOptions(published)}
                </select>
              </div>
              <button class="btn" type="submit">Start a revision</button>
            </form>`
          : empty("No published scenario yet", "Publish a scenario first.", "")}${result("rev-out")}
      </section>
      <section class="panel" aria-labelledby="h-cal">
        <h2 id="h-cal">How hard a scenario really is</h2>
        <p class="hint">
          Worked out from its finished runs. It needs a minimum number of runs before it says
          anything.
        </p>
        <form id="f-cal" class="inline-form" novalidate>
          <div class="field">
            <label for="cal-t">Scenario</label
            ><select id="cal-t" name="template_id" required>
              <option value="">Choose</option>
              ${tplOptions(tpls)}
            </select>
          </div>
          ${field({
            id: "cal-n",
            name: "min_runs",
            label: "Minimum runs",
            type: "number",
            attrs: ' inputmode="numeric" min="1"',
            hint: "Leave empty for the default.",
          })}<button class="btn" type="submit">Show</button>
        </form>
        ${result("cal-out")}
      </section>`,
    mount(root) {
      onSubmit(root, "#f-rand", async (d) => {
        const seed = h.seedFrom(d.seed);
        if (seed === undefined) throw new Error("A seed is required, for example 7.");
        const body = { seed };
        for (const k of ["student_id", "domain", "difficulty"])
          if ((d[k] || "").trim()) body[k] = d[k].trim();
        let r;
        try {
          r = await api.post("/scenarios/random-run", body);
        } catch (e) {
          throw e?.status === 404
            ? new Error(
                "No published scenario matches. Publish one, or loosen the domain and difficulty.",
              )
            : e;
        }
        show(
          root,
          "rand-out",
          html`${notice("success", "The run has started.")}${r.run_id || r.id
            ? html`<p><a class="btn" href="#/runs/${r.run_id || r.id}">Open the run</a></p>`
            : ""}${renderData(r)}`,
        );
      });
      onSubmit(root, "#f-rev", async (d) => {
        if (!d.template_id) throw new Error("Choose a scenario.");
        const r = await api.post(`/scenarios/templates/${enc(d.template_id)}/revise`, {});
        show(
          root,
          "rev-out",
          html`${notice("success", "A new draft revision has been made.")}
            <p>
              <a class="btn" href="#/scenarios/${r.template_id || r.id || ""}"
                >Open the new draft</a
              >
            </p>`,
        );
      });
      onSubmit(root, "#f-cal", async (d) => {
        if (!d.template_id) throw new Error("Choose a scenario.");
        const q = {};
        if ((d.min_runs || "").trim()) {
          if (!/^\d+$/.test(d.min_runs.trim()) || Number(d.min_runs) < 1)
            throw new Error("Minimum runs must be a whole number of 1 or more.");
          q.min_runs = d.min_runs.trim();
        }
        show(
          root,
          "cal-out",
          renderData(await api.get(`/scenarios/templates/${enc(d.template_id)}/calibration`, q)),
        );
      });
    },
  };
}

// ============================================================================================ trainer dashboard
export async function trainerDashboard(ctx) {
  const { api, me } = ctx;
  staffOnly(me);
  const d = await api.get("/analytics/trainer-dashboard");
  return {
    title: "Trainer dashboard",
    nav: "home",
    body: html`${pageHeader("Trainer dashboard", {
      sub: "What needs your attention: submissions waiting for review, how many students are competent, and who may be falling behind.",
    })}
    ${renderData(d)}`,
    mount() {},
  };
}

// ============================================================================================ library catalogue
export async function catalogue(ctx) {
  const { api, me, query } = ctx;
  staffOnly(me);
  const progs = await api.listAll("/programmes").catch(() => []);
  const [units, items] = await Promise.all([
    Promise.all(
      progs.map((p) => api.listAll(`/programmes/${enc(p.id)}/units`).catch(() => [])),
    ).then((x) => x.flat()),
    api
      .get("/library/items", { limit: 200 })
      .then(asItems)
      .catch(() => []),
  ]);
  const unit = units.find((u) => u.id === query.unit);
  const reading = unit
    ? asItems(await api.get(`/units/${enc(unit.id)}/reading`).catch(() => null))
    : [];
  const inList = new Set(reading.map((r) => r.item_id || r.id));
  return {
    title: "Library catalogue",
    nav: "reading",
    body: html`${pageHeader("Library catalogue", {
        sub: "Import books and standards in bulk, and choose what each unit's reading list holds.",
        actions: html`<a class="btn btn-quiet" href="#/library/lending">Library lending</a>
          <a class="btn btn-quiet" href="#/reading">Reading and library</a>`,
      })}
      <section class="panel" aria-labelledby="h-imp">
        <h2 id="h-imp">Import a catalogue file</h2>
        <p class="hint">
          A CSV with a title column and, if you have them, authors, kind, isbn, url, publisher,
          year. All or nothing: one bad ISBN refuses the file. Duplicate ISBNs are reported and
          skipped.
        </p>
        <form id="f-imp" class="stack" novalidate>
          <div class="field">
            <label for="im-file">Choose a CSV file</label
            ><input id="im-file" type="file" accept=".csv,text/csv" />
          </div>
          ${field({ id: "im-csv", name: "csv", label: "Or paste the file text", type: "textarea" })}
          <div class="actions"><button class="btn btn-primary" type="submit">Import</button></div>
        </form>
        ${result("imp-out")}
      </section>
      <section class="panel" aria-labelledby="h-rl">
        <h2 id="h-rl">Reading lists</h2>
        <form class="inline-form" data-nav="/library/catalogue" aria-label="Choose a unit">
          ${lookupField({
            id: "rl-u",
            name: "unit",
            label: "Unit",
            options: units.map((u) => ({
              value: u.id,
              label: `${u.code || ""} ${u.name || u.title || ""}`.trim(),
            })),
            value: unit?.id || "",
          })}<button class="btn" type="submit">Open</button>
        </form>
        ${unit
          ? html`${table({
                caption: `Reading list for ${unit.code || unit.title}`,
                rows: reading,
                emptyText: "Nothing is on this list.",
                columns: [
                  { label: "Title", rowHeader: true, key: "title" },
                  {
                    label: "Needed",
                    render: (r) =>
                      r.required ? badge("required", "warn") : badge("recommended", "muted"),
                  },
                  {
                    label: "Change",
                    render: (r) =>
                      html`${btn(
                        html`${r.required ? "Make recommended" : "Make required"}${SR(r.title)}`,
                        "rl-flip",
                        { id: r.item_id || r.id, req: r.required ? "false" : "true" },
                        "btn btn-quiet",
                      )}
                      ${btn(
                        html`Take off${SR(r.title)}`,
                        "rl-del",
                        { id: r.item_id || r.id, title: r.title },
                        "btn btn-quiet",
                      )}`,
                  },
                ],
              })}
              <form id="f-rl" class="inline-form" novalidate>
                <div class="field">
                  <label for="rl-i">Add an item</label
                  ><select id="rl-i" name="item_id" required>
                    <option value="">Choose an item</option>
                    ${items
                      .filter((i) => !inList.has(i.id))
                      .map((i) => html`<option value="${i.id}">${i.title}</option>`)}
                  </select>
                </div>
                <div class="field">
                  <label for="rl-r">Needed</label
                  ><select id="rl-r" name="required">
                    <option value="false">Recommended</option>
                    <option value="true">Required</option>
                  </select>
                </div>
                <button class="btn" type="submit">Add to the list</button>
              </form>`
          : ""}
      </section>`,
    mount(root) {
      wireLookups(root);
      const file = root.querySelector("#im-file");
      file?.addEventListener("change", async () => {
        const f = file.files?.[0];
        if (!f) return;
        if (f.size > 2_000_000) {
          toast("That file is larger than 2 MB.", "error");
          file.value = "";
          return;
        }
        root.querySelector("#im-csv").value = await f.text();
      });
      onSubmit(root, "#f-imp", async (d) => {
        if (!(d.csv || "").trim()) throw new Error("Paste the catalogue file, or choose one.");
        const r = await api.post("/library/import", { csv: d.csv });
        show(
          root,
          "imp-out",
          html`${notice("success", `${r.imported ?? r.added ?? 0} item(s) imported.`)}${renderData(
            r,
          )}`,
        );
      });
      if (unit) {
        const U = `/units/${enc(unit.id)}/reading`;
        wireActions(
          root,
          {
            "rl-flip": async (d) => {
              await api.put(`${U}/${enc(d.id)}`, { required: d.req === "true" });
              return "Saved.";
            },
            "rl-del": async (d) => {
              if (
                !(await confirmAction(`Take "${d.title}" off this reading list?`, {
                  confirmText: "Take it off",
                }))
              )
                return false;
              await api.del(`${U}/${enc(d.id)}`);
              return "Removed.";
            },
          },
          { onDone: () => ctx.refresh() },
        );
        onSubmit(root, "#f-rl", async (d) => {
          if (!d.item_id) throw new Error("Choose an item.");
          await api.put(`${U}/${enc(d.item_id)}`, { required: d.required === "true" });
          toast("Added.");
          ctx.refresh();
        });
      }
    },
  };
}

// ============================================================================================ platform tools
export async function platformTools(ctx) {
  const { api, me } = ctx;
  guard(me, "integration.platform", "platform.backup");
  const [scen, integ] = await Promise.all([
    api.get("/platform/scenarios/overview").catch(() => null),
    api.get("/platform/integration/overview").catch(() => null),
  ]);
  const insts = asItems(integ?.institutions || integ?.items);
  return {
    title: "Platform tools",
    nav: "system",
    body: html`${pageHeader("Platform tools", {
        sub: "For platform administrators across every institution.",
        actions: adminBack,
      })}
      <section class="panel" aria-labelledby="h-so">
        <h2 id="h-so">Scenario library and use</h2>
        ${scen
          ? renderData(scen)
          : empty("Not available", "Only platform administrators can see this.", "")}
      </section>
      <section class="panel" aria-labelledby="h-dl">
        <h2 id="h-dl">Portal events that failed for good</h2>
        <p class="hint">
          Events that ran out of retries wait in a dead-letter list. Requeue them once the portal is
          fixed; each is tried again from the start.
        </p>
        <div class="actions">
          ${btn("Requeue every dead-lettered event", "dl-requeue", {}, "btn btn-primary")}
        </div>
        ${result("dl-out")}
      </section>
      <section class="panel" aria-labelledby="h-wh">
        <h2 id="h-wh">Deliver webhooks now</h2>
        <p class="hint">
          The worker delivers webhooks continuously. This sends what is due right now, for your own
          institution.
        </p>
        <div class="actions">${btn("Deliver what is due", "wh-run", {}, "btn")}</div>
        ${result("wh-out")}
      </section>
      <section class="panel" aria-labelledby="h-qt">
        <h2 id="h-qt">Storage quota</h2>
        <p class="hint">The most stored-file bytes an institution may use.</p>
        <form id="f-quota" class="inline-form" novalidate>
          ${insts.length
            ? html`<div class="field">
                <label for="q-inst">Institution</label
                ><select id="q-inst" name="institution_id" required>
                  <option value="">Choose</option>
                  ${insts.map(
                    (i) =>
                      html`<option value="${i.institution_id || i.id}">
                        ${i.name || i.institution_id || i.id}
                      </option>`,
                  )}
                </select>
              </div>`
            : field({
                id: "q-inst",
                name: "institution_id",
                label: "Institution id",
                required: true,
              })}
          ${field({
            id: "q-mb",
            name: "megabytes",
            label: "Quota (megabytes)",
            type: "number",
            required: true,
            attrs: ' inputmode="numeric" min="1"',
          })}<button class="btn btn-primary" type="submit">Set the quota</button>
        </form>
        ${result("qt-out")}
      </section>`,
    mount(root) {
      wireActions(
        root,
        {
          "dl-requeue": async () => {
            if (
              !(await confirmAction("Requeue every dead-lettered portal event?", {
                confirmText: "Requeue",
                danger: false,
              }))
            )
              return false;
            show(
              root,
              "dl-out",
              renderData(await api.post("/platform/integration/requeue-dead-letter", {})),
            );
            return "Requeued.";
          },
          "wh-run": async () => {
            show(root, "wh-out", renderData(await api.post("/webhooks/run", {})));
            return "Done.";
          },
        },
        { onDone: () => {} },
      );
      onSubmit(root, "#f-quota", async (d) => {
        if (!d.institution_id) throw new Error("Choose an institution.");
        if (!/^\d+$/.test(String(d.megabytes).trim()) || Number(d.megabytes) < 1)
          throw new Error("The quota must be a whole number of megabytes, 1 or more.");
        const r = await api.put(`/storage/quota/${enc(d.institution_id)}`, {
          quota_bytes: Number(d.megabytes) * 1024 * 1024,
        });
        show(root, "qt-out", html`${notice("success", "Quota set.")}${renderData(r)}`);
      });
    },
  };
}

// ============================================================================================ attempt notes (a panel on the decide screen)
export async function loadNotes(api, attemptId) {
  return asItems(
    await api.get(`/assessments/attempts/${enc(attemptId)}/annotations`).catch(() => null),
  );
}
export function notesPanel(notes, criteria, status) {
  return html`<section class="panel" aria-labelledby="h-notes">
    <h2 id="h-notes">Notes on this attempt</h2>
    <p class="hint">
      Private to staff. Use them for what you noticed while reading; they are not the feedback the
      student receives.
    </p>
    ${notes.length
      ? html`<ul class="plain notes">
          ${notes.map(
            (n) =>
              html`<li>
                <strong>${n.assessor_name || "Assessor"}</strong>
                <span class="hint"
                  >${dateTime(n.created_at)}${n.criterion_id
                    ? ` · on: ${(criteria.find((c) => c.id === n.criterion_id) || {}).description || "a criterion"}`
                    : ""}</span
                ><br />${n.comment}
              </li>`,
          )}
        </ul>`
      : html`<p class="hint">No notes yet.</p>`}
    <form id="f-note" class="stack" novalidate>
      <div class="field">
        <label for="n-crit">About</label
        ><select id="n-crit" name="criterion_id">
          <option value="">The attempt as a whole</option>
          ${criteria.map((c) => html`<option value="${c.id}">${c.description}</option>`)}
        </select>
      </div>
      ${field({ id: "n-text", name: "comment", label: "Note", type: "textarea", required: true })}
      <div class="actions">
        <button class="btn" type="submit">Add the note</button> ${status === "SUBMITTED"
          ? btn("Take this attempt into review", "n-review", {}, "btn btn-quiet")
          : html`<span class="hint">This attempt is ${label(status || "").toLowerCase()}.</span>`}
      </div>
    </form>
  </section>`;
}
export function mountNotes(root, api, attemptId, refresh) {
  onSubmit(root, "#f-note", async (d) => {
    const p = h.reasonProblem(d.comment, { what: "a note", max: 2000 });
    if (p) throw new Error(p);
    const body = { comment: d.comment.trim() };
    if (d.criterion_id) body.criterion_id = d.criterion_id;
    await api.post(`/assessments/attempts/${enc(attemptId)}/annotations`, body);
    toast("Note added.");
    refresh();
  });
  wireActions(
    root,
    {
      "n-review": async () => {
        await api.post(`/assessments/attempts/${enc(attemptId)}/start-review`, {});
        return "The attempt is in review and assigned to you.";
      },
    },
    { onDone: refresh },
  );
}

// ============================================================================================ placement extras (panels on the placement page)
export async function loadPlacementExtras(api, Pp) {
  const [wev, pcomp, comps] = await Promise.all([
    api.listAll(`${Pp}/workplace_evidence`).catch(() => []),
    api.listAll(`${Pp}/placement_competency`).catch(() => []),
    api
      .get("/competencies", { limit: 200 })
      .then(asItems)
      .catch(() => []),
  ]);
  const name = new Map(comps.map((k) => [k.id, `${k.code ? k.code + " " : ""}${k.title}`]));
  return {
    wev,
    mapped: pcomp
      .map((r) => ({
        id: r.data?.competency,
        text: name.get(r.data?.competency) || String(r.data?.competency || "").slice(0, 8),
      }))
      .filter((m) => m.id),
  };
}
export function placementExtrasPanels({ wev, mapped }, { me, staff, status }) {
  const sup = me.role === "employer_supervisor",
    stu = me.role === "student",
    active = status === "ACTIVE";
  const mayVerify = staff || sup;
  return html` ${staff && active
      ? html`<section class="panel" aria-labelledby="h-ext">
          <h2 id="h-ext">Extend this placement</h2>
          <form id="f-extend" class="inline-form" novalidate>
            ${field({
              id: "ex-end",
              name: "new_end_date",
              label: "New end date",
              type: "date",
              required: true,
            })}${field({ id: "ex-why", name: "reason", label: "Reason", required: true })}<button
              class="btn"
              type="submit"
            >
              Extend
            </button>
          </form>
        </section>`
      : ""}
    <section class="panel" aria-labelledby="h-wev">
      <h2 id="h-wev">Workplace evidence (${wev.length})</h2>
      <p class="hint">
        What the student did at work that shows a competency. The supervisor verifies it; then the
        student can submit it to be assessed.
      </p>
      ${table({
        caption: "Workplace evidence",
        rows: wev,
        emptyText: "Nothing yet.",
        columns: [
          {
            label: "What",
            rowHeader: true,
            render: (r) =>
              html`${r.data?.description || ""}${r.data?.evidence_ref
                ? html`<br /><span class="hint">${r.data.evidence_ref}</span>`
                : ""}`,
          },
          {
            label: "Status",
            render: (r) =>
              badge(
                r.status,
                r.status === "VERIFIED" ? "good" : r.status === "REJECTED" ? "bad" : "warn",
              ),
          },
          {
            label: "Move on",
            render: (r) =>
              html`${r.status === "SUBMITTED" && mayVerify
                ? html`${btn(
                    html`Verify${SR("workplace evidence")}`,
                    "we-verify",
                    { id: r.id },
                    "btn btn-quiet",
                  )}
                  ${btn(
                    html`Reject${SR("workplace evidence")}`,
                    "we-reject",
                    { id: r.id },
                    "btn btn-quiet",
                  )}`
                : ""}${r.status === "VERIFIED" && stu && mapped.length
                ? html`<form class="inline-form" data-promote="${r.id}">
                    <div class="field">
                      <label for="pr-${r.id}"
                        >Competency<span class="sr-only"> for this evidence</span></label
                      ><select id="pr-${r.id}" name="competency_id" required>
                        <option value="">Choose</option>
                        ${mapped.map((m) => html`<option value="${m.id}">${m.text}</option>`)}
                      </select>
                    </div>
                    <button class="btn btn-primary" type="submit">Submit for assessment</button>
                  </form>`
                : ""}${r.status === "VERIFIED" && stu && !mapped.length
                ? html`<span class="hint">No competency is linked to this placement yet.</span>`
                : ""}`,
          },
        ],
      })}
      ${stu && active
        ? html`<form id="f-wev" class="stack" novalidate>
            ${field({
              id: "we-desc",
              name: "description",
              label: "What did you do?",
              type: "textarea",
              required: true,
            })}${field({
              id: "we-ref",
              name: "evidence_ref",
              label: "Where is the proof? (optional)",
              hint: "A document name, a photo reference, a colleague's name.",
            })}
            <div class="actions">
              <button class="btn btn-primary" type="submit">Add evidence</button>
            </div>
          </form>`
        : ""}
    </section>`;
}
export function mountPlacementExtras(root, api, Pp, refresh) {
  onSubmit(root, "#f-extend", async (d) => {
    if (!isIsoDate(d.new_end_date)) throw new Error("Choose a real date.");
    const p = h.reasonProblem(d.reason);
    if (p) throw new Error(p);
    await api.post(`${Pp}/extend`, { new_end_date: d.new_end_date, reason: d.reason.trim() });
    toast("Placement extended.");
    refresh();
  });
  onSubmit(root, "#f-wev", async (d) => {
    const p = h.reasonProblem(d.description, { what: "a description", max: 2000 });
    if (p) throw new Error(p);
    const data = { description: d.description.trim() };
    if ((d.evidence_ref || "").trim()) data.evidence_ref = d.evidence_ref.trim();
    await api.post(`${Pp}/records/workplace_evidence`, { data });
    toast("Added.");
    refresh();
  });
  root.querySelectorAll("form[data-promote]").forEach((f) =>
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const sel = f.querySelector("select");
      if (!sel.value) {
        toast("Choose a competency.", "error");
        return;
      }
      try {
        await api.post(`/workplace-evidence/${enc(f.dataset.promote)}/promote`, {
          competency_id: sel.value,
        });
        toast("Submitted. An assessor will review it.");
        refresh();
      } catch (e) {
        toast(e.detail || e.message, "error");
      }
    }),
  );
  wireActions(
    root,
    {
      "we-verify": async (d) => {
        await api.post(`/institution-records/${enc(d.id)}/transition`, { to_status: "VERIFIED" });
        return "Verified.";
      },
      "we-reject": async (d) => {
        const r = await askText("Reject this evidence", {
          label: "Reason",
          danger: true,
          confirmText: "Reject",
          check: (t) => h.reasonProblem(t),
        });
        if (r === null) return false;
        await api.post(`/institution-records/${enc(d.id)}/transition`, {
          to_status: "REJECTED",
          reason: r,
        });
        return "Rejected.";
      },
    },
    { onDone: refresh },
  );
}

// ============================================================================================ student next steps (dashboard) and placement suggestions (attachments)
export async function nextStepsPanel(api, me) {
  const r = await api.get(`/students/${enc(me.user_id)}/next-steps`).catch(() => null);
  const steps = asItems(r);
  const text = (x) =>
    x.title
      ? `${label(x.kind || "item")}: ${x.title}`
      : `Keep going on your ${x.path ? label(x.path) + " " : ""}pathway: ${x.pct ?? 0}% done`;
  const more = (x) => (typeof x.next_item === "string" ? x.next_item : x.next_item?.title || "");
  return html`<section class="panel" aria-labelledby="h-next">
    <h2 id="h-next">What to do next</h2>
    ${steps.length
      ? html`<ol class="plain">
          ${steps
            .slice(0, 6)
            .map(
              (x) =>
                html`<li>
                  ${text(x)}${more(x) ? html` <span class="hint">Next: ${more(x)}</span>` : ""}
                </li>`,
            )}
        </ol>`
      : html`<p class="hint">
          Nothing is waiting for you. Pick a scenario or add evidence to keep moving.
        </p>`}
  </section>`;
}
export function suggestionsPanel() {
  return html`<section class="panel" aria-labelledby="h-sug">
    <h2 id="h-sug">Find an opening that fits</h2>
    <p class="hint">
      Say what you are interested in. Open placements that match come first, then those with better
      employer ratings.
    </p>
    <form id="f-sug" class="inline-form" novalidate>
      ${field({
        id: "sg-int",
        name: "interests",
        label: "Interests",
        required: true,
        hint: "Separate with commas, for example retail, accounting.",
      })}<button class="btn" type="submit">Suggest</button>
    </form>
    ${result("sug-out")}
  </section>`;
}
export function mountSuggestions(root, api, me) {
  onSubmit(root, "#f-sug", async (d) => {
    const interests = String(d.interests || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    if (!interests.length) throw new Error("Give at least one interest.");
    const r = await api.post(`/students/${enc(me.user_id)}/placement-suggestions`, { interests });
    show(
      root,
      "sug-out",
      table({
        caption: "Matching openings",
        rows: asItems(r),
        emptyText: "No open placement has a free slot.",
        columns: [
          { label: "Opening", rowHeader: true, key: "title" },
          { label: "Matches", num: true, key: "match" },
          { label: "Free places", num: true, key: "free_slots" },
          { label: "Employer rating", num: true, render: (x) => x.employer_rating ?? "not rated" },
          {
            label: "Dates",
            render: (x) => (x.start_date ? `${x.start_date} to ${x.end_date}` : ""),
          },
          {
            label: "Propose",
            render: (x) =>
              x.employer && x.start_date
                ? html`<button
                    class="btn btn-quiet"
                    type="button"
                    data-propose="${x.opportunity}"
                    data-employer="${x.employer}"
                    data-from="${x.start_date}"
                    data-to="${x.end_date}"
                  >
                    Propose this placement<span class="sr-only"> ${x.title}</span>
                  </button>`
                : "",
          },
        ],
      }),
    );
  });
  // FE-ATT-01: a student cannot read the employer list, so a student proposes from an opening: its employer and dates come with it.
  root.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-propose]");
    if (!b) return;
    b.disabled = true;
    try {
      const r = await api.post("/attachments/placements", {
        student: me.user_id,
        employer: b.dataset.employer,
        opportunity: b.dataset.propose,
        start_date: b.dataset.from,
        end_date: b.dataset.to,
      });
      toast("Placement proposed.");
      location.hash = `#/attachments/${encodeURIComponent(r.id)}`;
    } catch (e) {
      b.disabled = false;
      toast(e.detail || e.message, "error");
    }
  });
}

// ============================================================================================ assessment events
export async function assessmentEvents(ctx) {
  const { api, me } = ctx;
  staffOnly(me);
  const admin = can(me, "user.manage");
  const [events, comps, cohorts, users] = await Promise.all([
    api.listAll("/institution-records", { kind: "assessment_event" }).catch(() => []),
    api
      .get("/competencies", { limit: 200 })
      .then(asItems)
      .catch(() => []),
    api
      .get("/cohorts", { limit: 200 })
      .then(asItems)
      .catch(() => []),
    admin
      ? api
          .get("/users", { limit: 300 })
          .then(asItems)
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  const compName = new Map(comps.map((k) => [k.id, `${k.code ? k.code + " " : ""}${k.title}`])),
    staff = users.filter((u) => ["assessor", "trainer", "institution_admin"].includes(u.role));
  const who = new Map(staff.map((u) => [u.id, u.name || u.email]));
  const assessorOpts = [
    { id: me.user_id, name: "Me" },
    ...staff.filter((u) => u.id !== me.user_id).map((u) => ({ id: u.id, name: u.name || u.email })),
  ];
  return {
    title: "Assessment events",
    nav: "assessments",
    body: html`${pageHeader("Assessment events", {
        sub: "Planned assessments: who assesses, when, and what for.",
        actions: html`<a class="btn btn-quiet" href="#/assessments">Assessment queue</a>`,
      })}
      <section class="panel" aria-labelledby="h-ev">
        <h2 id="h-ev">Events (${events.length})</h2>
        ${table({
          caption: "Assessment events",
          rows: events,
          emptyText: "No assessment is planned.",
          columns: [
            { label: "Title", rowHeader: true, render: (e) => e.data.title },
            { label: "Kind", render: (e) => label(e.data.assessment_type) },
            { label: "Competency", render: (e) => compName.get(e.data.competency) || "" },
            {
              label: "When",
              render: (e) => (e.data.scheduled_at ? dateTime(e.data.scheduled_at) : "not set"),
            },
            {
              label: "Assessor",
              render: (e) =>
                e.data.assessor
                  ? e.data.assessor === me.user_id
                    ? "You"
                    : who.get(e.data.assessor) || String(e.data.assessor).slice(0, 8)
                  : "none yet",
            },
            { label: "State", render: (e) => badge(e.status, h.eventTone(e.status)) },
            {
              label: "Change",
              render: (e) =>
                e.status !== "PLANNED"
                  ? ""
                  : html`<form class="inline-form" data-allocate="${e.id}">
                        <div class="field">
                          <label for="al-${e.id}"
                            >Assessor<span class="sr-only"> for ${e.data.title}</span></label
                          ><select id="al-${e.id}" name="assessor_id">
                            ${assessorOpts.map(
                              (a) =>
                                html`<option
                                  value="${a.id}"
                                  ${a.id === e.data.assessor ? raw(" selected") : ""}
                                >
                                  ${a.name}
                                </option>`,
                            )}
                          </select>
                        </div>
                        <button class="btn btn-quiet" type="submit">Allocate</button>
                      </form>
                      ${btn(
                        html`Mark complete${SR(e.data.title)}`,
                        "ev-done",
                        { id: e.id },
                        "btn btn-quiet",
                      )}
                      ${btn(
                        html`Cancel${SR(e.data.title)}`,
                        "ev-cancel",
                        { id: e.id },
                        "btn btn-quiet",
                      )}`,
            },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-new">
        <h2 id="h-new">Plan an assessment</h2>
        <form id="f-event" class="stack" novalidate>
          <div class="field">
            <label for="ne-comp">Competency<span class="req"> (required)</span></label
            ><select id="ne-comp" name="competency" required>
              <option value="">Choose</option>
              ${comps.map((k) => html`<option value="${k.id}">${compName.get(k.id)}</option>`)}
            </select>
          </div>
          <div class="field">
            <label for="ne-type">Kind<span class="req"> (required)</span></label
            ><select id="ne-type" name="assessment_type" required>
              ${h.EVENT_TYPES.map(([v, t]) => html`<option value="${v}">${t}</option>`)}
            </select>
          </div>
          ${field({ id: "ne-title", name: "title", label: "Title", required: true })}${field({
            id: "ne-when",
            name: "scheduled_at",
            label: "When (optional)",
            type: "datetime-local",
          })}
          <div class="field">
            <label for="ne-cohort">Cohort (optional)</label
            ><select id="ne-cohort" name="cohort">
              <option value="">None</option>
              ${cohorts.map((k) => html`<option value="${k.id}">${k.name}</option>`)}
            </select>
          </div>
          ${field({
            id: "ne-max",
            name: "max_score",
            label: "Maximum score (optional)",
            type: "number",
            attrs: ' inputmode="numeric" min="1"',
          })}
          ${field({
            id: "ne-q",
            name: "questions",
            label: "Questions (oral only, one per line)",
            type: "textarea",
          })}${field({
            id: "ne-c",
            name: "checklist",
            label: "Checklist (observation only, one item per line)",
            type: "textarea",
          })}
          ${field({
            id: "ne-n",
            name: "evidence_required",
            label: "Evidence items required (portfolio only)",
            type: "number",
            attrs: ' inputmode="numeric" min="1"',
          })}${field({
            id: "ne-s",
            name: "students",
            label: "Student ids (group only, one per line)",
            type: "textarea",
          })}
          <div class="actions"><button class="btn btn-primary" type="submit">Plan it</button></div>
        </form>
      </section>`,
    mount(root) {
      onSubmit(root, "#f-event", async (d) => {
        await api.post("/institution-records", { kind: "assessment_event", data: h.eventBody(d) });
        toast("Planned.");
        ctx.refresh();
      });
      root.querySelectorAll("form[data-allocate]").forEach((f) =>
        f.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          try {
            await api.post(
              `/assessments/events/${enc(f.dataset.allocate)}/allocate`,
              h.allocateBody({ assessor_id: f.querySelector("select").value }),
            );
            toast("Assessor allocated.");
            ctx.refresh();
          } catch (e) {
            toast(e.detail || e.message, "error");
          }
        }),
      );
      wireActions(
        root,
        {
          "ev-done": async (d) => {
            await api.post(`/institution-records/${enc(d.id)}/transition`, {
              to_status: "COMPLETED",
            });
            return "Marked complete.";
          },
          "ev-cancel": async (d) => {
            const r = await askText("Cancel this assessment", {
              label: "Reason",
              danger: true,
              confirmText: "Cancel it",
              check: (t) => h.reasonProblem(t),
            });
            if (r === null) return false;
            await api.post(`/institution-records/${enc(d.id)}/transition`, {
              to_status: "CANCELLED",
              reason: r,
            });
            return "Cancelled.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ feedback release (a panel on the decide screen)
export async function loadFeedback(api, a) {
  const [released, outs] = await Promise.all([
    api.get(`/assessments/attempts/${enc(a.id)}/released-feedback`).catch(() => null),
    api
      .get("/assist/outputs", { kind: "FEEDBACK", limit: 100 })
      .then(asItems)
      .catch(() => []),
  ]);
  return { released, drafts: h.draftsFor(outs, a.evidence_id) };
}
export function feedbackPanel({ released, drafts }, a) {
  if (released)
    return html`<section class="panel" aria-labelledby="h-fb">
      <h2 id="h-fb">Feedback released to the student</h2>
      <p>${released.text}</p>
      <p class="hint">Released ${released.released_at ? dateTime(released.released_at) : ""}.</p>
    </section>`;
  return html`<section class="panel" aria-labelledby="h-fb">
    <h2 id="h-fb">Feedback to the student</h2>
    <p class="hint">
      Write what the student will read. Start from a rule-based draft if you like, and make it your
      own. Record your decision first: feedback is released after it. A draft that you have not
      changed needs you to confirm you have read it.
    </p>
    <form id="f-fb" class="stack" novalidate>
      <div class="field">
        <label for="fb-out">Draft to start from</label
        ><select id="fb-out" name="output_id" required>
          <option value="">
            ${drafts.length ? "Choose a draft" : "No draft yet: make one below"}
          </option>
          ${drafts.map(
            (o) =>
              html`<option value="${o.id}" data-text="${esc(o.payload?.draft || "")}">
                ${dateTime(o.created_at)}
              </option>`,
          )}
        </select>
      </div>
      ${field({
        id: "fb-text",
        name: "text",
        label: "Feedback",
        type: "textarea",
        required: true,
        hint: "10 to 4000 characters.",
      })}
      <div class="check">
        <input type="checkbox" id="fb-rev" name="reviewed" value="yes" /><label for="fb-rev"
          >I have read the draft and this is my own judgement</label
        >
      </div>
      <div class="actions">
        <button class="btn btn-primary" type="submit">Release it</button> ${btn(
          "Make a rule-based draft",
          "fb-draft",
          {},
          "btn btn-quiet",
        )}
      </div>
    </form>
  </section>`;
}
export function mountFeedback(root, api, a, refresh) {
  const sel = root.querySelector("#fb-out"),
    txt = root.querySelector("#fb-text");
  sel?.addEventListener("change", () => {
    const o = sel.selectedOptions[0];
    if (o?.dataset.text && !txt.value.trim()) txt.value = o.dataset.text;
  });
  onSubmit(root, "#f-fb", async (d) => {
    await api.post(`/assist/outputs/${enc(d.output_id)}/release-feedback`, h.releaseBody(d, a.id));
    toast("Feedback released.");
    refresh();
  });
  // A new draft is added to the list and chosen in place: reloading the page would throw away what the assessor has typed.
  wireActions(
    root,
    {
      "fb-draft": async () => {
        await api.post(`/assist/evidence/${enc(a.evidence_id)}/feedback-draft`, {});
        const mine = h.draftsFor(
          asItems(await api.get("/assist/outputs", { kind: "FEEDBACK", limit: 100 })),
          a.evidence_id,
        );
        const have = new Set([...sel.options].map((o) => o.value));
        for (const o of mine.filter((x) => !have.has(x.id))) {
          const op = document.createElement("option");
          op.value = o.id;
          op.dataset.text = o.payload?.draft || "";
          op.textContent = dateTime(o.created_at);
          sel.append(op);
        }
        const newest = mine.find((x) => !have.has(x.id)) || mine[0];
        if (newest) {
          sel.value = newest.id;
          if (!txt.value.trim()) txt.value = newest.payload?.draft || "";
        }
        return "Draft made and chosen. Edit it, then release.";
      },
    },
    { onDone: () => {} },
  );
}

// ============================================================================================ decided attempts: release feedback (staff) and read it (student)
export async function decidedAttempts(ctx) {
  const { api, me, query } = ctx;
  const staff = can(me, "assessment.read_all") || can(me, "assessment.decide");
  const rows = asItems(await api.get("/assessments/decided", { limit: 100 }));
  const sel = rows.find((r) => r.id === query.attempt);
  const fb = sel ? await loadFeedback(api, { id: sel.id, evidence_id: sel.evidence_id }) : null;
  const canRelease = can(me, "assessment.decide");
  return {
    title: staff ? "Decided attempts" : "My assessment results",
    nav: "assessments",
    body: html`${pageHeader(staff ? "Decided attempts" : "My assessment results", {
      sub: staff
        ? "Release written feedback for an attempt you have decided."
        : "What was decided about your work, and the feedback your assessor released.",
      actions: staff
        ? html`<a class="btn btn-quiet" href="#/assessments">Assessment queue</a>`
        : "",
    })}
    ${table({
      caption: "Decided attempts",
      rows,
      emptyText: "Nothing has been decided yet.",
      columns: [
        { label: "Evidence", rowHeader: true, key: "evidence_title" },
        ...(staff ? [{ label: "Student", key: "student_name" }] : []),
        { label: "Competency", key: "competency_title" },
        { label: "Attempt", num: true, key: "attempt_no" },
        {
          label: "Result",
          render: (r) =>
            badge(
              r.outcome === "COMPETENT" ? "Competent" : "Not yet competent",
              r.outcome === "COMPETENT" ? "good" : "warn",
            ),
        },
        { label: "Decided", render: (r) => dateTime(r.decided_at) },
        {
          label: "Feedback",
          render: (r) =>
            r.feedback_released ? badge("released", "good") : badge("not yet", "muted"),
        },
        {
          label: "Open",
          render: (r) =>
            html`<a href="#/assessments/decided?attempt=${r.id}"
              >${staff && !r.feedback_released && canRelease
                ? "Write feedback"
                : "Read feedback"}<span class="sr-only"> for ${r.evidence_title}</span></a
            >`,
        },
      ],
    })}
    ${sel
      ? staff && canRelease && !fb.released
        ? feedbackPanel(fb, sel)
        : fb.released
          ? feedbackPanel(fb, sel)
          : html`<section class="panel">
              <h2>Feedback</h2>
              <p class="hint">
                ${staff
                  ? "No feedback has been released for this attempt."
                  : "Your assessor has not released written feedback for this attempt."}
              </p>
            </section>`
      : ""}`,
    mount(root) {
      if (sel && staff && canRelease && !fb.released)
        mountFeedback(root, api, { id: sel.id, evidence_id: sel.evidence_id }, () => ctx.refresh());
    },
  };
}
