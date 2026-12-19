// Batch 33: read-and-practise screens over APIs that already exist. Accounting errors (diagnose, trial-balance check), trade documents,
// stock card and reorder list, supplier scorecard, purchase commitments, printed-copy verification and the print log.
import { html } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  empty,
  amount,
  statusBadge,
  field,
  stat,
} from "./components.js";
import { date, dateTime, label, money, toMinor, today, isIsoDate } from "./format.js";
import { onSubmit, toast } from "./dom.js";
import { companyHref } from "./layout.js";
import { autoTable } from "./view-trade.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;

// "1000, 5,000.00, 0" per line -> rows for trial-balance/check. Returns {rows} or {error}. Money is parsed without floats.
export function parseTbRows(text, currency) {
  const rows = [];
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const [i, l] of lines.entries()) {
    const parts = (/[;\t]/.test(l) ? l.split(/[;\t]/) : l.split(",")).map((x) => x.trim());
    const [code, d, c] = [parts[0], parts[1] ?? "0", parts[2] ?? "0"];
    const dm = toMinor(d, currency),
      cm = toMinor(c, currency);
    if (!code || dm === null || cm === null || dm < 0 || cm < 0)
      return { error: `Line ${i + 1} is not "account code; debit; credit".` };
    rows.push({ code, debit_minor: dm, credit_minor: cm });
  }
  return rows.length ? { rows } : { error: "Enter at least one line." };
}

export async function errors(ctx) {
  const { api, company: c } = ctx;
  const [list, sum, cat] = await Promise.all([
    api.get(`${base(c)}/errors`),
    api.get(`${base(c)}/errors/summary`),
    api.get("/accounting-errors/catalogue"),
  ]);
  const rows = Array.isArray(list) ? list : list.items || [];
  return {
    title: "Accounting errors",
    company: c,
    tab: "errors",
    body: html`${pageHeader("Accounting errors", {
        sub: "Record, diagnose and correct mistakes the way an accountant would",
      })}
      <dl class="stats">${stat("Recorded", sum.total)}${stat("Still open", sum.open)}</dl>
      ${table({
        caption: "Errors register",
        rows,
        emptyText: "No errors recorded.",
        columns: [
          { label: "Kind", rowHeader: true, render: (e) => label(e.kind) },
          { label: "Description", key: "description" },
          { label: "Amount", num: true, render: (e) => amount(e.amount_minor, c.currency) },
          { label: "Found", render: (e) => date(e.discovered_on) },
          { label: "Status", render: (e) => statusBadge(e.status || "OPEN") },
          {
            label: "Action",
            render: (e) =>
              html`<a href="${companyHref(c.id, "/errors/" + enc(e.id))}"
                >${(e.status || "OPEN") === "OPEN" ? "Resolve" : "View"}<span class="sr-only">
                  ${label(e.kind)}, ${e.description}</span
                ></a
              >`,
          },
        ],
      })}
      <section class="panel" aria-labelledby="h-rec">
        <h2 id="h-rec">Record an error</h2>
        <form id="rec" class="stack" novalidate>
          ${field({
            id: "kind",
            label: "Kind of error",
            required: true,
            options: cat.map((k) => ({ value: k.kind, label: k.name })),
          })}
          ${field({ id: "description", label: "What went wrong", required: true })}${field({
            id: "amount",
            label: `Amount (${c.currency})`,
            required: true,
            attrs: ' inputmode="decimal"',
          })}${field({
            id: "discovered_on",
            label: "Found on",
            type: "date",
            value: today(),
            required: true,
          })}
          <div class="actions">
            <button class="btn btn-primary" type="submit">Record error</button>
          </div>
        </form>
      </section>
      <section class="panel" aria-labelledby="h-dg">
        <h2 id="h-dg">Why doesn't my trial balance agree?</h2>
        <form id="diag" class="stack" novalidate>
          ${field({
            id: "diff",
            label: `Difference (${c.currency})`,
            required: true,
            hint: "Debits minus credits. Use a minus sign if credits are larger.",
            attrs: ' inputmode="decimal"',
          })}
          <div class="actions"><button class="btn" type="submit">Suggest causes</button></div>
        </form>
        <div id="diag-out" aria-live="polite"></div>
      </section>
      <section class="panel" aria-labelledby="h-tb">
        <h2 id="h-tb">Compare my trial balance with the ledger</h2>
        <form id="tb" class="stack" novalidate>
          ${field({
            id: "rows",
            label: "My balances, one per line",
            type: "textarea",
            required: true,
            hint: "Account code; debit; credit. For example: 1000; 900,000.00; 0",
          })}
          <div class="actions"><button class="btn" type="submit">Compare</button></div>
        </form>
        <div id="tb-out" aria-live="polite"></div>
      </section>`,
    mount(root) {
      onSubmit(root, "#rec", async (d) => {
        const m = toMinor(d.amount, c.currency);
        if (m === null || m <= 0)
          throw new Error(
            "Enter an amount greater than zero, with no more decimals than the currency has.",
          );
        if (!d.description.trim() || !isIsoDate(d.discovered_on))
          throw new Error("Describe the error and give the date it was found.");
        await api.post(`${base(c)}/errors`, {
          kind: d.kind,
          description: d.description.trim(),
          amount_minor: m,
          discovered_on: d.discovered_on,
        });
        toast("Error recorded.");
        ctx.refresh();
      });
      onSubmit(root, "#diag", async (d) => {
        const m = toMinor(d.diff, c.currency);
        if (m === null || m === 0) throw new Error("Enter the difference as a non-zero amount.");
        const r = await api.post("/accounting-errors/diagnose", { difference_minor: m });
        root.querySelector("#diag-out").innerHTML = html`<p>${label(r.side)}.</p>
          <ol>
            ${(r.hypotheses || []).map(
              (h) => html`<li><strong>${label(h.kind)}</strong>: ${h.why}</li>`,
            )}
          </ol>`.toString();
      });
      onSubmit(root, "#tb", async (d) => {
        const p = parseTbRows(d.rows, c.currency);
        if (p.error) throw new Error(p.error);
        const r = await api.post(`${base(c)}/trial-balance/check`, { prepared_rows: p.rows });
        root.querySelector("#tb-out").innerHTML = html`${r.agrees_with_ledger
          ? notice("success", "Your trial balance agrees with the ledger.")
          : notice(
              "warn",
              `Your trial balance differs from the ledger (your debits less credits: ${money(r.prepared_difference_minor, c.currency)}).`,
            )}
        ${table({
          caption: "Differences by account",
          rows: (r.findings || []).filter((f) => f.variance_minor),
          columns: [
            { label: "Account", rowHeader: true, key: "code" },
            {
              label: "Yours (Dr)",
              num: true,
              render: (f) => amount(f.prepared_debit_minor, c.currency),
            },
            {
              label: "Ledger (Dr)",
              num: true,
              render: (f) => amount(f.ledger_debit_minor, c.currency),
            },
            { label: "Variance", num: true, render: (f) => amount(f.variance_minor, c.currency) },
            { label: "Pattern", render: (f) => label(f.pattern) },
            { label: "Note", key: "note" },
          ],
        })}`.toString();
      });
    },
  };
}

const SALES = ["QUOTATION", "SALES_ORDER", "DELIVERY_NOTE"],
  PROC = ["REQUISITION", "RFQ", "PURCHASE_ORDER", "GOODS_RECEIVED"];
export async function documents(ctx) {
  const { api, company: c, query } = ctx;
  const side = query.side === "purchases" ? "purchases" : "sales";
  const kinds = side === "sales" ? SALES : PROC;
  const kind = kinds.includes(query.kind) ? query.kind : kinds[0];
  const page = await api
    .get(`${base(c)}/${side === "sales" ? "sales" : "procurement"}/documents`, { kind, limit: 50 })
    .catch((e) => {
      if (e.status === 422) return { items: [], total: 0 };
      throw e;
    });
  const nav = (s, k) => companyHref(c.id, "/documents", { side: s, kind: k });
  const q = (query.q || "").trim();
  const found = q
    ? await api.get(`${base(c)}/documents/search`, { q }).catch((e) => {
        if (e.status === 422) return [];
        throw e;
      })
    : null; // batch 57: GET /documents/search had no screen
  const foundRows = found ? (Array.isArray(found) ? found : found.items || []) : [];
  return {
    title: "Trade documents",
    company: c,
    tab: "documents",
    body: html`${pageHeader("Trade documents", {
        sub: "Quotations to delivery on the sales side; requisitions to goods received on the purchasing side",
      })}
      <form
        class="inline-form"
        data-nav="${companyHref(c.id, "/documents")}"
        role="search"
        aria-label="Search documents"
      >
        ${field({
          id: "f-doc-q",
          name: "q",
          label: "Search documents by title, content or tag",
          value: q,
          required: true,
        })}<button class="btn" type="submit">Search</button>
      </form>
      ${found
        ? autoTable(`Documents matching "${q}" (${foundRows.length})`, foundRows, c.currency)
        : ""}
      <nav class="subnav" aria-label="Document kinds">
        <ul class="plain inline">
          ${SALES.map(
            (k) =>
              html`<li>
                <a
                  href="${nav("sales", k)}"
                  ${side === "sales" && k === kind ? html` aria-current="page"` : ""}
                  >${label(k)}s</a
                >
              </li>`,
          )}${PROC.map(
            (k) =>
              html`<li>
                <a
                  href="${nav("purchases", k)}"
                  ${side === "purchases" && k === kind ? html` aria-current="page"` : ""}
                  >${label(k)}s</a
                >
              </li>`,
          )}
        </ul>
      </nav>
      ${autoTable(`${label(kind)} list`, page.items, c.currency)}`,
  };
}

export async function stockCard(ctx) {
  const { api, company: c, params } = ctx;
  const [cardRows, prods] = await Promise.all([
    api.get(`${base(c)}/products/${enc(params.pid)}/stock-card`),
    api.listAll(`${base(c)}/products`),
  ]);
  const p = prods.find((x) => x.id === params.pid);
  const rows = [...cardRows].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return {
    title: p ? `Stock card: ${p.name}` : "Stock card",
    company: c,
    tab: "inventory",
    body: html`${pageHeader(p ? `Stock card: ${p.name}` : "Stock card", {
      sub: p ? `${p.sku} · ${p.stock_qty} on hand` : "",
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/inventory")}"
        >Inventory</a
      >`,
    })}
    ${table({
      caption: "Stock movements",
      rows,
      emptyText: "No movements.",
      columns: [
        { label: "Date", rowHeader: true, render: (m) => date(m.date) },
        { label: "Movement", render: (m) => label(m.kind) },
        { label: "Qty", num: true, key: "qty_delta" },
        { label: "Value", num: true, render: (m) => amount(m.value_delta_minor, c.currency) },
        { label: "Qty after", num: true, key: "qty_after" },
        { label: "Value after", num: true, render: (m) => amount(m.value_after_minor, c.currency) },
      ],
    })}`,
  };
}

export async function reorder(ctx) {
  const { api, company: c } = ctx;
  const r = await api.get(`${base(c)}/inventory/reorder`);
  const rows = Array.isArray(r) ? r : r.items || [];
  return {
    title: "Reorder list",
    company: c,
    tab: "inventory",
    body: html`${pageHeader("Items below reorder level", {
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/inventory")}"
        >Inventory</a
      >`,
    })}
    ${rows.length
      ? autoTable("Items to reorder", rows, c.currency)
      : notice(
          "success",
          "Nothing is below its reorder level. Products need a reorder level above zero to appear here.",
        )}
    ${rows.length
      ? html`<form id="f-reorder" class="inline-form" aria-label="Raise a requisition">
            ${field({
              id: "f-reorder-date",
              name: "date",
              label: "Requisition date",
              value: today(),
              required: true,
            })}<button class="btn" type="submit">Raise a requisition for these items</button>
          </form>
          <p class="muted">A different person approves it before anything is ordered.</p>`
      : ""}`,
    mount(root) {
      onSubmit(root, "#f-reorder", async (d) => {
        // batch 57: POST /purchasing/requisitions/reorder had no screen
        if (!isIsoDate(d.date)) throw new Error("Enter the date as YYYY-MM-DD.");
        await api.post(`${base(c)}/purchasing/requisitions/reorder`, { date: d.date });
        toast("Requisition raised. It now waits for approval.");
      });
    },
  };
}

export async function scorecard(ctx) {
  const { api, company: c, params } = ctx;
  const [sc, sups] = await Promise.all([
    api.get(`${base(c)}/suppliers/${enc(params.sid)}/scorecard`),
    api.listAll(`${base(c)}/suppliers`),
  ]);
  const s = sups.find((x) => x.id === params.sid);
  return {
    title: "Supplier scorecard",
    company: c,
    tab: "suppliers",
    body: html`${pageHeader(`Scorecard: ${s?.name || "supplier"}`, {
      sub:
        sc.average_bp === null
          ? "Not yet evaluated"
          : `Average ${(sc.average_bp / 100).toFixed(1)} out of 100`,
      actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/suppliers")}"
        >Suppliers</a
      >`,
    })}
    ${autoTable("Evaluations", sc.evaluations || [], c.currency)}${(sc.evaluations || []).length
      ? ""
      : empty("No evaluations yet", "Evaluations appear after goods are received and rated.")}`,
  };
}

export async function commitments(ctx) {
  const { api, company: c } = ctx;
  const r = await api.get(`${base(c)}/commitments`);
  const orders = r.orders || [];
  const open = orders.filter((o) =>
    (o.lines || []).some((l) => l.ordered_qty > l.received_qty || l.received_qty > l.invoiced_qty),
  );
  return {
    title: "Purchase commitments",
    company: c,
    tab: "payables",
    body: html`${pageHeader("Purchase commitments", {
      sub: `${orders.length} orders, ${open.length} not fully received and invoiced`,
    })}
    ${table({
      caption: "Purchase orders and their progress",
      rows: orders,
      emptyText: "No purchase orders.",
      columns: [
        { label: "Order", rowHeader: true, key: "number" },
        { label: "Date", render: (o) => date(o.date) },
        { label: "Supplier", key: "supplier" },
        { label: "Status", render: (o) => statusBadge(o.status) },
        {
          label: "Ordered",
          num: true,
          render: (o) => o.lines.reduce((s, l) => s + l.ordered_qty, 0),
        },
        {
          label: "Received",
          num: true,
          render: (o) => o.lines.reduce((s, l) => s + l.received_qty, 0),
        },
        {
          label: "Invoiced",
          num: true,
          render: (o) => o.lines.reduce((s, l) => s + l.invoiced_qty, 0),
        },
      ],
    })}`,
  };
}

export async function verify(ctx) {
  const { api, query } = ctx;
  const code = (query.code || "").trim();
  let res = null,
    err = null;
  if (code) {
    try {
      res = await api.get(`/print/verify/${enc(code)}`);
    } catch (e) {
      if (e.status === 404 || e.status === 422) err = "No printed copy has that code.";
      else throw e;
    }
  }
  return {
    title: "Verify a printed copy",
    nav: "verify",
    body: html`${pageHeader("Verify a printed copy", {
        sub: "Type the code printed at the foot of a document to check it against the Lab",
      })}
      <form class="inline-form" data-nav="#/verify" aria-label="Verify">
        ${field({
          id: "f-code",
          name: "code",
          label: "Verification code",
          value: code,
          required: true,
        })}<button class="btn" type="submit">Check</button>
      </form>
      ${err ? notice("error", err) : ""}${res
        ? html`${notice("info", "The code exists. Compare the details below with your paper copy.")}
            <dl class="kv">
              ${Object.entries(res)
                .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
                .map(
                  ([k, v]) =>
                    html`<div>
                      <dt>${label(k)}</dt>
                      <dd>${String(v)}</dd>
                    </div>`,
                )}
            </dl>`
        : ""}
      <p><a href="#/print-log">See the print log</a></p>`,
  };
}

export async function printLog(ctx) {
  const rows = await ctx.api.listAll("/print/log/list", {}, 200);
  return {
    title: "Print log",
    nav: "verify",
    body: html`${pageHeader("Print log", {
      sub: "Every document printed from the Lab",
    })}${autoTable("Printed documents", rows, "KES")}`,
  };
}
