// Batch 42: partial frontend rows wired end to end over routes that already existed. Every rule stays on the server; these screens ask and show.
//   exports + print      FE-PRT-01, FE-SAL-07, FE-HR-06   parameter form per printable document (pickers), customer statement, payroll register CSV
//   /c/:cid/adjustments  FE-ACW-04                        accruals, prepayments (+ release), adjusting journals
//   /c/:cid/people/:eid  FE-HR-04, FE-HR-05               edit, status, employee file, onboarding steps
//   /c/:cid/operations   FE-INV-06, FE-PRO-09, FE-SAL-09  dispatch, ship back, bins, price lookup, contract renewal
//   /c/:cid/inbox        FE-ENT-02, FE-TEAM-05            notifications, actions, minutes, workflow advance, approver lookup, escalations
//   /learning, /learning/units/:uid   FE-LRN-01, FE-LRN-04  unit workspace (coverage, progress, reading) and search
import { html } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  stat,
  amount,
  field,
  statusBadge,
  empty,
} from "./components.js";
import { toast, confirmAction, saveBlob } from "./dom.js";
import { label, date, today, yearStart, dateTime, money, toMinor } from "./format.js";
import { panelForm, mountForm, wireActions } from "./forms.js";
import { moneyProblem } from "./inputs.js";
import { renderData } from "./view-batch41.js";

const enc = encodeURIComponent;
const PC = (c) => `/companies/${enc(c.id)}`;
const asItems = (r) => (Array.isArray(r) ? r : r?.items || []);
const recName = (r) =>
  r.data?.title ||
  r.data?.name ||
  r.data?.reference ||
  r.data?.code ||
  r.data?.number ||
  String(r.id).slice(0, 8);
const opts = (rows, f) => (rows || []).map((r) => ({ value: r.id, label: f(r) }));
const resultBox = (id) =>
  html`<div id="${id}" class="result" aria-live="polite" tabindex="-1"></div>`;
const showIn = (root, id, node) => {
  const el = root.querySelector("#" + id);
  if (el) {
    el.innerHTML = html`${node}`.toString();
    el.focus();
  }
};
const notFound = (what) =>
  Object.assign(new Error("not found"), { status: 404, detail: `${what} not found.` });

// ============================================================================================ pure helpers (the Node tests import these)
// "5200, D, 1500.00" per line -> [{account, debit|credit, memo}] in minor units; the server checks that the journal balances.
export function parseAdjustLines(text, currency = "KES") {
  const out = [];
  let debit = 0,
    credit = 0;
  String(text || "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const l = raw.trim();
      if (!l) return;
      const m =
        /^([A-Za-z0-9._-]+)\s*[,;\t]\s*(D|C|DR|CR|debit|credit)\s*[,;\t]\s*([\d,]+(?:\.\d+)?)\s*(?:[,;\t]\s*(.*))?$/i.exec(
          l,
        );
      if (!m)
        throw new Error(
          `Line ${i + 1}: write the account code, D or C, and the amount, for example 5200, D, 1500.00`,
        );
      const txt = m[3].replace(/,/g, ""),
        p = moneyProblem(txt, currency);
      if (p) throw new Error(`Line ${i + 1}: ${p}`);
      const minor = toMinor(txt, currency),
        isDebit = /^d/i.test(m[2]);
      if (minor <= 0) throw new Error(`Line ${i + 1}: the amount must be above zero.`);
      out.push({
        account: m[1],
        debit: isDebit ? minor : 0,
        credit: isDebit ? 0 : minor,
        memo: (m[4] || "").trim(),
      });
      if (isDebit) debit += minor;
      else credit += minor;
    });
  if (out.length < 2) throw new Error("A journal needs at least two lines.");
  if (debit !== credit)
    throw new Error(
      `Debits (${money(debit, currency)}) and credits (${money(credit, currency)}) are not equal.`,
    );
  return out;
}

// One form per printable document: each parameter becomes the right control. Falls back to a text box when there is nothing to pick from.
export function printFields(doc, lk = {}, currency = "KES") {
  const party = String(doc.name || "").startsWith("supplier_") ? lk.suppliers : lk.customers;
  return (doc.params || []).map((p) => {
    const f = { name: p, label: label(p), required: /_id$|^account_code$|^kind$/.test(p) };
    const pick = (rows, fn, type = "select", value = (r) => r.id) => {
      if (!rows?.length)
        return {
          ...f,
          type: "text",
          hint: "Choose it on its own screen and copy the code from the address, or leave this blank if you do not need it.",
        };
      return { ...f, type, options: rows.map((r) => ({ value: value(r), label: fn(r) })) };
    };
    if (p === "party_id")
      return {
        ...pick(party, (r) => r.name, "lookup"),
        label: String(doc.name).startsWith("supplier_") ? "Supplier" : "Customer",
      };
    if (p === "doc_id" && doc.name === "sl_document")
      return {
        ...pick(
          lk.docs,
          (d) => `${label(d.doc_type)} ${d.number}${d.party ? ` (${d.party})` : ""}`,
          "lookup",
        ),
        label: "Document",
      };
    if (p === "run_id")
      return {
        ...pick(lk.runs, (r) => `${r.period_start} to ${r.period_end} (${label(r.status)})`),
        label: "Payroll run",
      };
    if (p === "employee_id")
      return { ...pick(lk.employees, (e) => e.name, "lookup"), label: "Employee" };
    if (p === "account_code")
      return {
        ...pick(
          lk.accounts,
          (a) => `${a.code} ${a.name}`,
          "lookup",
          (a) => a.code,
        ),
        label: "Account",
      };
    if (p === "product_id")
      return { ...pick(lk.products, (x) => `${x.sku} ${x.name}`, "lookup"), label: "Product" };
    if (p === "asset_id")
      return {
        ...pick(lk.assets, (a) => a.name || a.tag || String(a.id).slice(0, 8), "lookup"),
        label: "Asset",
      };
    if (p === "float_id")
      return {
        ...pick(lk.floats, (x) => x.name || x.custodian || String(x.id).slice(0, 8)),
        label: "Petty cash float",
      };
    if (p === "from_date") return { ...f, type: "date", value: yearStart(), label: "From" };
    if (/^(as_at|to_date|horizon_end)$/.test(p))
      return {
        ...f,
        type: "date",
        value: "today",
        label: p === "to_date" ? "To" : p === "as_at" ? "As at" : "Until",
      };
    if (p === "limit")
      return {
        ...f,
        type: "text",
        hint: "How many to include (a whole number). Leave blank for the usual number.",
        attrs: ' inputmode="numeric"',
      };
    return {
      ...f,
      type: "text",
      hint: /_id$/.test(p)
        ? "Open the record on its own screen and copy its code from the address."
        : f.hint,
    };
  });
}

// Everything a print form may offer to pick. Each list is optional: a role that cannot read one simply gets a text box.
export async function loadLookups(api, c) {
  const L = (path, q) => api.listAll(`${PC(c)}${path}`, q).catch(() => []);
  const [customers, suppliers, accounts, products, employees, runs, assets, floats, ar, ap] =
    await Promise.all([
      L("/customers"),
      L("/suppliers"),
      L("/accounts"),
      L("/products"),
      L("/employees"),
      L("/payroll/runs"),
      L("/fixed-assets"),
      L("/petty-cash/floats"),
      L("/receivables"),
      L("/payables"),
    ]);
  const names = new Map([...customers, ...suppliers].map((p) => [p.id, p.name]));
  const docs = [...ar, ...ap].map((d) => ({ ...d, party: names.get(d.party_id) || "" }));
  return { customers, suppliers, accounts, products, employees, runs, assets, floats, docs };
}

// ============================================================================================ exports and print forms
async function openPdf(ctx, root, name, body) {
  const res = await ctx.api.request("POST", `/print/${enc(name)}`, {
    body,
    query: { company_id: ctx.company.id },
    raw: true,
  });
  saveBlob(await res.blob(), `${name}.pdf`);
  const code = res.headers?.get?.("X-Verification");
  showIn(
    root,
    "exp-msg",
    notice(
      "success",
      code
        ? `Download started. Verification code: ${code}. Keep it with the paper copy.`
        : "Download started.",
    ),
  );
}

export async function exportsPage(ctx) {
  const { api, company: c } = ctx;
  const [cat, lk] = await Promise.all([
    api.get("/print/catalogue").catch(() => []),
    loadLookups(api, c),
  ]);
  const docs = asItems(cat).filter((d) => String(d.scope).includes("company"));
  const files = [
    ["journals.csv", "Journal entries (CSV)"],
    ["chart.csv", "Chart of accounts (CSV)"],
    ["hr-roster.csv", "Staff roster (CSV)"],
  ];
  const withParams = docs.filter((d) => d.params?.length),
    plain = docs.filter((d) => !d.params?.length);
  return {
    title: "Exports and printouts",
    company: c,
    tab: "exports",
    body: html`${pageHeader("Exports and printouts")}
      <div id="exp-msg" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-csv">
        <h2 id="h-csv">Data files</h2>
        <ul class="plain">
          ${files.map(
            ([f, t]) =>
              html`<li>
                <button class="btn" type="button" data-file="${f}">Download</button> ${t}
              </li>`,
          )}
        </ul>
        <h3>Payroll register (CSV)</h3>
        ${lk.runs.length
          ? html`<form id="payroll-csv" class="inline-form" novalidate>
              ${field({
                id: "csv-run",
                name: "run_id",
                label: "Payroll run",
                type: "select",
                required: true,
                options: opts(
                  lk.runs,
                  (r) => `${r.period_start} to ${r.period_end} (${label(r.status)})`,
                ),
              })} <button class="btn" type="submit">Download register</button>
            </form>`
          : html`<p class="hint">No payroll runs to export yet.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-pdf">
        <h2 id="h-pdf">Printable documents</h2>
        <p class="hint">
          Each PDF carries a verification code. Anyone with the paper copy can check it against the
          live record. Fill in what the document needs, then open it.
        </p>
        ${docs.length
          ? html`${withParams.map((d) =>
              panelForm({
                id: `pf-${d.name}`,
                title: d.title,
                fields: printFields(d, lk, c.currency),
                currency: c.currency,
                submitText: "Open PDF",
              }),
            )}
            ${plain.length
              ? html`<ul class="plain doc-list">
                  ${plain.map(
                    (d) =>
                      html`<li>
                        <button class="btn btn-quiet" type="button" data-doc="${d.name}">
                          Open PDF
                        </button>
                        ${d.title}
                      </li>`,
                  )}
                </ul>`
              : ""}`
          : empty("No printable documents", "Printing needs the PDF package on the server.")}
      </section>`,
    mount(root) {
      root.addEventListener("click", async (ev) => {
        const b = ev.target.closest("button[data-file],button[data-doc]");
        if (!b) return;
        b.disabled = true;
        try {
          if (b.dataset.file)
            saveBlob(
              await api.blob(`/export/${enc(c.id)}/${b.dataset.file}`),
              `${c.name}-${b.dataset.file}`.replace(/[^\w.-]+/g, "_"),
            );
          else await openPdf(ctx, root, b.dataset.doc, {});
          if (b.dataset.file) showIn(root, "exp-msg", notice("success", "Download started."));
        } catch (err) {
          showIn(
            root,
            "exp-msg",
            notice(
              "error",
              err.status === 422
                ? `This document needs more detail: ${err.detail}`
                : err.detail || "Download failed.",
            ),
          );
        } finally {
          b.disabled = false;
        }
      });
      root.querySelector("#payroll-csv")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const id = new FormData(ev.target).get("run_id");
        if (!id) return;
        try {
          saveBlob(
            await api.blob(`/export/${enc(c.id)}/payroll/${enc(id)}.csv`),
            `payroll-${String(id).slice(0, 8)}.csv`,
          );
          showIn(root, "exp-msg", notice("success", "Download started."));
        } catch (err) {
          showIn(root, "exp-msg", notice("error", err.detail || "Download failed."));
        }
      });
      for (const d of withParams)
        mountForm(
          root,
          `#pf-${d.name}`,
          printFields(d, lk, c.currency),
          c.currency,
          async (body) => {
            for (const k of Object.keys(body)) if (body[k] === "") delete body[k];
            await openPdf(ctx, root, d.name, body);
          },
        );
    },
  };
}

// ============================================================================================ FE-ACW-04: accruals, prepayments, adjusting journals
export async function adjustments(ctx) {
  const { api, company: c } = ctx,
    Pc = PC(c);
  const [accs, adj] = await Promise.all([
    api.listAll(`${Pc}/accounts`),
    api.get(`${Pc}/adjusting-journals`, { limit: 25 }).catch(() => ({ items: [] })),
  ]);
  // Only accounts the server will accept: active, not a receivables/payables control account, and of the right type.
  const A = (...types) =>
    accs
      .filter((a) => a.active !== false && !a.control && (!types.length || types.includes(a.type)))
      .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  const D = { name: "date", label: "Date", type: "date", required: true, value: "today" };
  const accrual = [
    D,
    {
      name: "expense_account",
      label: "Expense to charge",
      type: "select",
      required: true,
      options: A("EXPENSE"),
    },
    {
      name: "accrual_liability_account",
      label: "Accrued liability account",
      type: "select",
      required: true,
      options: A("LIABILITY"),
    },
    { name: "amount_minor", label: "Amount", type: "money", required: true },
    { name: "description", label: "Description", type: "text", required: true },
    {
      name: "reverse_date",
      label: "Reverses on",
      type: "date",
      required: true,
      hint: "The first day of the next period. The reversal is made for you.",
    },
  ];
  const prepay = [
    D,
    {
      name: "prepaid_asset_account",
      label: "Prepaid asset account",
      type: "select",
      required: true,
      options: A("ASSET"),
    },
    {
      name: "payment_account",
      label: "Paid from",
      type: "select",
      required: true,
      options: A("ASSET"),
    },
    {
      name: "expense_account",
      label: "Expense it is released to",
      type: "select",
      required: true,
      options: A("EXPENSE"),
    },
    { name: "amount_minor", label: "Total paid", type: "money", required: true },
    { name: "description", label: "Description", type: "text", required: true },
    {
      name: "periods_count",
      label: "Number of periods",
      type: "number",
      required: true,
      min: 2,
      hint: "Equal monthly releases.",
    },
  ];
  const release = [
    {
      name: "schedule_id",
      label: "Prepayment schedule code",
      type: "text",
      required: true,
      hint: "Shown when the prepayment is recorded.",
    },
    { ...D, label: "Release date" },
  ];
  const CATS = ["ACCRUAL", "PREPAYMENT", "RECLASSIFICATION", "ERROR_CORRECTION", "OTHER"].map(
    (v) => ({ value: v, label: label(v) }),
  );
  const adjFields = [
    D,
    { name: "description", label: "Description", type: "text", required: true },
    { name: "reason", label: "Reason for the adjustment", type: "text", required: true },
    {
      name: "category",
      label: "Category",
      type: "select",
      required: true,
      options: CATS,
      value: "OTHER",
    },
    {
      name: "lines_text",
      label: "Lines",
      type: "textarea",
      required: true,
      hint: "One per line: account code, D or C, amount. For example 5200, D, 1500.00 then 2100, C, 1500.00.",
    },
  ];
  return {
    title: "Adjustments",
    company: c,
    tab: "adjustments",
    body: html`${pageHeader("Accruals, prepayments and adjustments", {
        sub: "Period-end entries. A balanced journal is made and posted for you; the server checks the period and your role.",
      })}
      ${panelForm({
        id: "f-accrual",
        title: "Record an accrual",
        fields: accrual,
        currency: c.currency,
        submitText: "Record accrual",
        hint: "An expense you have incurred but not yet been billed for. It reverses itself on the date you give.",
      })}
      ${panelForm({
        id: "f-prepay",
        title: "Record a prepayment",
        fields: prepay,
        currency: c.currency,
        submitText: "Record prepayment",
        hint: "Something paid in advance, spread over several periods.",
      })}
      ${panelForm({
        id: "f-release",
        title: "Release one period of a prepayment",
        fields: release,
        currency: c.currency,
        submitText: "Release",
      })}
      ${panelForm({
        id: "f-adj",
        title: "Post an adjusting journal",
        fields: adjFields,
        currency: c.currency,
        submitText: "Post adjustment",
      })}
      ${resultBox("adj-result")}
      <section class="panel" aria-labelledby="h-adjl">
        <h2 id="h-adjl">Adjusting journals posted</h2>
        ${table({
          caption: "Adjusting journals",
          rows: asItems(adj),
          emptyText: "None yet.",
          columns: [
            { label: "Date", rowHeader: true, render: (r) => date(r.date || r.entry_date) },
            { label: "Category", render: (r) => label(r.category || "") },
            { label: "Reason", render: (r) => r.reason || r.description || "" },
            {
              label: "Journal",
              render: (r) =>
                r.journal_id
                  ? html`<a href="#/c/${enc(c.id)}/journals/${enc(r.journal_id)}">Open</a>`
                  : "",
            },
          ],
        })}
      </section>`,
    mount(root) {
      const done = (title, r) => {
        showIn(root, "adj-result", html`${notice("success", title)}${renderData(r, c.currency)}`);
      };
      mountForm(root, "#f-accrual", accrual, c.currency, async (b) => {
        const r = await api.post(`${Pc}/accruals`, b);
        done("Accrual recorded.", r);
      });
      mountForm(root, "#f-prepay", prepay, c.currency, async (b) => {
        const r = await api.post(`${Pc}/prepayments`, b);
        done("Prepayment recorded. Keep the schedule code to release each period.", r);
      });
      mountForm(root, "#f-release", release, c.currency, async (b) => {
        const r = await api.post(`${Pc}/prepayments/${enc(b.schedule_id)}/release`, {
          date: b.date,
        });
        done("Period released.", r);
      });
      mountForm(root, "#f-adj", adjFields, c.currency, async (b) => {
        const lines = parseAdjustLines(b.lines_text, c.currency);
        const r = await api.post(`${Pc}/adjusting-journals`, {
          date: b.date,
          description: b.description,
          reason: b.reason,
          category: b.category || "OTHER",
          lines,
        });
        toast("Adjustment posted.");
        done("Adjustment posted.", r);
        setTimeout(() => ctx.refresh(), 1500);
      });
    },
  };
}

// ============================================================================================ FE-HR-04 / FE-HR-05: one employee
export const EMP_STATUSES = ["ACTIVE", "ON_LEAVE", "SUSPENDED", "EXITED"];

export async function employee(ctx) {
  const { api, company: c, params } = ctx,
    Pc = PC(c);
  const [staff, org, file, onboard] = await Promise.all([
    api.listAll(`${Pc}/employees`),
    api.get(`${Pc}/org`).catch(() => []),
    api.get(`${Pc}/employees/${enc(params.eid)}/file`).catch(() => null),
    api.listAll(`${Pc}/records`, { kind: "onboarding" }).catch(() => []),
  ]);
  const e = staff.find((x) => x.id === params.eid);
  if (!e) throw notFound("Employee");
  const depts = asItems(org),
    positions = depts.flatMap((d) =>
      (d.positions || []).map((p) => ({ id: p.id, label: `${d.name}: ${p.title}` })),
    );
  const edit = [
    { name: "name", label: "Name", type: "text", required: true, value: e.name },
    {
      name: "salary_minor",
      label: "Monthly salary",
      type: "money",
      required: true,
      minor: e.salary_minor,
    },
    {
      name: "department_id",
      label: "Department",
      type: "select",
      options: opts(depts, (d) => d.name),
      value: e.department_id || "",
    },
    {
      name: "position_id",
      label: "Position",
      type: "select",
      options: positions.map((p) => ({ value: p.id, label: p.label })),
      value: e.position_id || "",
    },
  ];
  const status = [
    {
      name: "status",
      label: "Employment status",
      type: "select",
      required: true,
      options: EMP_STATUSES.map((s) => ({ value: s, label: label(s) })),
      value: e.status,
    },
  ];
  const mine = onboard.filter((r) => r.data?.employee === e.id);
  return {
    title: e.name,
    company: c,
    tab: "people",
    body: html`${pageHeader(e.name, {
        sub: html`${statusBadge(e.status)} ${amount(e.salary_minor, c.currency)} a month`,
        actions: html`<a class="btn btn-quiet" href="#/c/${enc(c.id)}/people">All employees</a>`,
      })}
      ${panelForm({
        id: "f-emp-edit",
        title: "Edit details",
        fields: edit,
        currency: c.currency,
        submitText: "Save changes",
        open: true,
      })}
      ${panelForm({
        id: "f-emp-status",
        title: "Change employment status",
        fields: status,
        currency: c.currency,
        submitText: "Change status",
        hint: "Exited staff are left out of the next payroll run. The change is recorded with your name.",
      })}
      <section class="panel" aria-labelledby="h-onb">
        <h2 id="h-onb">Onboarding</h2>
        ${mine.length
          ? mine.map(
              (r) =>
                html`<h3>${statusBadge(r.status)} Checklist</h3>
                  <ul class="plain">
                    ${(r.data.steps || []).map((s) => {
                      const d = (r.data.completed || []).includes(s);
                      return html`<li>
                        ${d
                          ? html`<span aria-hidden="true">&#10003;</span>
                              <span class="sr-only">Done: </span>`
                          : ""}${s}
                        ${!d && r.status === "IN_PROGRESS"
                          ? html`<button
                              class="btn btn-quiet"
                              type="button"
                              data-act="step"
                              data-oid="${r.id}"
                              data-step="${s}"
                            >
                              Mark done
                            </button>`
                          : ""}
                      </li>`;
                    })}
                  </ul>`,
            )
          : html`<p class="hint">
              No onboarding checklist for this person. Create one in Records (kind: onboarding).
            </p>`}
      </section>
      <section class="panel" aria-labelledby="h-file">
        <h2 id="h-file">Employee file</h2>
        ${file ? renderData(file, c.currency) : html`<p class="hint">Not available to you.</p>`}
      </section>
      <div id="emp-msg" aria-live="polite"></div>`,
    mount(root) {
      mountForm(root, "#f-emp-edit", edit, c.currency, async (b) => {
        await api.put(`${Pc}/employees/${enc(e.id)}`, b);
        toast("Saved.");
        ctx.refresh();
      });
      mountForm(root, "#f-emp-status", status, c.currency, async (b) => {
        if (
          b.status === "EXITED" &&
          !(await confirmAction(`Mark ${e.name} as exited? They will no longer be paid.`, {
            confirmText: "Mark as exited",
          }))
        )
          return;
        await api.put(`${Pc}/employees/${enc(e.id)}/status`, { status: b.status });
        toast("Status changed.");
        ctx.refresh();
      });
      wireActions(
        root,
        {
          step: async (d) => {
            await api.post(`${Pc}/onboarding/${enc(d.oid)}/steps`, { step: d.step });
            return "Step completed.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
  };
}

// ============================================================================================ FE-INV-06, FE-PRO-09, FE-SAL-09: operations
export async function operations(ctx) {
  const { api, company: c, query } = ctx,
    Pc = PC(c);
  const R = (kind, status) =>
    api.listAll(`${Pc}/records`, { kind, ...(status ? { status } : {}) }).catch(() => []);
  const [dispatches, returns, cContracts, sContracts, bins, products, customers, stock] =
    await Promise.all([
      R("dispatch", "PLANNED"),
      R("purchase_return", "APPROVED"),
      R("customer_contract"),
      R("supplier_contract"),
      R("wh_bin"),
      api.listAll(`${Pc}/products`).catch(() => []),
      api.listAll(`${Pc}/customers`).catch(() => []),
      api.get(`${Pc}/warehouses/stock`).catch(() => null),
    ]);
  const renewable = [
    ...cContracts.map((r) => ({ ...r, ck: "customer_contract" })),
    ...sContracts.map((r) => ({ ...r, ck: "supplier_contract" })),
  ].filter((r) => ["ACTIVE", "EXPIRED"].includes(r.status));
  let contents = null;
  if (query.bin)
    contents = await api
      .get(`${Pc}/bins/${enc(query.bin)}/contents`)
      .catch((e) => ({ error: e.detail || e.message }));
  const price = [
    {
      name: "product_id",
      label: "Product",
      type: "lookup",
      required: true,
      options: opts(products, (p) => `${p.sku} ${p.name}`),
    },
    { name: "on_date", label: "On", type: "date", required: true, value: "today" },
    {
      name: "customer_id",
      label: "For customer (optional)",
      type: "lookup",
      options: opts(customers, (x) => x.name),
    },
  ];
  const renew = [
    {
      name: "contract",
      label: "Contract",
      type: "select",
      required: true,
      options: renewable.map((r) => ({
        value: `${r.ck}|${r.id}`,
        label: `${label(r.ck)}: ${recName(r)} (${label(r.status)}, ends ${date(r.data.end_date)})`,
      })),
    },
    { name: "new_end_date", label: "New end date", type: "date", required: true },
    { name: "value_minor", label: "New value (optional)", type: "money" },
  ];
  const binForm = [
    {
      name: "bin",
      label: "Bin",
      type: "select",
      required: true,
      options: opts(bins, (b) => recName(b)),
    },
    {
      name: "move",
      label: "Action",
      type: "select",
      required: true,
      options: [
        { value: "put", label: "Put stock in" },
        { value: "take", label: "Take stock out" },
      ],
    },
    {
      name: "product_id",
      label: "Product",
      type: "lookup",
      required: true,
      options: opts(products, (p) => `${p.sku} ${p.name}`),
    },
    { name: "qty", label: "Quantity", type: "number", required: true, min: 1 },
  ];
  const row = (r, extra) =>
    html`<li>
      ${recName(r)}
      ${r.data.destination ? html`<span class="muted">to ${r.data.destination}</span>` : ""}
      ${extra}
    </li>`;
  return {
    title: "Operations",
    company: c,
    tab: "operations",
    body: html`${pageHeader("Operations", {
        sub: "Ship what is ready, move stock between bins, look up a price and renew contracts.",
      })}
      <div id="ops-msg" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-dis">
        <h2 id="h-dis">Dispatches ready to ship (${dispatches.length})</h2>
        ${dispatches.length
          ? html`<ul class="plain">
                ${dispatches.map((r) =>
                  row(
                    r,
                    html`<button
                      class="btn"
                      type="button"
                      data-act="dispatch"
                      data-id="${r.id}"
                      data-name="${recName(r)}"
                    >
                      Dispatch today
                    </button>`,
                  ),
                )}
              </ul>
              <p class="hint">
                A dispatch must be picked and packed first; the server refuses it otherwise and says
                why.
              </p>`
          : html`<p class="hint">Nothing waiting. Plan a dispatch in Records.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-ret">
        <h2 id="h-ret">Purchase returns to ship back (${returns.length})</h2>
        ${returns.length
          ? html`<ul class="plain">
              ${returns.map((r) =>
                row(
                  r,
                  html`${r.data.qty} unit(s)
                    <button
                      class="btn"
                      type="button"
                      data-act="shipback"
                      data-id="${r.id}"
                      data-name="${recName(r)}"
                    >
                      Ship back today
                    </button>`,
                ),
              )}
            </ul>`
          : html`<p class="hint">No approved returns are waiting.</p>`}
      </section>
      ${panelForm({
        id: "f-bin",
        title: "Move stock in a bin",
        fields: binForm,
        currency: c.currency,
        submitText: "Move stock",
        hint: bins.length
          ? "Only stock already in the warehouse and not yet in a bin can be put in."
          : "No bins yet. Add locations and bins in Records.",
      })}
      ${bins.length
        ? html`<p>
            Bin contents:
            ${bins.map(
              (b) =>
                html`<a class="btn btn-quiet" href="#/c/${enc(c.id)}/operations?bin=${enc(b.id)}"
                  >${recName(b)}</a
                > `,
            )}
          </p>`
        : ""}
      ${contents
        ? html`<section class="panel" aria-labelledby="h-bc">
            <h2 id="h-bc">Bin contents</h2>
            ${contents.error ? notice("error", contents.error) : renderData(contents, c.currency)}
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-st">
        <h2 id="h-st">Stock by warehouse</h2>
        ${stock ? renderData(stock, c.currency) : html`<p class="hint">Not available to you.</p>`}
      </section>
      ${panelForm({
        id: "f-price",
        title: "Look up a price",
        fields: price,
        currency: c.currency,
        submitText: "Find the price",
        hint: "Shows the price list or promotion that applies on that day. Nothing is changed.",
      })}
      ${resultBox("price-result")}
      ${renewable.length
        ? panelForm({
            id: "f-renew",
            title: "Renew a contract",
            fields: renew,
            currency: c.currency,
            submitText: "Renew contract",
            hint: "The old contract becomes Renewed and a new one starts the next day.",
          })
        : html`<section class="panel">
            <h2>Renew a contract</h2>
            <p class="hint">No contract is active or expired.</p>
          </section>`}`,
    mount(root) {
      wireActions(
        root,
        {
          dispatch: async (d) => {
            if (
              !(await confirmAction(
                `Dispatch ${d.name} today? Stock leaves the warehouse and cannot be put back by this screen.`,
                { confirmText: "Dispatch" },
              ))
            )
              return false;
            await api.post(`${Pc}/dispatches/${enc(d.id)}/dispatch`, { date: today() });
            return "Dispatched.";
          },
          shipback: async (d) => {
            if (
              !(await confirmAction(`Ship ${d.name} back to the supplier today?`, {
                confirmText: "Ship back",
              }))
            )
              return false;
            await api.post(`${Pc}/purchase-returns/${enc(d.id)}/ship-back`, { date: today() });
            return "Shipped back.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      if (bins.length)
        mountForm(root, "#f-bin", binForm, c.currency, async (b) => {
          await api.post(`${Pc}/bins/${enc(b.bin)}/${b.move === "take" ? "take" : "put"}`, {
            product_id: b.product_id,
            qty: b.qty,
          });
          toast(b.move === "take" ? "Stock taken out." : "Stock put in.");
          ctx.refresh();
        });
      mountForm(root, "#f-price", price, c.currency, async (b) => {
        const r = await api.get(`${Pc}/sales/price`, b);
        showIn(
          root,
          "price-result",
          html`<section class="panel">
            <h2>Price</h2>
            ${renderData(r, c.currency)}
          </section>`,
        );
      });
      if (renewable.length)
        mountForm(root, "#f-renew", renew, c.currency, async (b) => {
          const [kind, id] = b.contract.split("|");
          const body = { new_end_date: b.new_end_date, kind };
          if (b.value_minor !== undefined) body.value_minor = b.value_minor;
          await api.post(`${Pc}/contracts/${enc(id)}/renew`, body);
          toast("Contract renewed.");
          ctx.refresh();
        });
    },
  };
}

// ============================================================================================ FE-ENT-02, FE-TEAM-05: inbox
export async function inbox(ctx) {
  const { api, company: c, query } = ctx,
    Pc = PC(c);
  const R = (kind, status) =>
    api.listAll(`${Pc}/records`, { kind, ...(status ? { status } : {}) }).catch(() => []);
  const unread = query.unread === "1";
  const [notes, openA, overdue, meetings, flows, rules] = await Promise.all([
    api.get(`${Pc}/notifications/mine`, unread ? { unread_only: "true" } : {}).catch(() => null),
    api.get(`${Pc}/actions/open`, { as_of: today() }).catch(() => null),
    api.get(`${Pc}/actions/overdue`, { today: today() }).catch(() => null),
    R("meeting"),
    R("workflow_instance", "RUNNING"),
    R("approval_rule", "ACTIVE"),
  ]);
  const held = meetings.filter((m) => ["SCHEDULED", "HELD"].includes(m.status));
  const types = [...new Set(rules.map((r) => r.data.document_type))];
  const minutes = [
    {
      name: "meeting",
      label: "Meeting",
      type: "select",
      required: true,
      options: held.map((m) => ({ value: m.id, label: `${recName(m)} (${label(m.status)})` })),
    },
    {
      name: "minutes",
      label: "Minutes",
      type: "textarea",
      required: true,
      hint: "What was decided and who does what. Recording minutes marks a scheduled meeting as held.",
    },
  ];
  const approver = [
    {
      name: "document_type",
      label: "Document",
      type: "select",
      required: true,
      options: (types.length
        ? types
        : ["PURCHASE_ORDER", "EXPENSE_CLAIM", "JOURNAL", "DISCOUNT", "LEAVE", "PAYMENT"]
      ).map((t) => ({ value: t, label: label(t) })),
    },
    { name: "amount_minor", label: "Amount", type: "money", required: true },
  ];
  const noteRows = asItems(notes);
  return {
    title: "Inbox and approvals",
    company: c,
    tab: "inbox",
    body: html`${pageHeader("Inbox and approvals", {
        sub: "What needs you: notifications, actions, meetings and running workflows.",
      })}
      <div id="inbox-msg" aria-live="polite"></div>
      <section class="panel" aria-labelledby="h-n">
        <h2 id="h-n">My notifications (${noteRows.length})</h2>
        <p>
          <a class="btn btn-quiet" href="#/c/${enc(c.id)}/inbox${unread ? "" : "?unread=1"}"
            >${unread ? "Show all" : "Show unread only"}</a
          >
        </p>
        ${notes
          ? table({
              caption: "Notifications",
              rows: noteRows,
              emptyText: unread ? "Nothing unread." : "No notifications.",
              columns: [
                {
                  label: "Message",
                  rowHeader: true,
                  render: (r) => r.data.text || r.data.title || r.data.message || recName(r),
                },
                { label: "When", render: (r) => dateTime(r.created_at || r.data.created_at) },
                {
                  label: "Status",
                  render: (r) =>
                    html`${statusBadge(r.status)}${r.status === "UNREAD"
                      ? html` <button
                          class="btn btn-quiet"
                          type="button"
                          data-act="note-read"
                          data-id="${r.id}"
                        >
                          Mark as read<span class="sr-only"> ${r.data.text || ""}</span>
                        </button>`
                      : ""}`,
                },
              ],
            })
          : html`<p class="hint">Not available to you.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-a">
        <h2 id="h-a">Action items</h2>
        <dl class="stats">
          ${stat("Open", openA?.open ?? 0)}${stat("Overdue", (overdue?.items || []).length)}
        </dl>
        ${(overdue?.items || []).length
          ? html`<ul class="plain">
              ${overdue.items.map(
                (r) =>
                  html`<li>
                    <strong>Overdue</strong> ${date(r.data.due_date)}: ${r.data.description}
                    <a href="#/c/${enc(c.id)}/records/${enc(r.id)}">Open</a>
                  </li>`,
              )}
            </ul>`
          : ""}
      </section>
      ${held.length
        ? panelForm({
            id: "f-min",
            title: "Record meeting minutes",
            fields: minutes,
            currency: c.currency,
            submitText: "Save minutes",
          })
        : html`<section class="panel">
            <h2>Meeting minutes</h2>
            <p class="hint">No meeting is scheduled or held. Add one in Records.</p>
          </section>`}
      <section class="panel" aria-labelledby="h-w">
        <h2 id="h-w">Running workflows (${flows.length})</h2>
        ${flows.length
          ? html`<ul class="plain">
              ${flows.map(
                (r) =>
                  html`<li>
                    ${r.data.subject_ref}
                    <span class="muted">stage: ${r.data.stage || "first"}</span>
                    <button class="btn" type="button" data-act="advance" data-id="${r.id}">
                      Complete this stage
                    </button>
                  </li>`,
              )}
            </ul>`
          : html`<p class="hint">No workflow is running.</p>`}
      </section>
      ${panelForm({
        id: "f-appr",
        title: "Who must approve?",
        fields: approver,
        currency: c.currency,
        submitText: "Find the approver",
        hint: "Reads the active approval rules. Nothing is changed.",
      })}
      ${resultBox("appr-result")}
      <section class="panel" aria-labelledby="h-e">
        <h2 id="h-e">Escalations</h2>
        <p class="hint">
          Raises an escalation for every open task, request or complaint that is older than a rule
          allows. It never raises the same one twice.
        </p>
        <button class="btn" type="button" id="run-esc">Run the escalation rules now</button
        >${resultBox("esc-result")}
      </section>`,
    mount(root) {
      if (held.length)
        mountForm(root, "#f-min", minutes, c.currency, async (b) => {
          await api.post(`${Pc}/meetings/${enc(b.meeting)}/minutes`, { minutes: b.minutes });
          toast("Minutes saved.");
          ctx.refresh();
        });
      wireActions(
        root,
        {
          advance: async (d) => {
            await api.post(`${Pc}/workflows/${enc(d.id)}/advance`, {});
            return "Stage completed.";
          },
          "note-read": async (d) => {
            await api.post(`${Pc}/records/${enc(d.id)}/transition`, { to_status: "READ" });
            return "Marked as read.";
          },
        },
        { onDone: () => ctx.refresh() },
      );
      mountForm(root, "#f-appr", approver, c.currency, async (b) => {
        const r = await api.get(`${Pc}/approvals/approver`, b);
        showIn(
          root,
          "appr-result",
          r && r.approver_role
            ? html`<section class="panel">
                <h2>Approver</h2>
                ${renderData(r, c.currency)}
              </section>`
            : notice("info", "No active rule covers that document and amount."),
        );
      });
      root.querySelector("#run-esc").addEventListener("click", async () => {
        try {
          const r = await api.post(`${Pc}/escalations/run`, {
            as_of: new Date().toISOString().slice(0, 19),
          });
          const n = asItems(r.created || r.items || r).length;
          showIn(
            root,
            "esc-result",
            notice("info", n ? `${n} escalation(s) raised.` : "Nothing needed escalating."),
          );
        } catch (e) {
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ============================================================================================ FE-LRN-01, FE-LRN-04: unit workspace and learning search
export async function learning(ctx) {
  const { api, query } = ctx;
  const progs = await api.listAll("/programmes").catch(() => []);
  const units = (
    await Promise.all(
      progs.map((p) =>
        api
          .listAll(`/programmes/${enc(p.id)}/units`)
          .catch(() => [])
          .then((us) => us.map((u) => ({ ...u, programme: p.name || p.title }))),
      ),
    ).catch(() => [])
  ).flat();
  const q = (query.q || "").trim();
  const found = q
    ? await api.get("/learning/search", { q }).catch((e) => ({ error: e.detail || e.message }))
    : null;
  return {
    title: "Learning",
    nav: "learning",
    body: html`${pageHeader("Learning", {
        sub: "Your units, what each one covers and how you are doing, and a search across learning materials and objectives. Notes on saved items are on the Reading and library page.",
      })}
      <form id="learn-search" class="inline-form" novalidate>
        ${field({
          id: "q",
          label: "Search learning materials and objectives",
          value: q,
          required: true,
        })}<button class="btn" type="submit">Search</button>
      </form>
      ${found
        ? html`<section class="panel" aria-labelledby="h-fr">
            <h2 id="h-fr">Results for "${q}"</h2>
            ${found.error ? notice("error", found.error) : renderData(found)}
          </section>`
        : ""}
      <section class="panel" aria-labelledby="h-un">
        <h2 id="h-un">Units</h2>
        ${table({
          caption: "Units",
          rows: units,
          emptyText: "No units yet.",
          columns: [
            {
              label: "Unit",
              rowHeader: true,
              render: (u) =>
                html`<a href="#/learning/units/${enc(u.id)}"
                  >${u.code ? u.code + " " : ""}${u.title || u.name}</a
                >`,
            },
            { label: "Programme", render: (u) => u.programme || "" },
          ],
        })}
      </section>`,
    mount(root) {
      root.querySelector("#learn-search")?.addEventListener("submit", (ev) => {
        ev.preventDefault();
        ctx.nav(`#/learning?q=${enc(new FormData(ev.target).get("q") || "")}`);
      });
    },
  };
}

export async function unitWorkspace(ctx) {
  const { api, me, params, query } = ctx;
  const student = query.student || me.user_id;
  const [cov, prog, reading] = await Promise.all([
    api.get(`/units/${enc(params.uid)}/objective-coverage`),
    api.get(`/students/${enc(student)}/learning-progress/${enc(params.uid)}`).catch(() => null),
    api.get(`/units/${enc(params.uid)}/reading`).catch(() => []),
  ]);
  const list = asItems(reading);
  return {
    title: "Unit workspace",
    nav: "learning",
    body: html`${pageHeader("Unit workspace", {
        sub: "Objectives, the materials and evidence behind each one, and your progress.",
        actions: html`<a class="btn btn-quiet" href="#/learning">All units</a>
          <a class="btn" href="#/reading?unit=${enc(params.uid)}">Reading list</a>`,
      })}
      <section class="panel" aria-labelledby="h-cov">
        <h2 id="h-cov">Objective coverage</h2>
        ${renderData(cov)}
      </section>
      <section class="panel" aria-labelledby="h-pr">
        <h2 id="h-pr">${student === me.user_id ? "My progress" : "Progress"}</h2>
        ${prog
          ? renderData(prog)
          : html`<p class="hint">Progress is not available to you for this unit.</p>`}
      </section>
      <section class="panel" aria-labelledby="h-rd">
        <h2 id="h-rd">Reading (${list.length})</h2>
        ${list.length
          ? html`<ul class="plain">
              ${list.map((i) => html`<li>${i.title}${i.required ? " (required)" : ""}</li>`)}
            </ul>`
          : html`<p class="hint">No reading list for this unit.</p>`}
      </section>`,
  };
}
