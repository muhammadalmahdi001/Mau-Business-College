// Batch 55: screens for the routes the batch 54 audit found with no screen at all. Same pattern as batch 54's "More actions": one table describes
// every action; each opens as a form (ids chosen from lists where a list exists), sends, and shows what the server answered.
// Company tools: /c/:cid/more-tools. Platform tools (videos, email preview, flags, portal course map): /admin/more-tools.
import { html } from "./html.js";
import { pageHeader, notice, can } from "./components.js";
import { toast } from "./dom.js";
import { panelForm, mountForm } from "./forms.js";
import { renderData } from "./view-batch41.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const rows = (r) => (Array.isArray(r) ? r : r?.items || []);
const opts = (list, text) => rows(list).map((x) => ({ value: x.id, label: text(x) }));
const D = (name = "date", label = "Date") => ({
  name,
  label,
  type: "date",
  required: true,
  value: "today",
});
const id = (name, label, options) =>
  options && options.length
    ? { name, label, type: "lookup", options, required: true }
    : { name, label, required: true, hint: "Paste the id from the record's address." };

export function companyActions(lk = {}) {
  const O = (k) => lk[k] || [];
  return [
    {
      id: "poacct",
      group: "Purchasing",
      title: "Accounting view of a purchase order",
      method: "GET",
      path: (b) => `/purchase-orders/${enc(b.po_id)}/accounting`,
      omit: ["po_id"],
      fields: [id("po_id", "Purchase order", O("orders"))],
    },
    {
      id: "payst",
      group: "Purchasing",
      title: "Supplier statement",
      method: "GET",
      path: () => "/payables/statement",
      fields: [
        id("party_id", "Supplier", O("suppliers")),
        { ...D("from_date", "From"), value: "" },
        D("to_date", "To"),
      ],
    },
    {
      id: "supeval",
      group: "Purchasing",
      title: "Score a supplier (1 to 5 each)",
      method: "POST",
      path: (b) => `/suppliers/${enc(b.supplier_id)}/evaluations`,
      omit: ["supplier_id"],
      fields: [
        id("supplier_id", "Supplier", O("suppliers")),
        ...["price", "quality", "delivery", "service"].map((k) => ({
          name: `${k}_score`,
          label: `${k[0].toUpperCase()}${k.slice(1)}`,
          type: "number",
          min: 1,
          required: true,
        })),
        { name: "notes", label: "Notes", type: "textarea" },
      ],
    },
    {
      id: "supedit",
      group: "Purchasing",
      title: "Edit a supplier (leave blank what stays the same)",
      method: "PUT",
      path: (b) => `/suppliers/${enc(b.supplier_id)}`,
      omit: ["supplier_id"],
      fields: [
        id("supplier_id", "Supplier", O("suppliers")),
        { name: "name", label: "Name" },
        { name: "payment_terms_days", label: "Payment terms (days)", type: "number" },
        { name: "lead_time_days", label: "Lead time (days)", type: "number" },
      ],
    },
    {
      id: "prodedit",
      group: "Stock and CRM",
      title: "Edit a product's name or price (leave blank what stays the same)",
      method: "PUT",
      path: (b) => `/products/${enc(b.product_id)}`,
      omit: ["product_id"],
      fields: [
        id("product_id", "Product", O("products")),
        { name: "name", label: "Name" },
        { name: "price_minor", label: "Selling price", type: "money" },
      ],
    },
    {
      id: "rfqeval",
      group: "Purchasing",
      title: "Rank the quotes of an RFQ",
      method: "GET",
      path: (b) => `/purchasing/rfqs/${enc(b.rfq_id)}/evaluation`,
      omit: ["rfq_id"],
      fields: [
        id("rfq_id", "RFQ", O("rfqrecs")),
        {
          name: "w_price",
          label: "Weight: price",
          type: "number",
          min: 0,
          value: "50",
          hint: "The three weights must add up to 100.",
        },
        { name: "w_delivery", label: "Weight: delivery", type: "number", min: 0, value: "25" },
        { name: "w_quality", label: "Weight: quality", type: "number", min: 0, value: "25" },
      ],
    },
    {
      id: "fraud",
      group: "Purchasing",
      title: "Open cases for procurement red flags",
      method: "POST",
      path: () => "/procurement/fraud-cases/raise",
      fields: [D("from_date", "From"), D("to_date", "To")],
    },
    {
      id: "expclaim",
      group: "Payments",
      title: "Pay an approved expense claim",
      method: "POST",
      path: (b) => `/expense-claims/${enc(b.claim_id)}/pay`,
      omit: ["claim_id"],
      fields: [
        id("claim_id", "Expense claim", O("claims")),
        D(),
        { name: "expense_account", label: "Expense account code", required: true, value: "6200" },
        { name: "bank_account", label: "Bank account code" },
      ],
    },
    {
      id: "projexp",
      group: "Payments",
      title: "Pay a project expense",
      method: "POST",
      path: (b) => `/projects/expenses/${enc(b.record_id)}/pay`,
      omit: ["record_id"],
      fields: [
        id("record_id", "Project expense", O("projexp")),
        D(),
        { name: "expense_account", label: "Expense account code" },
        { name: "bank_account", label: "Bank account code" },
      ],
    },
    {
      id: "payrun",
      group: "Payments",
      title: "Pay an approved payroll run",
      method: "POST",
      path: (b) => `/payroll/runs/${enc(b.run_id)}/pay`,
      omit: ["run_id"],
      fields: [
        id("run_id", "Payroll run", O("runs")),
        D(),
        { name: "bank_account", label: "Bank account code" },
      ],
    },
    {
      id: "subrun",
      group: "Payments",
      title: "Invoice every subscription that is due",
      method: "POST",
      path: () => "/billing/subscriptions/run",
      fields: [D("as_of", "As of"), { name: "revenue_account", label: "Revenue account code" }],
    },
    {
      id: "cashbook",
      group: "Bank and cash",
      title: "Cashbook of a bank account",
      method: "GET",
      path: () => "/bank/cashbook",
      fields: [
        { name: "account_code", label: "Account code", required: true, value: "1000" },
        { name: "from_date", label: "From", type: "date" },
        { name: "to_date", label: "To", type: "date" },
      ],
    },
    {
      id: "stmt",
      group: "Bank and cash",
      title: "Open a bank statement",
      method: "GET",
      path: (b) => `/bank/statements/${enc(b.statement_id)}`,
      omit: ["statement_id"],
      fields: [id("statement_id", "Statement", O("statements"))],
    },
    {
      id: "imprest",
      group: "Bank and cash",
      title: "Change a petty-cash imprest",
      method: "PUT",
      path: (b) => `/petty-cash/floats/${enc(b.float_id)}/imprest`,
      omit: ["float_id"],
      fields: [
        id("float_id", "Float", O("floats")),
        { name: "new_imprest_minor", label: "New imprest", type: "money", required: true },
        D(),
      ],
    },
    {
      id: "tacct",
      group: "Bank and cash",
      title: "Close or reopen a treasury account",
      method: "PUT",
      path: (b) => `/treasury/accounts/${enc(b.account_id)}/status`,
      omit: ["account_id"],
      fields: [
        id("account_id", "Treasury account", O("taccts")),
        {
          name: "status",
          label: "Status",
          type: "select",
          required: true,
          options: [
            { value: "ACTIVE", label: "Active" },
            { value: "CLOSED", label: "Closed" },
          ],
        },
      ],
    },
    {
      id: "receipt",
      group: "Bank and cash",
      title: "Schedule an expected receipt",
      method: "POST",
      path: () => "/treasury/schedules/receipts",
      fields: [
        { name: "account_code", label: "Bank account code", required: true, value: "1000" },
        { name: "contra_account_code", label: "Other account code", required: true },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        D("due_date", "Due"),
        { name: "description", label: "Description", required: true },
        { name: "counterparty", label: "From whom" },
      ],
    },
    {
      id: "partybal",
      group: "Ledgers and tax",
      title: "Balance of one customer or supplier",
      method: "GET",
      path: (b) => `/ledgers/${b.ledger}/parties/${enc(b.party_id)}/balance`,
      omit: ["ledger", "party_id"],
      fields: [
        {
          name: "ledger",
          label: "Ledger",
          type: "select",
          required: true,
          options: [
            { value: "AR", label: "Customers (AR)" },
            { value: "AP", label: "Suppliers (AP)" },
          ],
        },
        id("party_id", "Customer or supplier id"),
      ],
    },
    {
      id: "taxtx",
      group: "Ledgers and tax",
      title: "One tax transaction",
      method: "GET",
      path: (b) => `/tax/transactions/${enc(b.tax_transaction_id)}`,
      omit: ["tax_transaction_id"],
      fields: [id("tax_transaction_id", "Tax transaction id")],
    },
    {
      id: "taxcal",
      group: "Ledgers and tax",
      title: "Statutory filing calendar",
      method: "GET",
      path: () => "/tax/calendar",
      fields: [{ name: "year", label: "Year", type: "number", min: 2000 }],
    },
    {
      id: "fycur",
      group: "Ledgers and tax",
      title: "The current fiscal year",
      method: "GET",
      path: () => "/fiscal-years/current",
      fields: [],
    },
    {
      id: "fyset",
      group: "Ledgers and tax",
      title: "Mark a fiscal year as current",
      method: "PUT",
      path: (b) => `/fiscal-years/${enc(b.fiscal_year_id)}/current`,
      omit: ["fiscal_year_id"],
      fields: [id("fiscal_year_id", "Fiscal year", O("years"))],
    },
    {
      id: "fysum",
      group: "Ledgers and tax",
      title: "Summary of a fiscal year",
      method: "GET",
      path: (b) => `/fiscal-years/${enc(b.fiscal_year_id)}/summary`,
      omit: ["fiscal_year_id"],
      fields: [id("fiscal_year_id", "Fiscal year", O("years"))],
    },
    {
      id: "mgmt",
      group: "Reports",
      title: "Management accounting report",
      method: "GET",
      path: () => "/management/report",
      fields: [D("from_date", "From"), D("to_date", "To")],
    },
    {
      id: "approvals",
      group: "Reports",
      title: "Does a role satisfy the approval matrix?",
      method: "GET",
      path: () => "/approvals/check",
      fields: [
        { name: "document_type", label: "Document type", required: true },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        { name: "approver_role", label: "Approver role", required: true },
      ],
    },
    {
      id: "deleg",
      group: "Reports",
      title: "Who holds an employee's authority?",
      method: "GET",
      path: () => "/delegations/active",
      fields: [id("employee_id", "Employee", O("employees")), D("on_date", "On")],
    },
    {
      id: "pipeline",
      group: "Reports",
      title: "Applicants by stage for a vacancy",
      method: "GET",
      path: (b) => `/vacancies/${enc(b.vacancy_id)}/pipeline`,
      omit: ["vacancy_id"],
      fields: [id("vacancy_id", "Vacancy id")],
    },
    {
      id: "sample",
      group: "Reports",
      title: "One audit sample",
      method: "GET",
      path: (b) => `/audit/engagements/${enc(b.engagement_id)}/samples/${enc(b.sample_id)}`,
      omit: ["engagement_id", "sample_id"],
      fields: [id("engagement_id", "Engagement id"), id("sample_id", "Sample id")],
    },
    {
      id: "skufind",
      group: "Stock and CRM",
      title: "Find a SKU by code or barcode",
      method: "GET",
      path: () => "/skus/find",
      fields: [{ name: "code", label: "Code or barcode", required: true }],
    },
    {
      id: "bintake",
      group: "Stock and CRM",
      title: "Take stock out of a bin",
      method: "POST",
      path: (b) => `/bins/${enc(b.bin_id)}/take`,
      omit: ["bin_id"],
      fields: [
        id("bin_id", "Bin", O("bins")),
        id("product_id", "Product", O("products")),
        { name: "qty", label: "Quantity", type: "number", min: 1, required: true },
      ],
    },
    {
      id: "assign",
      group: "Stock and CRM",
      title: "Assign a lead to a sales employee",
      method: "POST",
      path: (b) => `/crm/leads/${enc(b.lead_id)}/assign`,
      omit: ["lead_id"],
      fields: [id("lead_id", "Lead id"), id("employee_id", "Employee", O("employees"))],
    },
    {
      id: "segment",
      group: "Stock and CRM",
      title: "Recompute a customer segment",
      method: "POST",
      path: (b) => `/crm/segments/${enc(b.segment_id)}/refresh`,
      omit: ["segment_id"],
      fields: [id("segment_id", "Segment id"), D("from_date", "From"), D("to_date", "To")],
    },
    {
      id: "campaign",
      group: "Stock and CRM",
      title: "Simulate a campaign funnel",
      method: "POST",
      path: (b) => `/marketing/campaigns/${enc(b.campaign_id)}/simulate`,
      omit: ["campaign_id"],
      fields: [
        id("campaign_id", "Campaign id"),
        { name: "seed", label: "Seed", type: "number", required: true, value: "1" },
      ],
    },
    {
      id: "procstart",
      group: "Stock and CRM",
      title: "Start a business process",
      method: "POST",
      path: (b) => `/processes/${enc(b.process_id)}/start`,
      omit: ["process_id"],
      fields: [
        id("process_id", "Process id"),
        { name: "subject_ref", label: "What it runs for", required: true },
      ],
    },
    {
      id: "payalloc",
      group: "Payments",
      title: "Apply an on-account payment or debit note to invoices",
      method: "POST",
      path: (b) => `/payables/${enc(b.doc_id)}/allocate`,
      omit: ["doc_id"],
      fields: [
        id("doc_id", "Payment or debit note id"),
        {
          name: "allocations",
          label: "Allocations (JSON)",
          type: "json",
          required: true,
          value: '[{"invoice_id": "", "amount": 0}]',
          hint: "One entry per invoice to settle.",
        },
      ],
    },
    {
      id: "pomatch",
      group: "Purchasing",
      title: "Three-way match preview (order, receipts, supplier invoice)",
      method: "POST",
      path: (b) => `/purchasing/orders/${enc(b.po_id)}/match`,
      omit: ["po_id"],
      fields: [
        id("po_id", "Purchase order", O("orders")),
        {
          name: "lines",
          label: "Invoice lines (JSON)",
          type: "json",
          required: true,
          value: '[{"product_id": "", "qty": 1, "unit_minor": 0}]',
        },
      ],
    },
    {
      id: "stmtimport",
      group: "Bank and cash",
      title: "Import a bank statement",
      method: "POST",
      path: () => "/bank/statements/import",
      fields: [
        { name: "account_code", label: "Bank account code", required: true, value: "1000" },
        D("period_start", "Period start"),
        D("period_end", "Period end"),
        {
          name: "lines",
          label: "Statement lines (JSON)",
          type: "json",
          required: true,
          value: '[{"date": "", "description": "", "amount_minor": 0}]',
          hint: "Money in is positive, money out is negative.",
        },
      ],
    },
    {
      id: "pcclose",
      group: "Bank and cash",
      title: "Close a petty-cash float",
      method: "POST",
      path: (b) => `/petty-cash/floats/${enc(b.float_id)}/close`,
      omit: ["float_id"],
      fields: [id("float_id", "Float", O("floats")), D()],
    },
    {
      id: "taxactive",
      group: "Ledgers and tax",
      title: "Switch a tax code on or off",
      method: "PUT",
      path: (b) => `/tax/codes/${enc(b.tax_code)}/active`,
      omit: ["tax_code"],
      fields: [
        { name: "tax_code", label: "Tax code", required: true },
        { name: "active", label: "Active", type: "bool", required: true },
      ],
    },
    {
      id: "docdispose",
      group: "Records",
      title: "Dispose of a document whose retention has ended",
      method: "POST",
      path: (b) => `/documents/${enc(b.doc_id)}/dispose`,
      omit: ["doc_id"],
      fields: [id("doc_id", "Document id"), D("as_of", "As of")],
    },
    {
      id: "history",
      group: "Records",
      title: "Every version of a record",
      method: "GET",
      path: (b) => `/records/${enc(b.record_id)}/history`,
      omit: ["record_id"],
      fields: [id("record_id", "Record id")],
    },
    {
      id: "recdocs",
      group: "Records",
      title: "Documents linked to a record",
      method: "GET",
      path: (b) => `/records/${enc(b.record_id)}/documents`,
      omit: ["record_id"],
      fields: [id("record_id", "Record id")],
    },
  ];
}

export function platformActions() {
  const vid = { name: "video_id", label: "Video id", required: true };
  return [
    {
      id: "vstatus",
      group: "Library",
      title: "Publish or hide a video",
      method: "POST",
      path: (b) => `/videos/${enc(b.video_id)}/status`,
      omit: ["video_id"],
      fields: [
        vid,
        {
          name: "status",
          label: "Status",
          type: "select",
          required: true,
          options: [
            { value: "PUBLISHED", label: "Published" },
            { value: "HIDDEN", label: "Hidden" },
          ],
        },
      ],
    },
    {
      id: "vreport",
      group: "Library",
      title: "Who has watched a video",
      method: "GET",
      path: (b) => `/videos/${enc(b.video_id)}/report`,
      omit: ["video_id"],
      fields: [vid],
    },
    {
      id: "epreview",
      group: "Email",
      title: "Preview a queued email exactly as it will be sent",
      method: "GET",
      path: (b) => `/email/outbox/${enc(b.email_id)}/preview`,
      omit: ["email_id"],
      fields: [{ name: "email_id", label: "Email id", required: true }],
    },
    {
      id: "flag",
      group: "Flags",
      title: "Is a feature on for me?",
      method: "GET",
      path: (b) => `/flags/${enc(b.name)}`,
      omit: ["name"],
      fields: [{ name: "name", label: "Flag name", required: true }],
    },
    {
      id: "course",
      group: "Portal",
      title: "Map a portal unit to a Lab programme and unit",
      method: "POST",
      path: () => "/integration/v1/courses",
      fields: [
        { name: "portal_unit_id", label: "Portal unit id", required: true },
        { name: "portal_unit_code", label: "Portal unit code", required: true },
        { name: "programme_id", label: "Lab programme id", required: true },
        { name: "lab_unit_id", label: "Lab unit id" },
        { name: "cohort_id", label: "Cohort id" },
      ],
    },
  ];
}

export function buildRequest(action, body) {
  const b = { ...body };
  for (const k of action.omit || []) delete b[k];
  return { method: action.method, path: action.path(body), body: b };
}

export async function send(api, prefix, action, body) {
  const req = buildRequest(action, body),
    url = `${prefix}${req.path}`;
  if (req.method === "GET") return api.get(url, req.body);
  return req.method === "PUT" ? api.put(url, req.body) : api.post(url, req.body);
}

function page(title, sub, acts, cur, prefix, ctx, extra) {
  const groups = [...new Set(acts.map((a) => a.group))],
    g = (s) => s.replace(/\W/g, "");
  return {
    title,
    ...extra,
    body: html`${pageHeader(title, { sub })}
    ${groups.map(
      (n) =>
        html`<section class="panel" aria-labelledby="g-${g(n)}">
          <h2 id="g-${g(n)}">${n}</h2>
          ${acts
            .filter((a) => a.group === n)
            .map(
              (a) =>
                html`${panelForm({
                    id: `f-${a.id}`,
                    title: a.title,
                    fields: a.fields,
                    currency: cur,
                    submitText: a.method === "GET" ? "Show" : "Save",
                    hint: a.hint,
                  })}
                  <div id="r-${a.id}" tabindex="-1" aria-live="polite"></div>`,
            )}
        </section>`,
    )}`,
    mount(root) {
      for (const a of acts)
        mountForm(root, `#f-${a.id}`, a.fields, cur, async (body) => {
          const el = root.querySelector(`#r-${a.id}`);
          let out;
          try {
            out = await send(ctx.api, prefix, a, body);
          } catch (e) {
            // show the refusal where the person is looking, in the server's own words, instead of a toast that disappears
            el.innerHTML = html`${notice(
              "error",
              e.detail || e.message || "The server refused this.",
            )}`.toString();
            el.focus();
            return;
          }
          el.innerHTML = html`${out && Object.keys(out).length
            ? renderData(out, cur)
            : notice("info", "Done.")}`.toString();
          el.focus();
          if (a.method !== "GET") toast("Saved.");
        });
    },
  };
}

export async function moreTools(ctx) {
  const { api, company: c } = ctx,
    P = base(c);
  const get = (p) => api.get(`${P}${p}`).catch(() => null);
  const [sup, cus, prod, emp, ord, rfq, run, clm, flt, yrs, stm, ta, bn] = await Promise.all(
    [
      "/suppliers",
      "/customers",
      "/products",
      "/employees",
      "/purchasing/orders",
      "/records?kind=rfq",
      "/payroll/runs",
      "/records?kind=expense_claim",
      "/petty-cash/floats",
      "/fiscal-years",
      "/bank/statements",
      "/treasury/accounts",
      "/records?kind=wh_bin",
    ].map(get),
  );
  const acts = companyActions({
    suppliers: opts(sup, (x) => x.name),
    products: opts(prod, (x) => `${x.sku || ""} ${x.name || ""}`.trim()),
    employees: opts(emp, (x) => x.name || x.id),
    orders: opts(ord, (x) => `${x.number || x.id.slice(0, 8)} ${x.status || ""}`),
    rfqrecs: opts(rfq, (x) => `${x.data?.title || x.id.slice(0, 8)} (${x.status})`),
    runs: opts(run, (x) => `${x.period_start || ""} to ${x.period_end || ""}`),
    claims: opts(clm, (x) => `${x.data?.description || x.id.slice(0, 8)} (${x.status})`),
    floats: opts(flt, (x) => x.id.slice(0, 8)),
    years: opts(yrs, (x) => x.name),
    statements: opts(stm, (x) => `${x.period_start || ""} ${x.id.slice(0, 8)}`),
    taccts: opts(ta, (x) => x.account_code || x.id),
    bins: opts(bn, (x) => x.data?.code || x.id.slice(0, 8)),
  });
  return page(
    "More tools",
    "Steps that had a route but no screen. Each one sends to the company books or records and shows the server's answer.",
    acts,
    c.currency,
    P,
    ctx,
    { company: c, tab: "more-tools" },
  );
}

export async function platformTools(ctx) {
  if (!can(ctx.me, "user.manage"))
    throw Object.assign(new Error("forbidden"), {
      status: 403,
      detail: "Your role cannot open this page.",
    });
  return page(
    "Platform tools",
    "Library, email, feature flags and the portal course map.",
    platformActions(),
    "KES",
    "",
    ctx,
    { nav: "admin" },
  );
}
