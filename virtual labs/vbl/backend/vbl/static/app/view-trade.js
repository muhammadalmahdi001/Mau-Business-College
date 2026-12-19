import { html } from "./html.js";
import { saveBlob, askText } from "./dom.js";
import {
  pageHeader,
  table,
  amount,
  asAtForm,
  pager,
  statusBadge,
  notice,
  stat,
  can,
} from "./components.js";
import { companyHref } from "./layout.js";
import { date, label, money, yearEnd, isIsoDate } from "./format.js";
import {
  customerSpecs,
  supplierSpecs,
  productSpecs,
  employeeSpecs,
  payrollSpecs,
  panelsHtml,
  wireSpecs,
  payrollActions,
  wirePayroll,
} from "./view-books.js";
import { moneyInForms, moneyOutForms, formPanels, mountFormPanels } from "./view-sales.js";
import {
  allocationSpecs,
  refundSpec,
  payrollAdjustSpec,
  specPanels,
  wireSpecPanels,
} from "./view-more.js";
import { wireActions } from "./forms.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;

// Fallback for shapes the screens don't know yet: shows every scalar field; *_minor fields as money.
export function autoTable(caption, rows, currency, linkFor) {
  if (!rows || !rows.length) return html`<p class="table-empty">Nothing to show yet.</p>`;
  const skip = new Set(["institution_id", "company_id", "id"]);
  const keys = Object.keys(rows[0]).filter(
    (k) =>
      !skip.has(k) &&
      rows.some((r) => r[k] === null || ["string", "number", "boolean"].includes(typeof r[k])),
  );
  const cols = keys.map((k, i) => ({
    label: label(k.replace(/_minor$/, "")),
    num: k.endsWith("_minor"),
    rowHeader: i === 0,
    render: (r) => {
      const v = r[k];
      if (k.endsWith("_minor")) return amount(v, currency);
      if (/(^|_)(date|at)$/.test(k)) return date(v);
      if (k === "status") return statusBadge(v);
      return i === 0 && linkFor
        ? html`<a href="${linkFor(r)}">${v}</a>`
        : v === null || v === undefined
          ? ""
          : String(v);
    },
  }));
  return table({ caption, columns: cols, rows });
}

export async function customers(ctx) {
  const { api, company: c } = ctx;
  const rows = await api.listAll(`${base(c)}/customers`);
  return {
    title: "Customers",
    company: c,
    tab: "customers",
    body: html`${pageHeader("Customers", { sub: `${rows.length} on file` })}
    ${table({
      caption: "Customers",
      rows,
      emptyText: "No customers yet.",
      columns: [
        { label: "Customer", key: "name", rowHeader: true },
        {
          label: "Credit limit",
          num: true,
          render: (r) => amount(r.credit_limit_minor, c.currency),
        },
        { label: "Owes you", num: true, render: (r) => amount(r.balance_minor, c.currency) },
        { label: "Terms", render: (r) => `${r.payment_terms_days} days` },
        { label: "Status", render: (r) => statusBadge(r.status) },
      ],
    })}${panelsHtml(customerSpecs(), c.currency)}`,
    mount: (root) => wireSpecs(root, customerSpecs(), ctx),
  };
}

export async function receivables(ctx) {
  const { api, company: c, query } = ctx;
  const as_at = isIsoDate(query.as_at) ? query.as_at : yearEnd();
  const [age, open, custs, accs] = await Promise.all([
    api.get(`${base(c)}/receivables/ageing`, { as_at }),
    api.get(`${base(c)}/receivables`, {
      limit: 25,
      offset: Math.max(0, parseInt(query.offset || "0", 10) || 0),
      party_id: query.party || undefined,
    }),
    api.listAll(`${base(c)}/customers`),
    api.listAll(`${base(c)}/accounts`),
  ]);
  const everything = await api.listAll(`${base(c)}/receivables`).catch(() => open.items);
  const specs = [
    ...moneyInForms(custs, accs, c.currency),
    ...allocationSpecs(everything, "receivables", c.currency),
    refundSpec(
      custs,
      accs,
      everything.filter((d) => d.doc_type === "CREDIT_NOTE"),
    ),
  ];
  const tot = (k) => age.rows.reduce((s, r) => s + (r[k] || 0), 0);
  const cols = [
    ["Current", "current"],
    ["1-30 days", "d1_30"],
    ["31-60 days", "d31_60"],
    ["61-90 days", "d61_90"],
    ["Over 90 days", "d90_plus"],
  ];
  return {
    title: "Receivables",
    company: c,
    tab: "receivables",
    body: html`${pageHeader("Receivables", {
        sub: "Who owes the company money, and for how long",
        actions: html`<a class="btn btn-quiet" href="#/c/${enc(c.id)}/payments"
            >Customer payments</a
          >
          <a class="btn btn-quiet" href="#/c/${enc(c.id)}/write-offs">Bad-debt write-offs</a>`,
      })}
      ${asAtForm({ action: companyHref(c.id, "/receivables"), as_at })}
      <section class="panel" aria-labelledby="h-age">
        <h2 id="h-age">Ageing at ${date(as_at)}</h2>
        ${table({
          caption: "Receivables ageing",
          rows: age.rows,
          emptyText: "No customer balances.",
          columns: [
            { label: "Customer", key: "party", rowHeader: true },
            ...cols.map(([l, k]) => ({
              label: l,
              num: true,
              render: (r) => amount(r[k], c.currency, { blankZero: true }),
            })),
            { label: "Total", num: true, render: (r) => amount(r.total_minor, c.currency) },
          ],
          foot: [
            "Totals",
            ...cols.map(([, k]) => amount(tot(k), c.currency)),
            amount(tot("total_minor"), c.currency),
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-open">
        <h2 id="h-open">Invoices and notes</h2>
        <form
          class="filter"
          method="get"
          action="#/c/${enc(c.id)}/receivables"
          id="party-filter"
          novalidate
        >
          <label for="party">Customer</label>
          <select id="party" name="party">
            <option value="">All customers</option>
            ${custs.map(
              (x) =>
                html`<option value="${x.id}" ${x.id === query.party ? html` selected` : ""}>
                  ${x.name}
                </option>`,
            )}
          </select>
          <button class="btn" type="submit">Show</button>${query.party
            ? html` <a class="btn btn-quiet" href="${companyHref(c.id, "/receivables", { as_at })}"
                >All customers</a
              >`
            : ""}
        </form>
        <p class="hint">
          A customer statement as a PDF is on
          <a href="${companyHref(c.id, "/exports")}">Exports and printouts</a>.
        </p>
        ${autoTable("Receivable documents", open.items, c.currency)}
        ${pager(open, (o) =>
          companyHref(c.id, "/receivables", { as_at, party: query.party, offset: o }),
        )}
      </section>
      ${specPanels(specs, c.currency)}`,
    mount: (root) => {
      wireSpecPanels(root, specs, ctx);
      root.querySelector("#party-filter")?.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const v = new FormData(ev.target).get("party");
        ctx.nav(companyHref(c.id, "/receivables", { as_at, party: v || undefined }));
      });
    },
  };
}

export async function suppliers(ctx) {
  const { api, company: c } = ctx;
  const rows = await api.listAll(`${base(c)}/suppliers`);
  return {
    title: "Suppliers",
    company: c,
    tab: "suppliers",
    body: html`${pageHeader("Suppliers", { sub: `${rows.length} on file` })}
    ${table({
      caption: "Suppliers",
      rows,
      emptyText: "No suppliers yet.",
      columns: [
        {
          label: "Supplier",
          rowHeader: true,
          render: (r) =>
            html`<a href="${companyHref(c.id, "/suppliers/" + enc(r.id))}">${r.name}</a>`,
        },
        { label: "Payment terms", render: (r) => `${r.payment_terms_days} days` },
        { label: "Lead time", render: (r) => `${r.lead_time_days} days` },
        { label: "Status", render: (r) => statusBadge(r.status) },
      ],
    })}${panelsHtml(supplierSpecs(), c.currency)}`,
    mount: (root) => wireSpecs(root, supplierSpecs(), ctx),
  };
}

export async function payables(ctx) {
  const { api, company: c, query } = ctx;
  const as_at = isIsoDate(query.as_at) ? query.as_at : yearEnd();
  const page = await api.get(`${base(c)}/payables`, {
    limit: 25,
    offset: Math.max(0, parseInt(query.offset || "0", 10) || 0),
  });
  const [exc, age] = await Promise.all([
    api.get(`${base(c)}/procurement/exceptions`).catch(() => null),
    api.get(`${base(c)}/payables/ageing`, { as_at }).catch(() => null),
  ]);
  const [sups, accs] = await Promise.all([
    api.listAll(`${base(c)}/suppliers`),
    api.listAll(`${base(c)}/accounts`),
  ]);
  const everything = await api.listAll(`${base(c)}/payables`).catch(() => page.items);
  const specs = [
    ...moneyOutForms(sups, accs),
    ...allocationSpecs(everything, "payables", c.currency),
  ];
  const list = Array.isArray(exc) ? exc : exc?.items || [],
    openExc = list.filter((x) => (x.status || "OPEN") === "OPEN"),
    mayResolve = can(ctx.me, "trade.approve");
  const cols = [
    ["Current", "current"],
    ["1-30 days", "d1_30"],
    ["31-60 days", "d31_60"],
    ["61-90 days", "d61_90"],
    ["Over 90 days", "d90_plus"],
  ];
  const tot = (k) => (age?.rows || []).reduce((s, r) => s + (r[k] || 0), 0);
  return {
    title: "Payables",
    company: c,
    tab: "payables",
    body: html`${pageHeader("Payables", { sub: "What the company owes its suppliers" })}
    ${exc
      ? openExc.length
        ? notice(
            "warn",
            `${openExc.length} purchasing exception${openExc.length === 1 ? "" : "s"} need${openExc.length === 1 ? "s" : ""} attention (three-way match differences, emergency and duplicate orders).`,
          )
        : notice("success", "No open purchasing exceptions.")
      : ""}
    ${list.length ? exceptionsPanel(list, mayResolve) : ""}
    ${age
      ? html`${asAtForm({ action: companyHref(c.id, "/payables"), as_at })}
          <section class="panel" aria-labelledby="h-page">
            <h2 id="h-page">Ageing at ${date(as_at)}</h2>
            ${table({
              caption: "Payables ageing",
              rows: age.rows,
              emptyText: "No supplier balances.",
              columns: [
                { label: "Supplier", key: "party", rowHeader: true },
                ...cols.map(([l, k]) => ({
                  label: l,
                  num: true,
                  render: (r) => amount(r[k], c.currency, { blankZero: true }),
                })),
                { label: "Total", num: true, render: (r) => amount(r.total_minor, c.currency) },
              ],
              foot: [
                "Totals",
                ...cols.map(([, k]) => amount(tot(k), c.currency)),
                amount(tot("total_minor"), c.currency),
              ],
            })}
          </section>`
      : ""}
    ${autoTable("Payable documents", page.items, c.currency)}${pager(page, (o) =>
      companyHref(c.id, "/payables", { offset: o }),
    )}${specPanels(specs, c.currency)}`,
    mount: (root) => {
      wireSpecPanels(root, specs, ctx);
      wireExceptionActions(root, ctx);
    },
  };
}

// FE-PRO-03: a purchasing exception stays on the list until someone who may approve purchases writes down why it is acceptable (the note is kept with the exception).
export function exceptionsPanel(list, mayResolve) {
  return html`<section class="panel" aria-labelledby="h-exc">
    <h2 id="h-exc">Purchasing exceptions</h2>
    ${table({
      caption: "Purchasing exceptions",
      rows: list,
      emptyText: "No purchasing exceptions.",
      columns: [
        { label: "Kind", rowHeader: true, render: (x) => label(x.code || "") },
        { label: "Detail", render: (x) => x.detail || "" },
        { label: "Status", render: (x) => statusBadge(x.status || "OPEN") },
        {
          label: "What was decided",
          render: (x) =>
            (x.status || "OPEN") === "OPEN"
              ? mayResolve
                ? html`<button class="btn" type="button" data-act="exc-resolve" data-id="${x.id}">
                    Resolve
                  </button>`
                : html`<span class="hint">Someone who approves purchases must resolve this.</span>`
              : x.resolution_note || "",
        },
      ],
    })}
  </section>`;
}
export function wireExceptionActions(root, ctx) {
  wireActions(
    root,
    {
      "exc-resolve": async (d) => {
        const note = await askText("Resolve this purchasing exception", {
          label: "Why is it acceptable, or what was done about it?",
          confirmText: "Resolve",
          multiline: true,
        });
        if (!note) return false;
        await ctx.api.post(`${base(ctx.company)}/purchasing/exceptions/${enc(d.id)}/resolve`, {
          resolution_note: note,
        });
        return "Exception resolved.";
      },
    },
    { onDone: () => ctx.refresh() },
  );
}

export async function inventory(ctx) {
  const { api, company: c } = ctx;
  const [products, val] = await Promise.all([
    api.listAll(`${base(c)}/products`),
    api.get(`${base(c)}/inventory/valuation`),
  ]);
  return {
    title: "Inventory",
    company: c,
    tab: "inventory",
    body: html`${pageHeader("Inventory", { sub: `${products.length} products` })}
      <p><a href="${companyHref(c.id, "/inventory/reorder")}">Items below reorder level</a></p>
      <dl class="stats">
        ${stat("Stock value", amount(val.total_value_minor, c.currency))}${stat(
          "Products",
          products.length,
        )}
      </dl>
      ${table({
        caption: "Products and stock on hand",
        rows: products,
        emptyText: "No products yet.",
        columns: [
          {
            label: "SKU",
            rowHeader: true,
            render: (p) =>
              html`<a href="${companyHref(c.id, "/inventory/" + enc(p.id))}">${p.sku}</a>`,
          },
          { label: "Product", key: "name" },
          { label: "Selling price", num: true, render: (p) => amount(p.price_minor, c.currency) },
          { label: "Average cost", num: true, render: (p) => amount(p.cost_minor, c.currency) },
          { label: "On hand", num: true, key: "stock_qty" },
          {
            label: "Stock value",
            num: true,
            render: (p) => amount(p.stock_value_minor, c.currency),
          },
          { label: "Reorder at", num: true, key: "reorder_level" },
        ],
      })}${panelsHtml(productSpecs(products), c.currency)}`,
    mount: (root) => wireSpecs(root, productSpecs(products), ctx),
  };
}

export async function people(ctx) {
  const { api, company: c } = ctx;
  const [staff, org] = await Promise.all([
    api.listAll(`${base(c)}/employees`),
    api.get(`${base(c)}/org`).catch(() => []),
  ]);
  const dept = new Map(),
    pos = new Map();
  for (const d of org || []) {
    dept.set(d.id, d.name);
    for (const p of d.positions || []) pos.set(p.id, p.title);
  }
  const total = staff.filter((e) => e.status === "ACTIVE").reduce((s, e) => s + e.salary_minor, 0);
  return {
    title: "People",
    company: c,
    tab: "people",
    body: html`${pageHeader("People", { sub: `${staff.length} employees` })}
    ${table({
      caption: "Employees",
      rows: staff,
      emptyText: "No employees yet.",
      columns: [
        {
          label: "Name",
          rowHeader: true,
          render: (e) => html`<a href="${companyHref(c.id, "/people/" + enc(e.id))}">${e.name}</a>`,
        },
        { label: "Department", render: (e) => dept.get(e.department_id) || "" },
        { label: "Position", render: (e) => pos.get(e.position_id) || "" },
        { label: "Monthly salary", num: true, render: (e) => amount(e.salary_minor, c.currency) },
        { label: "Status", render: (e) => statusBadge(e.status) },
      ],
      foot: ["Active payroll per month", "", "", amount(total, c.currency), ""],
    })}${panelsHtml(employeeSpecs(), c.currency)}`,
    mount: (root) => wireSpecs(root, employeeSpecs(), ctx),
  };
}

export async function payroll(ctx) {
  const { api, company: c } = ctx;
  const runs = await api.get(`${base(c)}/payroll/runs`);
  return {
    title: "Payroll",
    company: c,
    tab: "payroll",
    body: html`${pageHeader("Payroll runs")}
    ${runs.items.length
      ? autoTable("Payroll runs", runs.items, c.currency, (r) =>
          companyHref(c.id, "/payroll/" + enc(r.id)),
        )
      : html`<div class="empty">
          <h2>No payroll runs yet</h2>
          <p>
            A payroll run is drafted by one person and approved by another. Runs will be listed here
            once they exist.
          </p>
        </div>`}${panelsHtml(payrollSpecs(), c.currency)}`,
    mount: (root) => wireSpecs(root, payrollSpecs(), ctx),
  };
}

export async function payrollRun(ctx) {
  const { api, company: c, params } = ctx;
  const run = await api.get(`${base(c)}/payroll/runs/${enc(params.rid)}`);
  const lines = run.lines || run.payslips || [];
  const adj = run.status === "DRAFT" && lines.length ? [payrollAdjustSpec(run, c.currency)] : [];
  const head = Object.entries(run).filter(
    ([k, v]) =>
      ["string", "number"].includes(typeof v) && !/^(id|institution_id|company_id)$/.test(k),
  );
  return {
    title: "Payroll run",
    company: c,
    tab: "payroll",
    body: html`${pageHeader("Payroll run", {
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/payroll")}">All runs</a>
          <button class="btn" type="button" id="run-csv">Download register (CSV)</button>`,
      })}
      <div id="csv-msg" aria-live="polite"></div>
      <dl class="kv">
        ${head.map(
          ([k, v]) =>
            html`<div>
              <dt>${label(k.replace(/_minor$/, ""))}</dt>
              <dd>${k.endsWith("_minor") ? money(v, c.currency) : String(v)}</dd>
            </div>`,
        )}
      </dl>
      ${autoTable("Payroll lines", lines, c.currency)}${payrollActions(run)}${specPanels(
        adj,
        c.currency,
      )}`,
    mount: (root) => {
      wirePayroll(root, ctx, run);
      wireSpecPanels(root, adj, ctx);
      root.querySelector("#run-csv")?.addEventListener("click", async () => {
        try {
          saveBlob(
            await api.blob(`/export/${enc(c.id)}/payroll/${enc(run.id)}.csv`),
            `payroll-${String(run.id).slice(0, 8)}.csv`,
          );
        } catch (e) {
          root.querySelector("#csv-msg").innerHTML = notice(
            "error",
            e.detail || "Download failed.",
          ).toString();
        }
      });
    },
  };
}
