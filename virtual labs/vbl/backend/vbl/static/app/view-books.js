// Batch 36: petty cash, fixed assets, budgets, tax, bank reconciliation, payroll actions and master-data forms.
// Each button calls a route from api/routes_ops.py. The server decides who may do what and its message is shown as given.
import { html } from "./html.js";
import { pageHeader, table, notice, field, statusBadge, amount, stat } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { date, label, money } from "./format.js";
import { companyHref } from "./layout.js";
import { mountForm, panelForm, wireActions } from "./forms.js";
import { autoTable } from "./view-trade.js";
import { cashBudgetPanel } from "./view-batch47.js";
import { dayBefore } from "./helpers47.js";
import { transferSpec, taxPostingSpecs, disputeSpec } from "./view-more.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const D = { name: "date", label: "Date", type: "date", required: true, value: "today" };
const acctOpts = (accs, test) =>
  accs
    .filter((a) => a.active && test(a))
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));

// Generic: render a list of {id,title,fields,submit,call,done} panels and wire them.
const panels = (specs, cur) =>
  specs.map((s) =>
    panelForm({ id: s.id, title: s.title, fields: s.fields, currency: cur, submitText: s.submit }),
  );
function wirePanels(root, specs, ctx) {
  for (const s of specs)
    mountForm(root, "#" + s.id, s.fields, ctx.company.currency, async (b) => {
      const r = await s.call(ctx.api, ctx.company, b);
      toast(s.done);
      s.then ? s.then(ctx, r) : ctx.refresh();
    });
}
const page = (ctx, tab, title, sub, body, mount, actions) => ({
  title,
  company: ctx.company,
  tab,
  body: html`${pageHeader(title, { sub, actions })}${body}`,
  mount,
});

// ---- master data forms (used on customers, suppliers, inventory and people) ----------------------------------------------------------
export const customerSpecs = () => [
  {
    id: "f-cust",
    title: "Add a customer",
    submit: "Add customer",
    done: "Customer added.",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      { name: "credit_limit_minor", label: "Credit limit", type: "money" },
      {
        name: "payment_terms_days",
        label: "Payment terms (days)",
        type: "number",
        value: 30,
        min: 0,
      },
    ],
    call: (api, c, b) => api.post(`${base(c)}/customers`, b),
  },
];
export const supplierSpecs = () => [
  {
    id: "f-sup",
    title: "Add a supplier",
    submit: "Add supplier",
    done: "Supplier added.",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      {
        name: "payment_terms_days",
        label: "Payment terms (days)",
        type: "number",
        value: 30,
        min: 0,
      },
      { name: "lead_time_days", label: "Lead time (days)", type: "number", value: 7, min: 0 },
    ],
    call: (api, c, b) => api.post(`${base(c)}/suppliers`, b),
  },
];
export const productSpecs = (products) => [
  {
    id: "f-prod",
    title: "Add a product or service",
    submit: "Add product",
    done: "Product added.",
    fields: [
      { name: "sku", label: "SKU", type: "text", required: true },
      { name: "name", label: "Name", type: "text", required: true },
      { name: "price_minor", label: "Selling price", type: "money", required: true },
      { name: "cost_minor", label: "Cost", type: "money" },
      { name: "stock_qty", label: "Opening quantity", type: "number", min: 0 },
      {
        name: "kind",
        label: "Kind",
        type: "select",
        required: true,
        value: "PRODUCT",
        options: [
          { value: "PRODUCT", label: "Product" },
          { value: "SERVICE", label: "Service" },
        ],
      },
    ],
    call: (api, c, b) => api.post(`${base(c)}/products`, b),
  },
  {
    id: "f-count",
    title: "Count stock (books any shortage or surplus)",
    submit: "Record count",
    done: "Count recorded.",
    fields: [
      {
        name: "product_id",
        label: "Product",
        type: "lookup",
        required: true,
        options: products.map((p) => ({ value: p.id, label: `${p.sku} ${p.name}` })),
      },
      { name: "counted_qty", label: "Quantity counted", type: "number", required: true, min: 0 },
      D,
      { name: "reason", label: "Reason", type: "text", required: true },
    ],
    call: (api, c, b) =>
      api.post(`${base(c)}/inventory/counts`, b).then((r) => {
        if (r.variance_qty)
          toast(
            `Variance ${r.variance_qty > 0 ? "+" : ""}${r.variance_qty} units, ${money(r.variance_value_minor, c.currency)} booked.`,
          );
        return r;
      }),
  },
  {
    id: "f-reord",
    title: "Set a reorder level",
    submit: "Save",
    done: "Reorder level saved.",
    fields: [
      {
        name: "product_id",
        label: "Product",
        type: "lookup",
        required: true,
        options: products.map((p) => ({ value: p.id, label: `${p.sku} ${p.name}` })),
      },
      {
        name: "level",
        label: "Reorder when stock falls to",
        type: "number",
        required: true,
        min: 0,
      },
      { name: "qty", label: "Order quantity", type: "number", required: true, min: 0 },
    ],
    call: (api, c, b) =>
      api.put(`${base(c)}/products/${enc(b.product_id)}/reorder`, { level: b.level, qty: b.qty }),
  },
];
export const employeeSpecs = () => [
  {
    id: "f-emp",
    title: "Add an employee",
    submit: "Add employee",
    done: "Employee added.",
    fields: [
      { name: "name", label: "Name", type: "text", required: true },
      { name: "salary_minor", label: "Monthly salary", type: "money", required: true },
    ],
    call: (api, c, b) => api.post(`${base(c)}/employees`, b),
  },
];
export const payrollSpecs = () => [
  {
    id: "f-run",
    title: "Process a payroll run",
    submit: "Process payroll",
    done: "Draft payroll created. A different person approves it.",
    fields: [
      { name: "period_start", label: "Period start", type: "date", required: true },
      { name: "period_end", label: "Period end", type: "date", required: true },
    ],
    call: (api, c, b) => api.post(`${base(c)}/payroll/runs`, b),
    then: (ctx, r) => ctx.nav(companyHref(ctx.company.id, "/payroll/" + enc(r.id))),
  },
];
export const panelsHtml = panels;
export const wireSpecs = wirePanels;

// ---- payroll run actions ------------------------------------------------------------------------------------------------------
export function payrollActions(run) {
  const st = run.status;
  return html`${st === "DRAFT"
    ? panelForm({
        id: "f-appr",
        title: "Approve this run (books the expense and liabilities)",
        fields: [D],
        submitText: "Approve payroll",
        open: true,
      })
    : ""}
  ${st === "APPROVED"
    ? panelForm({
        id: "f-pay",
        title: "Pay this run from the bank",
        fields: [D],
        submitText: "Pay employees",
        open: true,
      })
    : ""}`;
}
export function wirePayroll(root, ctx, run) {
  const go = (p, done) => async (b) => {
    await ctx.api.post(`${base(ctx.company)}/payroll/runs/${enc(run.id)}/${p}`, b);
    toast(done);
    ctx.refresh();
  };
  mountForm(root, "#f-appr", [D], ctx.company.currency, go("approve", "Payroll approved."));
  mountForm(root, "#f-pay", [D], ctx.company.currency, go("pay", "Payroll paid."));
}

// ---- petty cash -----------------------------------------------------------------------------------------------------------------
export async function pettyCash(ctx) {
  const { api, company: c } = ctx;
  const [floats, staff] = await Promise.all([
    api.listAll(`${base(c)}/petty-cash/floats`),
    api.listAll(`${base(c)}/employees`),
  ]);
  const specs = [
    {
      id: "f-open",
      title: "Open an imprest float",
      submit: "Open float",
      done: "Float opened.",
      fields: [
        {
          name: "custodian_employee_id",
          label: "Custodian",
          type: "lookup",
          required: true,
          options: staff.map((e) => ({ value: e.id, label: e.name })),
        },
        { name: "imprest_minor", label: "Imprest amount", type: "money", required: true },
        D,
      ],
      call: (api2, co, b) => api2.post(`${base(co)}/petty-cash/floats`, b),
    },
  ];
  return page(
    ctx,
    "petty-cash",
    "Petty cash",
    "A float kept at a fixed amount: vouchers are paid from it, then it is topped back up from the bank.",
    html`${table({
      caption: "Petty cash floats",
      rows: floats,
      emptyText: "No floats yet.",
      columns: [
        {
          label: "Custodian",
          rowHeader: true,
          render: (f) =>
            html`<a href="${companyHref(c.id, "/petty-cash/" + enc(f.id))}"
              >${f.custodian_name}</a
            >`,
        },
        { label: "Imprest", num: true, render: (f) => amount(f.imprest_minor, c.currency) },
        { label: "Status", render: (f) => statusBadge(f.status) },
      ],
    })}${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
  );
}

export async function pettyCashFloat(ctx) {
  const { api, company: c, params } = ctx,
    P = `${base(c)}/petty-cash/floats/${enc(params.fid)}`;
  const [f, v, accs] = await Promise.all([
    api.get(P),
    api.listAll(`${P}/vouchers`),
    api.listAll(`${base(c)}/accounts`),
  ]);
  const specs = [
    {
      id: "f-vch",
      title: "Record a voucher",
      submit: "Record voucher",
      done: "Voucher recorded.",
      fields: [
        D,
        { name: "payee", label: "Paid to", type: "text", required: true },
        { name: "description", label: "What for", type: "text", required: true },
        {
          name: "category_account",
          label: "Expense account",
          type: "select",
          required: true,
          options: acctOpts(accs, (a) => a.type === "EXPENSE"),
        },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
      ],
      call: (a, co, b) => a.post(`${P}/vouchers`, b),
    },
    {
      id: "f-repl",
      title: "Replenish from the bank",
      submit: "Replenish",
      done: "Float replenished.",
      fields: [D],
      call: (a, co, b) => a.post(`${P}/replenish`, b),
    },
    {
      id: "f-cnt",
      title: "Count the cash in the box",
      submit: "Record count",
      done: "Count recorded.",
      fields: [
        { name: "counted_minor", label: "Cash counted", type: "money", required: true },
        D,
        { name: "reason", label: "Explanation of any difference", type: "text" },
      ],
      call: (a, co, b) => a.post(`${P}/counts`, b),
    },
  ];
  return page(
    ctx,
    "petty-cash",
    "Petty cash float",
    null,
    html`<dl class="kv">
        ${Object.entries(f)
          .filter(([, x]) => ["string", "number"].includes(typeof x))
          .map(
            ([k, x]) =>
              html`<div>
                <dt>${label(k.replace(/_minor$/, ""))}</dt>
                <dd>${k.endsWith("_minor") ? money(x, c.currency) : String(x)}</dd>
              </div>`,
          )}
      </dl>
      ${autoTable("Vouchers", v, c.currency)}${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
    html`<a class="btn btn-quiet" href="${companyHref(c.id, "/petty-cash")}">All floats</a>`,
  );
}

// ---- fixed assets ------------------------------------------------------------------------------------------------------------------
export async function assets(ctx) {
  const { api, company: c } = ctx;
  const [rows, accs] = await Promise.all([
    api.listAll(`${base(c)}/fixed-assets`),
    api.listAll(`${base(c)}/accounts`),
  ]);
  const specs = [
    {
      id: "f-acq",
      title: "Acquire an asset",
      submit: "Record acquisition",
      done: "Asset acquired.",
      fields: [
        { name: "code", label: "Asset code", type: "text", required: true },
        { name: "name", label: "Name", type: "text", required: true },
        {
          name: "category",
          label: "Category",
          type: "text",
          required: true,
          hint: "For example Equipment, Vehicles.",
        },
        {
          name: "acquired_date",
          label: "Acquired on",
          type: "date",
          required: true,
          value: "today",
        },
        { name: "cost_minor", label: "Cost", type: "money", required: true },
        {
          name: "useful_life_months",
          label: "Useful life (months)",
          type: "number",
          required: true,
          min: 1,
        },
        { name: "residual_minor", label: "Residual value", type: "money" },
        {
          name: "funding_account",
          label: "Paid from",
          type: "select",
          required: true,
          value: "1000",
          options: acctOpts(accs, (a) => /^1[01]/.test(a.code)),
        },
      ],
      call: (a, co, b) => a.post(`${base(co)}/fixed-assets`, b),
    },
    {
      id: "f-dep",
      title: "Run depreciation to a month end",
      submit: "Run depreciation",
      done: "Depreciation posted.",
      fields: [{ name: "period_end", label: "Month end", type: "date", required: true }],
      call: (a, co, b) => a.post(`${base(co)}/fixed-assets/depreciation`, b),
    },
  ];
  return page(
    ctx,
    "assets",
    "Fixed assets",
    `${rows.length} on the register`,
    html`${autoTable("Fixed asset register", rows, c.currency, (r) =>
      companyHref(c.id, "/assets/" + enc(r.id)),
    )}${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
  );
}

export async function asset(ctx) {
  const { api, company: c, params } = ctx,
    P = `${base(c)}/fixed-assets/${enc(params.aid)}`;
  const [a, sched, accs, org] = await Promise.all([
    api.get(P),
    api.get(`${P}/schedule`).catch(() => null),
    api.listAll(`${base(c)}/accounts`),
    api.get(`${base(c)}/org`).catch(() => []),
  ]);
  const depts = Array.isArray(org) ? org : org?.items || [];
  const specs =
    a.status === "ACTIVE"
      ? [
          ...(depts.length > 1 ? [transferSpec(a, depts)] : []),
          {
            id: "f-disp",
            title: "Dispose of this asset",
            submit: "Dispose",
            done: "Asset disposed; gain or loss booked.",
            fields: [
              D,
              { name: "proceeds_minor", label: "Sale proceeds", type: "money" },
              {
                name: "proceeds_account",
                label: "Proceeds received into",
                type: "select",
                required: true,
                value: "1000",
                options: acctOpts(accs, (x) => /^1[01]/.test(x.code)),
              },
            ],
            call: (api2, co, b) => api2.post(`${P}/dispose`, b),
          },
        ]
      : [];
  const rows = Array.isArray(sched) ? sched : sched?.rows || sched?.schedule || [];
  return page(
    ctx,
    "assets",
    `Asset ${a.code}`,
    a.name,
    html`<dl class="kv">
        ${Object.entries(a)
          .filter(([, x]) => ["string", "number"].includes(typeof x))
          .map(
            ([k, x]) =>
              html`<div>
                <dt>${label(k.replace(/_minor$/, ""))}</dt>
                <dd>${k.endsWith("_minor") ? money(x, c.currency) : String(x)}</dd>
              </div>`,
          )}
      </dl>
      <h2>Depreciation schedule</h2>
      ${autoTable("Depreciation schedule", rows, c.currency)}${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
    html`<a class="btn btn-quiet" href="${companyHref(c.id, "/assets")}">All assets</a>`,
  );
}

// ---- budgets ---------------------------------------------------------------------------------------------------------------------------
export function parseBudgetLines(text, currency) {
  const out = [];
  for (const [i, line] of String(text).split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const m = /^\s*([^\s,;:]+)\s*[,;:\t ]\s*([\d,]+(?:\.\d+)?)\s*$/.exec(line);
    if (!m)
      throw new Error(
        `Line ${i + 1}: write an account code, a comma and an amount, for example 6000, 1,200.00`,
      );
    const minor = Math.round(
      parseFloat(m[2].replace(/,/g, "")) * (currency === "UGX" || currency === "JPY" ? 1 : 100),
    );
    out.push({ account: m[1], amount_minor: minor });
  }
  if (!out.length) throw new Error("Add at least one budget line.");
  return out;
}

export async function budgets(ctx) {
  const { api, company: c } = ctx;
  const rows = await api.listAll(`${base(c)}/budgets`);
  const specs = [
    {
      id: "f-bud",
      title: "Create a budget",
      submit: "Create budget",
      done: "Budget created as a draft.",
      fields: [
        {
          name: "type",
          label: "Type",
          type: "select",
          required: true,
          options: ["SALES", "PURCHASES", "EXPENSE", "CASH"].map((t) => ({
            value: t,
            label: label(t),
          })),
        },
        { name: "name", label: "Name", type: "text", required: true },
        { name: "period_start", label: "From", type: "date", required: true },
        { name: "period_end", label: "To", type: "date", required: true },
        {
          name: "lines",
          label: "Lines: one per row, account code then amount",
          type: "textarea",
          required: true,
          hint: "For example: 6000, 120,000.00",
        },
      ],
      call: (a, co, b) =>
        a.post(`${base(co)}/budgets`, { ...b, lines: parseBudgetLines(b.lines, co.currency) }),
      then: (x, r) => x.nav(companyHref(x.company.id, "/budgets/" + enc(r.id))),
    },
  ];
  return page(
    ctx,
    "budgets",
    "Budgets",
    "A budget is drafted, approved by staff, then compared with what actually happened.",
    html`${autoTable("Budgets", rows, c.currency, (r) =>
      companyHref(c.id, "/budgets/" + enc(r.id)),
    )}${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
    html`<a class="btn btn-primary" href="${companyHref(c.id, "/budgets/cash")}"
      >Plan a cash budget</a
    >`,
  );
}

export async function budget(ctx) {
  const { api, company: c, params } = ctx,
    P = `${base(c)}/budgets/${enc(params.bid)}`;
  const [b, v] = await Promise.all([api.get(P), api.get(`${P}/variance`).catch(() => null)]);
  const tb =
    b.type === "CASH"
      ? await api
          .get(`${base(c)}/trial-balance`, { as_at: dayBefore(b.period_start) })
          .catch(() => null)
      : null; // FE-BUD-01: opening cash
  const specs =
    b.status === "DRAFT"
      ? [
          {
            id: "f-bl",
            title: "Change a line",
            submit: "Save line",
            done: "Line changed.",
            fields: [
              { name: "account", label: "Account code", type: "text", required: true },
              { name: "amount_minor", label: "New amount", type: "money", required: true },
            ],
            call: (a, co, x) => a.put(`${P}/lines`, x),
          },
        ]
      : [];
  return page(
    ctx,
    "budgets",
    b.name,
    `${label(b.type)} budget, ${date(b.period_start)} to ${date(b.period_end)} ${b.status}`,
    html` ${b.status === "DRAFT"
        ? html`<p>
            <button class="btn btn-primary" id="approve-bud" type="button">Approve budget</button>
            <span class="hint">Staff approve budgets.</span>
          </p>`
        : ""}
      ${b.type === "CASH" ? cashBudgetPanel(b, v, c.currency, tb) : ""}
      <h2>Lines</h2>
      ${autoTable("Budget lines", b.lines, c.currency)}
      ${v
        ? html`<h2>Against actual</h2>
            ${table({
              caption: "Variance",
              rows: v.rows,
              columns: [
                { label: "Account", rowHeader: true, render: (r) => `${r.account} ${r.name}` },
                { label: "Budget", num: true, render: (r) => amount(r.budget_minor, c.currency) },
                { label: "Actual", num: true, render: (r) => amount(r.actual_minor, c.currency) },
                {
                  label: "Variance",
                  num: true,
                  render: (r) => amount(r.variance_minor, c.currency),
                },
                { label: "", render: (r) => (r.favorable ? "Favourable" : "Adverse") },
              ],
              foot: [
                "Total",
                amount(v.total_budget_minor, c.currency),
                amount(v.total_actual_minor, c.currency),
                amount(v.total_variance_minor, c.currency),
                "",
              ],
            })}`
        : ""}
      ${panels(specs, c.currency)}`,
    (root) => {
      wirePanels(root, specs, ctx);
      root.querySelector("#approve-bud")?.addEventListener("click", async (ev) => {
        ev.target.disabled = true;
        try {
          await ctx.api.post(`${P}/approve`, {});
          toast("Budget approved.");
          ctx.refresh();
        } catch (e) {
          ev.target.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
    html`<a class="btn btn-quiet" href="${companyHref(c.id, "/budgets")}">All budgets</a>`,
  );
}

// ---- tax -----------------------------------------------------------------------------------------------------------------------------------
export async function tax(ctx) {
  const { api, company: c, query } = ctx;
  const [codes, accs] = await Promise.all([
    api.listAll(`${base(c)}/tax/codes`),
    api.listAll(`${base(c)}/accounts`),
  ]);
  const from = query.from || `${new Date().getFullYear()}-01-01`,
    to = query.to || `${new Date().getFullYear()}-12-31`;
  const rep = codes.length
    ? await api.get(`${base(c)}/tax/liability`, { from_date: from, to_date: to }).catch(() => null)
    : null;
  const specs = [
    {
      id: "f-tc",
      title: "Create a tax code",
      submit: "Create tax code",
      done: "Tax code created.",
      fields: [
        { name: "code", label: "Code", type: "text", required: true, hint: "For example VAT16." },
        { name: "name", label: "Name", type: "text", required: true },
        {
          name: "category",
          label: "Category",
          type: "select",
          required: true,
          options: ["STANDARD", "ZERO_RATED", "EXEMPT"].map((x) => ({ value: x, label: label(x) })),
        },
        {
          name: "direction",
          label: "Direction",
          type: "select",
          required: true,
          options: [
            { value: "OUTPUT", label: "Output (tax collected on sales)" },
            { value: "INPUT", label: "Input (tax paid on purchases)" },
          ],
        },
        {
          name: "control_account",
          label: "Control account",
          type: "select",
          required: true,
          options: acctOpts(accs, (a) => a.type === "LIABILITY" || a.type === "ASSET"),
        },
      ],
      call: (a, co, b) => a.post(`${base(co)}/tax/codes`, b),
    },
    {
      id: "f-tr",
      title: "Set a rate",
      submit: "Set rate",
      done: "Rate set.",
      fields: [
        {
          name: "tax_code",
          label: "Tax code",
          type: "select",
          required: true,
          options: codes.map((t) => ({ value: t.code, label: `${t.code} ${t.name}` })),
        },
        {
          name: "rate_bp",
          label: "Rate in basis points",
          type: "number",
          required: true,
          min: 0,
          hint: "1600 means 16%.",
        },
        { name: "effective_from", label: "From", type: "date", required: true, value: "today" },
      ],
      call: (a, co, b) =>
        a.post(`${base(co)}/tax/codes/${enc(b.tax_code)}/rates`, {
          rate_bp: b.rate_bp,
          effective_from: b.effective_from,
        }),
    },
    {
      id: "f-tcomp",
      title: "Work out tax on an amount (does not post)",
      submit: "Calculate",
      done: "Calculated.",
      fields: [
        {
          name: "tax_code",
          label: "Tax code",
          type: "select",
          required: true,
          options: codes.map((t) => ({ value: t.code, label: t.code })),
        },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        {
          name: "mode",
          label: "The amount is",
          type: "select",
          required: true,
          options: [
            { value: "EXCLUSIVE", label: "before tax" },
            { value: "INCLUSIVE", label: "including tax" },
          ],
        },
        { name: "as_at", label: "As at", type: "date", required: true, value: "today" },
      ],
      call: (a, co, b) => a.post(`${base(co)}/tax/compute`, b),
      then: (x, r) => {
        const el = document.getElementById("tax-result");
        if (el)
          el.textContent = `Tax ${money(r.tax_minor, x.company.currency)}; net ${money(r.net_minor, x.company.currency)}; gross ${money(r.gross_minor, x.company.currency)}.`;
      },
    },
  ];
  specs.push(...taxPostingSpecs(codes, accs));
  return page(
    ctx,
    "tax",
    "Tax",
    "Rates change over time: each rate applies from its start date.",
    html` ${autoTable("Tax codes", codes, c.currency)}
      <p id="tax-result" class="check" role="status" aria-live="polite"></p>
      <h2>Liability ${date(from)} to ${date(to)}</h2>
      ${rep
        ? autoTable(
            "Tax liability",
            rep.rows || rep.codes || (Array.isArray(rep) ? rep : []),
            c.currency,
          )
        : html`<p class="table-empty">Create a tax code to see liabilities.</p>`}
      ${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
  );
}

// ---- bank reconciliation -------------------------------------------------------------------------------------------------------------------
export async function bank(ctx) {
  const { api, company: c } = ctx;
  const accs = await api.listAll(`${base(c)}/accounts`);
  const specs = [
    {
      id: "f-gen",
      title: "Practise: generate a bank statement from the cashbook",
      submit: "Generate statement and start reconciling",
      done: "Statement generated.",
      fields: [
        {
          name: "account_code",
          label: "Bank account",
          type: "select",
          required: true,
          value: "1000",
          options: acctOpts(accs, (a) => /^1[01]/.test(a.code)),
        },
        { name: "period_start", label: "From", type: "date", required: true },
        { name: "period_end", label: "To", type: "date", required: true },
        {
          name: "seed",
          label: "Seed",
          type: "number",
          required: true,
          value: 7,
          hint: "The same seed gives the same statement.",
        },
      ],
      call: async (a, co, b) => {
        const s = await a.post(`${base(co)}/bank/statements/generate`, b);
        return a.post(`${base(co)}/bank/reconciliations`, { statement_id: s.id });
      },
      then: (x, r) => x.nav(companyHref(x.company.id, "/bank/" + enc(r.id))),
    },
  ];
  return page(
    ctx,
    "bank",
    "Bank reconciliation",
    "Match the bank's lines to your cashbook, explain what is left, then submit.",
    html`${notice(
        "info",
        "Generating a statement needs at least three cashbook entries in the period.",
      )}
      <p><a href="${companyHref(c.id, "/bank/disputes")}">Bank disputes</a></p>
      ${panels(specs, c.currency)}`,
    (root) => wirePanels(root, specs, ctx),
  );
}

export function matchSelection(root) {
  const ids = (kind) =>
    [...root.querySelectorAll(`input[data-pick="${kind}"]:checked`)].map((i) => i.value);
  return { bank_line_ids: ids("BANK"), ledger_line_ids: ids("BOOK") };
}

export async function reconciliation(ctx) {
  const { api, company: c, params } = ctx,
    P = `${base(c)}/bank/reconciliations/${enc(params.rid)}`;
  const v = await api.get(P),
    draft = v.reconciliation.status === "DRAFT";
  const disp = disputeSpec(v);
  const lines = (rows, kind) =>
    table({
      caption: kind === "BANK" ? "Bank statement lines" : "Cashbook lines",
      rows,
      emptyText: "None.",
      columns: [
        ...(draft
          ? [
              {
                label: "Pick",
                render: (r) =>
                  r.group
                    ? ""
                    : html`<input
                        type="checkbox"
                        data-pick="${kind}"
                        value="${r.id}"
                        aria-label="Pick ${kind === "BANK"
                          ? "bank"
                          : "cashbook"} line ${r.line_no ?? ""} ${r.description || ""}"
                      />`,
              },
            ]
          : []),
        { label: "Date", rowHeader: true, render: (r) => date(r.date) },
        { label: "Description", render: (r) => r.description || r.memo || "" },
        { label: "Amount", num: true, render: (r) => amount(r.amount_minor, c.currency) },
        {
          label: "Matched",
          render: (r) =>
            r.group
              ? html`group ${r.group}
                ${draft
                  ? html`<button
                      class="btn btn-quiet"
                      type="button"
                      data-act="unmatch"
                      data-group="${r.group}"
                    >
                      Undo
                    </button>`
                  : ""}`
              : "",
        },
      ],
    });
  return page(
    ctx,
    "bank",
    "Reconcile the bank",
    `${label(v.reconciliation.status)}. Statement closing balance ${money(v.statement_closing_minor, c.currency)}.`,
    html` <section class="panel">
        <h2>Bank statement</h2>
        ${lines(v.bank_lines, "BANK")}
      </section>
      <section class="panel">
        <h2>Cashbook</h2>
        ${lines(v.book_lines, "BOOK")}
      </section>
      ${draft
        ? html`<div class="actions">
              <button class="btn btn-primary" type="button" data-act="match">
                Match the ticked lines
              </button>
              <button class="btn" type="button" data-act="submit">Submit the reconciliation</button>
            </div>
            <p class="hint">
              Tick lines on both sides whose amounts agree, then match them. Whatever is left
              unmatched becomes your reconciling items.
            </p>`
        : ""}
      ${disp ? panels([disp], c.currency) : ""}`,
    (root) => {
      if (disp) wirePanels(root, [disp], ctx);
      wireActions(
        root,
        {
          match: async () => {
            const g = await ctx.api.post(`${P}/match`, matchSelection(root));
            return `Matched as group ${g}.`;
          },
          unmatch: async (d) => {
            await ctx.api.post(`${P}/unmatch`, { group_no: parseInt(d.group, 10) });
            return "Match undone.";
          },
          submit: async () => {
            if (
              !(await confirmAction(
                "Submitting locks the reconciliation. Unmatched items are written up as adjustments.",
                { confirmText: "Submit", danger: false },
              ))
            )
              return false;
            const r = await ctx.api.post(`${P}/submit`, {});
            return `Submitted. ${r?.adjusted_bank_minor !== undefined ? "Adjusted balance " + money(r.adjusted_bank_minor, c.currency) + "." : ""}`;
          },
        },
        { onDone: () => ctx.refresh() },
      );
    },
    html`<a class="btn btn-quiet" href="${companyHref(c.id, "/bank/disputes")}">Disputes</a>
      <a class="btn btn-quiet" href="${companyHref(c.id, "/bank")}">Back</a>`,
  );
}
