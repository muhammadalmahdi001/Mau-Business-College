// Batch 36: order-to-cash and procure-to-pay screens, plus receipt/payment forms. Every button calls a route from api/routes_ops.py;
// the server decides who may do what (a student cannot approve their own requisition, only staff approve payroll), and its message is shown as given.
import { html } from "./html.js";
import { pageHeader, table, notice, field, statusBadge, amount, can, pager } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { date, label, today } from "./format.js";
import { companyHref } from "./layout.js";
import { formFields, mountForm, panelForm, linesEditor, mountLines, readLines } from "./forms.js";
import { wireLookups, wireMoney } from "./inputs.js";
import { partialFields, partialLines } from "./view-more.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const SALES = {
  QUOTATION: "Quotations",
  SALES_ORDER: "Sales orders",
  DELIVERY_NOTE: "Delivery notes",
};
const BUYING = {
  REQUISITION: "Requisitions",
  PURCHASE_ORDER: "Purchase orders",
  GOODS_RECEIPT: "Goods received",
};
const names = (rows) => new Map((rows || []).map((r) => [r.id, r.name]));

function kindPicker(kinds, current, action) {
  return html`<form class="filters" data-nav="${action}" aria-label="Document type">
    ${field({
      id: "kind",
      name: "kind",
      label: "Show",
      options: Object.entries(kinds).map(([value, text]) => ({ value, label: text })),
      value: current,
    })} <button class="btn" type="submit">Show</button>
  </form>`;
}

async function docList(ctx, { path, kinds, sub, tab, newKinds, partyApi, partyLabel, extra }) {
  const { api, company: c, query } = ctx;
  const kind = kinds[query.kind] ? query.kind : Object.keys(kinds)[0];
  const offset = Math.max(0, parseInt(query.offset || "0", 10) || 0);
  const [page, parties] = await Promise.all([
    api.get(`${base(c)}/${path}/documents`, { kind, limit: 25, offset }),
    api.listAll(`${base(c)}/${partyApi}`).catch(() => []),
  ]);
  const who = names(parties);
  return {
    title: sub,
    company: c,
    tab,
    body: html`${pageHeader(sub, {
      actions: html`${newKinds.map(
        ([k, t]) =>
          html`<a class="btn btn-primary" href="${companyHref(c.id, `/${tab}/new`, { kind: k })}"
            >${t}</a
          > `,
      )}${extra || ""}`,
    })}
    ${kindPicker(kinds, kind, companyHref(c.id, `/${tab}`))}
    ${table({
      caption: kinds[kind],
      rows: page.items,
      emptyText: `No ${kinds[kind].toLowerCase()} yet.`,
      columns: [
        {
          label: "Number",
          rowHeader: true,
          render: (d) =>
            html`<a href="${companyHref(c.id, "/trade/" + enc(d.id))}">${d.number}</a>`,
        },
        { label: "Date", render: (d) => date(d.date) },
        { label: partyLabel, render: (d) => who.get(d.party_id) || "" },
        { label: "Status", render: (d) => statusBadge(d.status) },
      ],
    })}
    ${pager(page, (o) => companyHref(c.id, `/${tab}`, { kind, offset: o }))}`,
  };
}

export const sales = (ctx) =>
  docList(ctx, {
    path: "sales",
    kinds: SALES,
    sub: "Sales",
    tab: "sales",
    partyApi: "customers",
    partyLabel: "Customer",
    newKinds: [
      ["QUOTATION", "New quotation"],
      ["SALES_ORDER", "New sales order"],
    ],
  });
export const purchasing = (ctx) =>
  docList(ctx, {
    path: "procurement",
    kinds: BUYING,
    sub: "Purchasing",
    tab: "purchasing",
    partyApi: "suppliers",
    partyLabel: "Supplier",
    newKinds: [
      ["REQUISITION", "New requisition"],
      ["PURCHASE_ORDER", "New purchase order"],
    ],
    extra: html`<a class="btn" href="${companyHref(ctx.company.id, "/purchasing/rfqs/new")}"
      >Request for quotation</a
    >`,
  });

// ---- new document -----------------------------------------------------------------------------------------------------
async function newDoc(ctx, section) {
  const { api, company: c, query } = ctx;
  const isSales = section === "sales";
  const kinds = isSales
    ? { QUOTATION: "quotation", SALES_ORDER: "sales order" }
    : { REQUISITION: "purchase requisition", PURCHASE_ORDER: "purchase order" };
  const kind = kinds[query.kind] ? query.kind : Object.keys(kinds)[0];
  const [products, parties, reqs] = await Promise.all([
    api.listAll(`${base(c)}/products`),
    kind === "REQUISITION" ? [] : api.listAll(`${base(c)}/${isSales ? "customers" : "suppliers"}`),
    kind === "PURCHASE_ORDER"
      ? api
          .get(`${base(c)}/procurement/documents`, { kind: "REQUISITION", limit: 100 })
          .then((r) => r.items.filter((x) => x.status === "APPROVED"))
          .catch(() => [])
      : [],
  ]);
  const priced = kind !== "REQUISITION";
  const fields = [
    ...(kind === "REQUISITION"
      ? []
      : [
          {
            name: "party_id",
            label: isSales ? "Customer" : "Supplier",
            type: "lookup",
            required: true,
            options: parties.map((p) => ({ value: p.id, label: p.name })),
          },
        ]),
    { name: "date", label: "Date", type: "date", required: true, value: "today" },
    ...(kind === "QUOTATION"
      ? [{ name: "valid_days", label: "Valid for (days)", type: "number", value: 30, min: 1 }]
      : []),
    ...(kind === "REQUISITION" ? [{ name: "note", label: "Note", type: "text" }] : []),
    ...(kind === "PURCHASE_ORDER"
      ? [
          {
            name: "requisition_id",
            label: "From approved requisition (optional)",
            type: "select",
            options: reqs.map((r) => ({ value: r.id, label: r.number })),
          },
          {
            name: "emergency_reason",
            label: "Emergency reason (only for an order with no requisition)",
            type: "text",
          },
        ]
      : []),
  ];
  const text = kinds[kind];
  return {
    title: `New ${text}`,
    company: c,
    tab: section,
    body: html`${pageHeader(`New ${text}`, {
        sub: priced
          ? "Leave a unit price blank to use the product's own price."
          : "Say what is needed and how many.",
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/" + section, { kind })}"
          >Cancel</a
        >`,
      })}
      ${products.length
        ? ""
        : notice(
            "warning",
            "This company has no products yet.",
            html`<a href="${companyHref(c.id, "/inventory")}">Add a product</a>`,
          )}
      <form id="newdoc" class="stack" novalidate>
        ${formFields("nd", fields, c.currency)}${linesEditor(products, c.currency, { priced })}
        <div class="actions">
          <button class="btn btn-primary" type="submit">Create ${text}</button>
        </div>
      </form>`,
    mount(root) {
      mountLines(root, products, c.currency, { priced });
      mountForm(root, "#newdoc", fields, c.currency, async (b) => {
        const lines = readLines(root, c.currency, priced);
        let r;
        if (kind === "QUOTATION")
          r = await api.post(`${base(c)}/sales/quotations`, {
            customer_id: b.party_id,
            date: b.date,
            lines,
            ...(b.valid_days ? { valid_days: b.valid_days } : {}),
          });
        else if (kind === "SALES_ORDER")
          r = await api.post(`${base(c)}/sales/orders`, {
            customer_id: b.party_id,
            date: b.date,
            lines,
          });
        else if (kind === "REQUISITION")
          r = await api.post(`${base(c)}/purchasing/requisitions`, {
            date: b.date,
            lines,
            ...(b.note ? { note: b.note } : {}),
          });
        else
          r = await api.post(`${base(c)}/purchasing/orders`, {
            supplier_id: b.party_id,
            date: b.date,
            lines,
            ...(b.requisition_id ? { requisition_id: b.requisition_id } : {}),
            ...(b.emergency_reason ? { emergency_reason: b.emergency_reason } : {}),
          });
        toast("Created.");
        ctx.nav(companyHref(c.id, "/trade/" + enc(r.id)));
      });
    },
  };
}
export const newSale = (ctx) => newDoc(ctx, "sales");
export const newPurchase = (ctx) => newDoc(ctx, "purchasing");

// ---- one document: lines, chain, and the next step ---------------------------------------------------------------------
function chain(node, depth = 0, c) {
  return html`<li>
    ${node.kind ? label(node.kind) : ""} ${node.number} ${statusBadge(node.status)}
    ${node.invoices.map(
      (i) => html` &middot; ${label(i.type)} ${i.number} ${amount(i.amount_minor, c.currency)}`,
    )}
    ${node.children.length
      ? html`<ul>
          ${node.children.map((n) => chain(n, depth + 1, c))}
        </ul>`
      : ""}
  </li>`;
}

// A deliver/receive body: the date, plus `lines` only when some quantity box was filled in.
function withLines(b, lines) {
  const l = partialLines(lines, b);
  return l ? { date: b.date, lines: l } : { date: b.date };
}

export async function tradeDoc(ctx) {
  const { api, company: c, params, me } = ctx;
  const [d, tree] = await Promise.all([
    api.get(`${base(c)}/trade/documents/${enc(params.docid)}`),
    api.get(`${base(c)}/trade/documents/${enc(params.docid)}/trace`).catch(() => null),
  ]);
  const k = d.kind,
    st = d.status,
    buying = ["REQUISITION", "PURCHASE_ORDER", "GOODS_RECEIPT"].includes(k);
  const dateField = [{ name: "date", label: "Date", type: "date", required: true, value: "today" }];
  const reason = [{ name: "reason", label: "Reason", type: "text" }];
  const forms = []; // [id, title, fields, button, handler]
  const post = (p, b) => api.post(`${base(c)}/${p}`, b);
  if (k === "QUOTATION" && st === "OPEN")
    forms.push([
      "f-conv",
      "Turn into a sales order",
      dateField,
      "Make sales order",
      async (b) => {
        const r = await post(`sales/quotations/${enc(d.id)}/convert`, b);
        toast("Sales order created.");
        ctx.nav(companyHref(c.id, "/trade/" + enc(r.id)));
      },
    ]);
  if (k === "SALES_ORDER" && ["OPEN", "PARTLY_DELIVERED"].includes(st))
    forms.push([
      "f-del",
      "Deliver (all that is outstanding, or only some lines)",
      [...dateField, ...partialFields(d.lines)],
      "Deliver",
      async (b) => {
        const r = await post(`sales/orders/${enc(d.id)}/deliver`, withLines(b, d.lines));
        toast("Delivered. Stock is out and cost of sales is booked.");
        ctx.nav(companyHref(c.id, "/trade/" + enc(r.id)));
      },
    ]);
  if (k === "DELIVERY_NOTE" && st === "DELIVERED")
    forms.push([
      "f-inv",
      "Invoice this delivery",
      [
        ...dateField,
        {
          name: "tax_code",
          label: "Tax code (optional)",
          type: "text",
          hint: "For example VAT16, if the company has it.",
        },
      ],
      "Invoice customer",
      async (b) => {
        await post(`sales/deliveries/${enc(d.id)}/invoice`, b);
        toast("Invoice posted.");
        ctx.refresh();
      },
    ]);
  if (k === "REQUISITION" && st === "PENDING") {
    forms.push([
      "f-ok",
      "Approve (a different person from the requester)",
      [],
      "Approve",
      async () => {
        await post(`purchasing/requisitions/${enc(d.id)}/decide`, { approve: true });
        toast("Approved.");
        ctx.refresh();
      },
    ]);
    forms.push([
      "f-no",
      "Reject",
      [{ name: "reason", label: "Reason", type: "text", required: true }],
      "Reject",
      async (b) => {
        await post(`purchasing/requisitions/${enc(d.id)}/decide`, {
          approve: false,
          reason: b.reason,
        });
        toast("Rejected.");
        ctx.refresh();
      },
    ]);
  }
  if (k === "PURCHASE_ORDER" && ["OPEN", "PARTLY_RECEIVED"].includes(st))
    forms.push([
      "f-rec",
      "Receive goods (all that is outstanding, or only some lines)",
      [...dateField, ...partialFields(d.lines)],
      "Receive goods",
      async (b) => {
        await post(`purchasing/orders/${enc(d.id)}/receive`, withLines(b, d.lines));
        toast("Goods received.");
        ctx.refresh();
      },
    ]);
  if (k === "PURCHASE_ORDER" && ["RECEIVED", "PARTLY_RECEIVED"].includes(st)) {
    const invLines = d.lines.map((l) => ({
      product_id: l.product_id,
      qty: l.qty,
      unit_minor: l.unit_minor,
    }));
    forms.push([
      "f-si",
      "Supplier invoice (posted only when order, receipts and invoice agree)",
      [
        {
          name: "invoice_number",
          label: "Supplier's invoice number",
          type: "text",
          required: true,
        },
        ...dateField,
      ],
      "Post supplier invoice",
      async (b) => {
        await post(`purchasing/orders/${enc(d.id)}/invoice`, {
          invoice_number: b.invoice_number,
          date: b.date,
          lines: invLines,
        });
        toast("Supplier invoice posted.");
        ctx.refresh();
      },
    ]);
  }
  const cancellable = ["SALES_ORDER", "PURCHASE_ORDER"].includes(k) && st === "OPEN";
  return {
    title: d.number,
    company: c,
    tab: buying ? "purchasing" : "sales",
    body: html`${pageHeader(`${label(k)} ${d.number}`, {
      sub: html`${date(d.date)} ${statusBadge(st)}`,
      actions: html`<a
        class="btn btn-quiet"
        href="${companyHref(c.id, buying ? "/purchasing" : "/sales", { kind: k })}"
        >Back to the list</a
      >`,
    })}
    ${table({
      caption: "Lines",
      rows: d.lines,
      columns: [
        { label: "Product", rowHeader: true, render: (l) => `${l.sku} ${l.name}` },
        { label: "Quantity", num: true, key: "qty" },
        { label: "Unit price", num: true, render: (l) => amount(l.unit_minor, c.currency) },
        { label: "Amount", num: true, render: (l) => amount(l.qty * l.unit_minor, c.currency) },
      ],
      foot: ["Total", "", "", amount(d.total_minor, c.currency)],
    })}
    ${forms.map(
      ([id, title, fields, btn]) =>
        html`<section class="panel">
          <h2>${title}</h2>
          <form id="${id}" class="stack" novalidate>
            ${formFields(id, fields, c.currency)}
            <div class="actions"><button class="btn btn-primary" type="submit">${btn}</button></div>
          </form>
        </section>`,
    )}
    ${cancellable
      ? html`<section class="panel">
          <button class="btn btn-danger" type="button" id="cancel-order">Cancel this order</button>
          <p class="hint">Only possible while nothing has been delivered or received.</p>
        </section>`
      : ""}
    ${tree
      ? html`<section class="panel">
          <h2>Document chain</h2>
          <ul class="tree">
            ${chain(tree, 0, c)}
          </ul>
        </section>`
      : ""}`,
    mount(root) {
      for (const [id, , fields, , fn] of forms)
        mountForm(root, "#" + id, fields, c.currency, (b) => fn(b));
      root.querySelector("#cancel-order")?.addEventListener("click", async (ev) => {
        if (
          !(await confirmAction("The order will be cancelled. This cannot be undone.", {
            confirmText: "Cancel order",
          }))
        )
          return;
        ev.target.disabled = true;
        try {
          await post(
            `${k === "SALES_ORDER" ? "sales" : "purchasing"}/orders/${enc(d.id)}/cancel`,
            {},
          );
          toast("Order cancelled.");
          ctx.refresh();
        } catch (e) {
          ev.target.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ---- receipts, payments and master data forms used by the existing screens ---------------------------------------------------------
export function moneyInForms(customers, accounts, currency) {
  const cust = {
    name: "customer_id",
    label: "Customer",
    type: "lookup",
    required: true,
    options: customers.map((x) => ({ value: x.id, label: x.name })),
  };
  const bank = {
    name: "bank_account",
    label: "Bank account",
    type: "select",
    required: true,
    options: accounts
      .filter((a) => /^1[01]/.test(a.code))
      .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` })),
    value: "1000",
  };
  return [
    {
      id: "f-rcpt",
      title: "Receive money from a customer",
      submit: "Record receipt",
      fields: [
        cust,
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        bank,
        { name: "reference", label: "Reference", type: "text" },
      ],
      call: (api, c, b) => api.post(`${base(c)}/receivables/receipts`, b),
      done: "Receipt recorded. It is on account until you allocate it to an invoice.",
    },
    {
      id: "f-cinv",
      title: "Post an invoice by amount",
      submit: "Post invoice",
      fields: [
        cust,
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        { name: "reference", label: "Reference", type: "text" },
      ],
      call: (api, c, b) => api.post(`${base(c)}/receivables/invoices`, b),
      done: "Invoice posted.",
    },
    {
      id: "f-ccn",
      title: "Issue a credit note",
      submit: "Issue credit note",
      fields: [
        cust,
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        { name: "reference", label: "Reason / reference", type: "text" },
      ],
      call: (api, c, b) => api.post(`${base(c)}/receivables/credit-notes`, b),
      done: "Credit note issued.",
    },
  ];
}

export function moneyOutForms(suppliers, accounts) {
  const sup = {
    name: "supplier_id",
    label: "Supplier",
    type: "lookup",
    required: true,
    options: suppliers.map((x) => ({ value: x.id, label: x.name })),
  };
  const bank = {
    name: "bank_account",
    label: "Bank account",
    type: "select",
    required: true,
    options: accounts
      .filter((a) => /^1[01]/.test(a.code))
      .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` })),
    value: "1000",
  };
  return [
    {
      id: "f-spay",
      title: "Pay a supplier",
      submit: "Record payment",
      fields: [
        sup,
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        bank,
        { name: "reference", label: "Reference", type: "text" },
      ],
      call: (api, c, b) => api.post(`${base(c)}/payables/payments`, b),
      done: "Payment recorded.",
    },
    {
      id: "f-sinv",
      title: "Post a supplier invoice by amount",
      submit: "Post invoice",
      fields: [
        sup,
        {
          name: "invoice_number",
          label: "Supplier's invoice number",
          type: "text",
          required: true,
        },
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
      ],
      call: (api, c, b) => api.post(`${base(c)}/payables/invoices`, b),
      done: "Supplier invoice posted.",
    },
  ];
}

export const formPanels = (specs, currency) =>
  specs.map((s) =>
    panelForm({ id: s.id, title: s.title, fields: s.fields, currency, submitText: s.submit }),
  );
export function mountFormPanels(root, specs, ctx) {
  for (const s of specs)
    mountForm(root, "#" + s.id, s.fields, ctx.company.currency, async (b) => {
      await s.call(ctx.api, ctx.company, b);
      toast(s.done);
      ctx.refresh();
    });
}
