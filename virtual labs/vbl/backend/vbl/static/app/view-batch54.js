// Batch 54: screens for the routes the wiring audit found with no screen at all (supplier debit notes, emergency PO ratification, duplicate PO scan,
// credit-limit requests, daily cash, stock placement, the record actions, CRM follow-ups and BANT scoring, HR inputs into payroll, audit documentation
// check, invoicing from price lists, position fit) and the tutor's next question. One table describes every action; each opens as a form, posts, and
// shows what the server answered. The server still decides everything: these screens only ask.
import { html } from "./html.js";
import { pageHeader, notice } from "./components.js";
import { toast } from "./dom.js";
import { panelForm, mountForm } from "./forms.js";
import { renderData } from "./view-batch41.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const rows = (r) => (Array.isArray(r) ? r : r?.items || []);
const opts = (list, text) => rows(list).map((x) => ({ value: x.id, label: text(x) }));
const D = { name: "date", label: "Date", type: "date", required: true, value: "today" };

// Each action: id, title, method, path(body) relative to the company, omit (body keys that only fill the path), fields, hint, then (body/response notes).
export function actionTable(lk = {}) {
  const rec = {
    name: "record_id",
    label: "Record id",
    required: true,
    hint: "Open the record; its id is in the address bar after /records/.",
  };
  return [
    {
      id: "debit",
      group: "Purchasing",
      title: "Record a supplier debit note",
      method: "POST",
      path: () => "/payables/debit-notes",
      fields: [
        {
          name: "supplier_id",
          label: "Supplier",
          type: "lookup",
          options: lk.suppliers || [],
          required: true,
        },
        D,
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        { name: "reference", label: "Reference" },
        { name: "tax_code", label: "Tax code" },
      ],
    },
    {
      id: "ratify",
      group: "Purchasing",
      title: "Ratify an emergency purchase order",
      method: "POST",
      path: (b) => `/purchasing/orders/${enc(b.po_id)}/ratify`,
      omit: ["po_id"],
      fields: [
        { name: "po_id", label: "Purchase order id", required: true },
        { name: "reason", label: "Why it could not wait", type: "textarea", required: true },
      ],
    },
    {
      id: "dupscan",
      group: "Purchasing",
      title: "Scan for duplicate purchase orders",
      method: "POST",
      path: () => "/purchasing/duplicate-scan",
      fields: [
        { name: "window_days", label: "Look back (days)", type: "number", min: 1 },
        { name: "log", label: "Log the findings", type: "bool" },
      ],
    },
    {
      id: "climit",
      group: "Sales",
      title: "Ask for a higher credit limit",
      method: "POST",
      path: (b) => `/customers/${enc(b.customer_id)}/credit-limit-requests`,
      omit: ["customer_id"],
      fields: [
        {
          name: "customer_id",
          label: "Customer",
          type: "lookup",
          options: lk.customers || [],
          required: true,
        },
        { name: "requested_limit_minor", label: "Requested limit", type: "money", required: true },
        { name: "reason", label: "Reason", type: "textarea", required: true },
      ],
    },
    {
      id: "cdecide",
      group: "Sales",
      title: "Decide a credit-limit request",
      method: "POST",
      path: (b) => `/credit-limit-requests/${enc(b.request_id)}/decide`,
      omit: ["request_id"],
      fields: [
        { name: "request_id", label: "Request id", required: true },
        { name: "approve", label: "Approve", type: "bool", required: true, value: "true" },
        { name: "reason", label: "Reason" },
      ],
    },
    {
      id: "fromprices",
      group: "Sales",
      title: "Invoice from the price lists",
      method: "POST",
      path: () => "/sales/invoices/from-prices",
      hint: 'Lines are JSON: [{"product": "<product id>", "qty": 2}]. Prices come from the lists, segment and promotions.',
      fields: [
        {
          name: "customer_id",
          label: "Customer",
          type: "lookup",
          options: lk.customers || [],
          required: true,
        },
        D,
        { name: "lines", label: "Lines", type: "json", required: true },
        { name: "discount_request_id", label: "Approved discount request id" },
      ],
    },
    {
      id: "followups",
      group: "CRM",
      title: "Follow-ups that have come due",
      method: "GET",
      path: () => "/crm/follow-ups-due",
      fields: [{ name: "as_of", label: "As of", type: "date", value: "today" }],
    },
    {
      id: "autoassign",
      group: "CRM",
      title: "Give a lead to its territory's rep",
      method: "POST",
      path: (b) => `/crm/leads/${enc(b.lead_id)}/auto-assign`,
      omit: ["lead_id"],
      fields: [{ name: "lead_id", label: "Lead id", required: true }],
    },
    {
      id: "bant",
      group: "CRM",
      title: "Score a lead (BANT, 0 to 5 each)",
      method: "POST",
      path: (b) => `/crm/leads/${enc(b.lead_id)}/qualify`,
      omit: ["lead_id"],
      fields: [
        { name: "lead_id", label: "Lead id", required: true },
        ...["budget", "authority", "need", "timeline"].map((k) => ({
          name: k,
          label: k[0].toUpperCase() + k.slice(1),
          type: "number",
          min: 0,
          required: true,
        })),
      ],
    },
    {
      id: "cash",
      group: "Treasury",
      title: "Daily cash report",
      method: "GET",
      path: () => "/treasury/daily",
      fields: [
        { name: "from_date", label: "From", type: "date" },
        { name: "to_date", label: "To", type: "date" },
      ],
    },
    {
      id: "place",
      group: "Stock",
      title: "Place unassigned stock in a warehouse",
      method: "POST",
      path: (b) => `/warehouses/${enc(b.warehouse_id)}/place-stock`,
      omit: ["warehouse_id"],
      fields: [
        { name: "warehouse_id", label: "Warehouse id", required: true },
        {
          name: "product_id",
          label: "Product",
          type: "lookup",
          options: lk.products || [],
          required: true,
        },
        { name: "qty", label: "Quantity", type: "number", min: 1, required: true },
      ],
    },
    {
      id: "hrinputs",
      group: "HR",
      title: "Pull HR inputs into a draft payroll run",
      method: "POST",
      path: (b) => `/payroll/runs/${enc(b.run_id)}/apply-hr-inputs`,
      omit: ["run_id"],
      fields: [{ name: "run_id", label: "Payroll run id", required: true }],
    },
    {
      id: "fit",
      group: "HR",
      title: "Position fit for an employee",
      method: "GET",
      path: () => "/hr/position-fit",
      fields: [
        {
          name: "employee_id",
          label: "Employee",
          type: "lookup",
          options: lk.employees || [],
          required: true,
        },
        { name: "position_id", label: "Position id", required: true },
        { name: "min_level", label: "Minimum level", type: "number", min: 0 },
      ],
    },
    {
      id: "docs",
      group: "Audit",
      title: "Journals with thin documentation",
      method: "GET",
      path: () => "/audit/documentation-check",
      fields: [
        { name: "from_date", label: "From", type: "date" },
        { name: "to_date", label: "To", type: "date" },
        {
          name: "min_description",
          label: "Shortest acceptable description",
          type: "number",
          min: 1,
        },
      ],
    },
    {
      id: "step",
      group: "Record actions",
      title: "Tick a customer-onboarding step",
      method: "POST",
      path: (b) => `/records/${enc(b.record_id)}/complete-step`,
      omit: ["record_id"],
      fields: [rec, { name: "step", label: "Step", required: true }],
    },
    {
      id: "evidence",
      group: "Record actions",
      title: "Submit a record as evidence",
      method: "POST",
      path: (b) => `/records/${enc(b.record_id)}/submit-evidence`,
      omit: ["record_id"],
      fields: [
        rec,
        {
          name: "competency_id",
          label: "Competency",
          type: "lookup",
          options: lk.competencies || [],
          required: true,
        },
      ],
    },
    {
      id: "payapprove",
      group: "Record actions",
      title: "Final approval of a payroll record",
      method: "POST",
      path: (b) => `/records/${enc(b.record_id)}/payroll-approve`,
      omit: ["record_id"],
      fields: [rec, D],
    },
    {
      id: "payrefund",
      group: "Record actions",
      title: "Pay an approved customer refund",
      method: "POST",
      path: (b) => `/records/${enc(b.record_id)}/pay-refund`,
      omit: ["record_id"],
      fields: [rec, D, { name: "bank_account", label: "Bank account code" }],
    },
    {
      id: "recvreturn",
      group: "Record actions",
      title: "Receive returned goods",
      method: "POST",
      path: (b) => `/records/${enc(b.record_id)}/receive-return`,
      omit: ["record_id"],
      fields: [
        rec,
        D,
        {
          name: "condition",
          label: "Condition",
          type: "select",
          required: true,
          options: [
            { value: "resaleable", label: "Resaleable" },
            { value: "damaged", label: "Damaged" },
          ],
        },
      ],
    },
    {
      id: "complaint",
      group: "Record actions",
      title: "Resolve a complaint",
      method: "POST",
      path: (b) => `/records/${enc(b.record_id)}/resolve-complaint`,
      omit: ["record_id"],
      fields: [
        rec,
        { name: "resolution", label: "Resolution", type: "textarea", required: true },
        { name: "refund_amount_minor", label: "Compensation", type: "money" },
      ],
    },
  ];
}

export function buildRequest(action, body) {
  const b = { ...body };
  for (const k of action.omit || []) delete b[k];
  return { method: action.method, path: action.path(body), body: b };
}

export async function moreActions(ctx) {
  const { api, company: c } = ctx,
    P = base(c),
    cur = c.currency;
  const get = (p) => api.get(`${P}${p}`).catch(() => null);
  const [sup, cus, prod, emp, comp] = await Promise.all([
    get("/suppliers"),
    get("/customers"),
    get("/products"),
    get("/employees"),
    api.get("/competencies").catch(() => null),
  ]);
  const acts = actionTable({
    suppliers: opts(sup, (x) => x.name),
    customers: opts(cus, (x) => x.name),
    products: opts(prod, (x) => `${x.sku || x.code || ""} ${x.name || ""}`.trim()),
    employees: opts(emp, (x) => x.name || x.full_name || x.id),
    competencies: opts(comp, (x) => x.name || x.title || x.code),
  });
  const groups = [...new Set(acts.map((a) => a.group))];
  return {
    title: "More actions",
    company: c,
    tab: "more-actions",
    body: html`${pageHeader("More actions", {
      sub: "Less common steps: each one posts to the company books or records and shows the server's answer.",
    })}
    ${groups.map(
      (g) =>
        html`<section class="panel" aria-labelledby="g-${g.replace(/\W/g, "")}">
          <h2 id="g-${g.replace(/\W/g, "")}">${g}</h2>
          ${acts
            .filter((a) => a.group === g)
            .map(
              (a) =>
                html`${panelForm({
                    id: `f-${a.id}`,
                    title: a.title,
                    fields: a.fields,
                    currency: cur,
                    submitText: a.method === "GET" ? "Show" : "Post",
                    hint: a.hint,
                  })}
                  <div id="r-${a.id}" tabindex="-1" aria-live="polite"></div>`,
            )}
        </section>`,
    )}`,
    mount(root) {
      for (const a of acts)
        mountForm(root, `#f-${a.id}`, a.fields, cur, async (body) => {
          const req = buildRequest(a, body);
          const out =
            req.method === "GET"
              ? await api.get(`${P}${req.path}`, req.body)
              : await api.post(`${P}${req.path}`, req.body);
          const el = root.querySelector(`#r-${a.id}`);
          el.innerHTML = html`${out && Object.keys(out).length
            ? renderData(out, cur)
            : notice("info", "Done.")}`.toString();
          el.focus();
          if (a.method !== "GET") toast("Saved.");
        });
    },
  };
}

export async function socratic(ctx) {
  const { api } = ctx;
  const runs = await api.get("/scenarios/runs").catch(() => null);
  const fields = [
    {
      name: "run_id",
      label: "Scenario run",
      type: "lookup",
      options: opts(
        runs,
        (r) => `${r.scenario_title || r.template_id || "Run"} ${r.id.slice(0, 8)}`,
      ),
      required: true,
    },
    { name: "stage", label: "Stage", required: true },
    { name: "question", label: "The question you were asked", type: "textarea", required: true },
    { name: "answer", label: "Your answer", type: "textarea", required: true },
  ];
  return {
    title: "Ask the tutor",
    nav: "assistants",
    body: html`${pageHeader("Ask the tutor", {
        sub: "Give your answer to a question from a run; the tutor answers with its next question, not the solution.",
      })}
      <section class="panel">
        ${panelForm({
          id: "f-soc",
          title: "Your answer",
          fields,
          currency: "KES",
          submitText: "Send",
          open: true,
        })}
        <div id="r-soc" tabindex="-1" aria-live="polite"></div>
      </section>`,
    mount(root) {
      mountForm(root, "#f-soc", fields, "KES", async (b) => {
        const { run_id, ...rest } = b;
        const out = await api.post(`/assist/runs/${enc(run_id)}/socratic-reply`, rest);
        const el = root.querySelector("#r-soc");
        el.innerHTML = html`${renderData(out)}`.toString();
        el.focus();
      });
    },
  };
}
