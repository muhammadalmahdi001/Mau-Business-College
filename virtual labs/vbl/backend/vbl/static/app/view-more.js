// Batch 36 follow-up: screens for routes that already existed but had no screen (RFQs and quote comparison, partial delivery/receipt lines,
// allocation, refunds, payroll line adjustment, asset transfer, tax postings, bank disputes, rubric builder).
// Pure helpers (partialLines, parseDeductions, parseCriteria) are exported so the Node tests can check them without a page.
import { html } from "./html.js";
import { pageHeader, table, notice, statusBadge, amount } from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { date, label, money, toMinor } from "./format.js";
import { companyHref } from "./layout.js";
import { panelForm, mountForm, mountLines, linesEditor, readLines, formFields } from "./forms.js";
import { moneyProblem } from "./inputs.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const D = { name: "date", label: "Date", type: "date", required: true, value: "today" };
const lookupOpts = (rows, text) => rows.map((r) => ({ value: r.id, label: text(r) }));

// ---- partial delivery / receipt: one quantity box per order line --------------------------------------------------------------
export function partialFields(lines) {
  return lines.map((l) => ({
    name: `q-${l.product_id}`,
    label: `${l.sku || ""} ${l.name || ""}: quantity this time (ordered ${l.qty})`.trim(),
    type: "number",
    min: 0,
    hint: "Leave every box blank to take everything still outstanding.",
  }));
}
// Pure: form data -> `lines` for the deliver/receive route, or undefined when every box is blank (the server then takes all that is outstanding).
export function partialLines(lines, data) {
  const out = [];
  for (const l of lines) {
    const raw = String(data[`q-${l.product_id}`] ?? "").trim();
    if (!raw) continue;
    if (!/^\d+$/.test(raw)) throw new Error(`${l.sku || l.name}: enter a whole number.`);
    const q = parseInt(raw, 10);
    if (q > l.qty) throw new Error(`${l.sku || l.name}: more than the ${l.qty} ordered.`);
    if (q > 0) out.push({ product_id: l.product_id, qty: q });
  }
  const anyTyped = lines.some((l) => String(data[`q-${l.product_id}`] ?? "").trim() !== "");
  if (anyTyped && !out.length)
    throw new Error("Every quantity is zero: enter at least one quantity above zero.");
  return anyTyped ? out : undefined;
}

// ---- allocation: apply the on-account part of a receipt / payment / note to one invoice ----------------------------------------
export function allocationSpecs(docs, ledger, currency) {
  const open = docs.filter((d) => d.doc_type === "INVOICE" && (d.outstanding_minor || 0) > 0);
  return docs
    .filter((d) => d.doc_type !== "INVOICE" && (d.unallocated_minor || 0) > 0)
    .map((d) => {
      const mine = open.filter((i) => i.party_id === d.party_id);
      return {
        id: `f-alloc-${d.id}`,
        title: `Allocate ${label(d.doc_type)} ${d.number} (${money(d.unallocated_minor, currency)} on account)`,
        submit: "Allocate",
        done: "Allocated.",
        fields: [
          {
            name: "invoice_id",
            label: "Invoice",
            type: "select",
            required: true,
            options: lookupOpts(
              mine,
              (i) => `${i.number}, ${money(i.outstanding_minor, currency)} outstanding`,
            ),
          },
          {
            name: "amount_minor",
            label: "Amount to apply",
            type: "money",
            required: true,
            hint: `Up to ${money(d.unallocated_minor, currency)}.`,
          },
        ],
        empty: mine.length ? null : "There is no open invoice for this party to allocate to.",
        call: (api, c, b) =>
          api.post(`${base(c)}/${ledger}/${enc(d.id)}/allocate`, {
            allocations: [{ invoice_id: b.invoice_id, amount: b.amount_minor }],
          }),
      };
    });
}

// ---- refunds ---------------------------------------------------------------------------------------------------------------------
export function refundSpec(customers, accounts, creditNotes) {
  return {
    id: "f-refund",
    title: "Refund a customer",
    submit: "Record refund",
    done: "Refund recorded.",
    fields: [
      {
        name: "customer_id",
        label: "Customer",
        type: "lookup",
        required: true,
        options: lookupOpts(customers, (x) => x.name),
      },
      D,
      { name: "amount_minor", label: "Amount", type: "money", required: true },
      {
        name: "bank_account",
        label: "Paid from",
        type: "select",
        required: true,
        value: "1000",
        options: accounts
          .filter((a) => a.active && /^1[01]/.test(a.code))
          .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` })),
      },
      {
        name: "credit_note_id",
        label: "Credit note being refunded (optional)",
        type: "select",
        options: lookupOpts(
          creditNotes,
          (n) => `${n.number}, ${money(n.unallocated_minor ?? n.amount_minor, "KES")} on account`,
        ),
      },
      { name: "reference", label: "Reference", type: "text" },
    ],
    call: (api, c, b) => api.post(`${base(c)}/receivables/refunds`, b),
  };
}

// ---- payroll line adjustment -----------------------------------------------------------------------------------------------------
// "PAYE, 4,500.00" per line -> [{type, amount_minor}]
export function parseDeductions(text, currency = "KES") {
  const out = [];
  for (const [i, line] of String(text || "")
    .split(/\r?\n/)
    .entries()) {
    if (!line.trim()) continue;
    const m = /^\s*([A-Za-z][\w .-]*?)\s*[,;:\t]\s*([\d,]+(?:\.\d+)?)\s*$/.exec(line);
    if (!m)
      throw new Error(
        `Line ${i + 1}: write the deduction name, a comma and an amount, for example PAYE, 4,500.00`,
      );
    const p = moneyProblem(m[2].replace(/,/g, ""), currency);
    if (p) throw new Error(`Line ${i + 1}: ${p}`);
    out.push({ type: m[1].trim(), amount_minor: toMinor(m[2].replace(/,/g, ""), currency) });
  }
  return out;
}
export function payrollAdjustSpec(run, currency) {
  const lines = run.lines || [];
  return {
    id: "f-padj",
    title: "Adjust one employee's line (draft runs only)",
    submit: "Save adjustment",
    done: "Line adjusted. Net pay is recalculated.",
    fields: [
      {
        name: "employee_id",
        label: "Employee",
        type: "select",
        required: true,
        options: lines.map((l) => ({
          value: l.employee_id,
          label: l.employee_name || l.name || l.employee_id,
        })),
      },
      { name: "gross_minor", label: "New gross pay (leave blank to keep)", type: "money" },
      {
        name: "deductions",
        label: "Replace all deductions (leave blank to keep)",
        type: "textarea",
        hint: "One per line: name, amount. For example PAYE, 4,500.00",
      },
    ],
    call: (api, c, b) =>
      api.post(`${base(c)}/payroll/runs/${enc(run.id)}/adjust`, {
        employee_id: b.employee_id,
        ...(b.gross_minor !== undefined ? { gross_minor: b.gross_minor } : {}),
        ...(b.deductions ? { deductions: parseDeductions(b.deductions, currency) } : {}),
      }),
  };
}

// ---- asset transfer ----------------------------------------------------------------------------------------------------------------
export function transferSpec(asset, departments) {
  return {
    id: "f-xfer",
    title: "Transfer to another department",
    submit: "Transfer",
    done: "Asset transferred.",
    fields: [
      {
        name: "to_department_id",
        label: "To department",
        type: "select",
        required: true,
        options: lookupOpts(
          departments.filter((d) => d.id !== asset.department_id),
          (d) => d.name,
        ),
      },
      D,
      { name: "reason", label: "Reason", type: "text" },
    ],
    call: (api, c, b) => api.post(`${base(c)}/fixed-assets/${enc(asset.id)}/transfer`, b),
  };
}

// ---- tax postings and adjustments ----------------------------------------------------------------------------------------------------
export function taxPostingSpecs(codes, accounts) {
  const tc = {
    name: "tax_code",
    label: "Tax code",
    type: "select",
    required: true,
    options: codes.map((t) => ({ value: t.code, label: `${t.code} ${t.name || ""}`.trim() })),
  };
  const acc = (test) =>
    accounts
      .filter((a) => a.active && test(a))
      .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  return [
    {
      id: "f-ttx",
      title: "Post a taxed transaction",
      submit: "Post transaction",
      done: "Posted. The tax went to its control account.",
      fields: [
        tc,
        D,
        {
          name: "nominal_account",
          label: "Income or expense account",
          type: "select",
          required: true,
          options: acc((a) => a.type === "REVENUE" || a.type === "EXPENSE"),
        },
        {
          name: "cash_account",
          label: "Cash or bank account",
          type: "select",
          required: true,
          value: "1000",
          options: acc((a) => /^1[01]/.test(a.code)),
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
        { name: "description", label: "Description", type: "text", required: true },
      ],
      call: (api, c, b) => api.post(`${base(c)}/tax/transactions`, b),
    },
    {
      id: "f-tadj",
      title: "Adjust a tax balance",
      submit: "Post adjustment",
      done: "Adjustment posted.",
      fields: [
        tc,
        D,
        {
          name: "amount_minor",
          label: "Amount (positive increases the balance)",
          type: "money",
          required: true,
        },
        {
          name: "offset_account",
          label: "Offset account",
          type: "select",
          required: true,
          options: acc(() => true),
        },
        {
          name: "reason",
          label: "Reason",
          type: "text",
          required: true,
          hint: "The reason is kept in the audit trail.",
        },
      ],
      call: (api, c, b) => api.post(`${base(c)}/tax/adjustments`, b),
    },
  ];
}

// ---- bank disputes -----------------------------------------------------------------------------------------------------------------------
export function disputeSpec(recon) {
  const bank = (recon.bank_lines || []).filter((l) => !l.group),
    book = (recon.book_lines || []).filter((l) => !l.group);
  const opt = (rows) =>
    rows.map((l) => ({
      value: l.id,
      label:
        `${date(l.date)} ${l.description || l.memo || ""} ${money(l.amount_minor, "KES")}`.trim(),
    }));
  return {
    id: "f-disp",
    title: "Raise a dispute about an unmatched item",
    submit: "Raise dispute",
    done: "Dispute raised.",
    fields: [
      { name: "reason", label: "What is wrong?", type: "textarea", required: true },
      { name: "bank_line_id", label: "Bank line (optional)", type: "select", options: opt(bank) },
      {
        name: "ledger_line_id",
        label: "Cashbook line (optional)",
        type: "select",
        options: opt(book),
      },
    ],
    call: (api, c, b) => {
      if (!b.bank_line_id && !b.ledger_line_id)
        throw new Error("Choose a bank line, a cashbook line, or both.");
      return api.post(
        `${base(c)}/bank/reconciliations/${enc(recon.reconciliation.id)}/disputes`,
        b,
      );
    },
  };
}

export async function disputes(ctx) {
  const { api, company: c, query } = ctx,
    status = ["open", "resolved", ""].includes(query.status) ? query.status : "";
  const rows = await api.listAll(`${base(c)}/bank/disputes`, status ? { status } : {});
  const specs = rows
    .filter((d) => String(d.status).toLowerCase() !== "resolved")
    .flatMap((d) => [
      {
        id: `f-fu-${d.id}`,
        title: `Add a follow-up to: ${String(d.reason).slice(0, 60)}`,
        submit: "Add note",
        done: "Note added.",
        fields: [{ name: "note", label: "Note", type: "text", required: true }],
        call: (a, co, b) => a.post(`${base(co)}/bank/disputes/${enc(d.id)}/followups`, b),
      },
      {
        id: `f-rs-${d.id}`,
        title: `Resolve: ${String(d.reason).slice(0, 60)}`,
        submit: "Resolve dispute",
        done: "Resolved.",
        fields: [
          { name: "resolution_note", label: "How it was resolved", type: "text", required: true },
        ],
        call: (a, co, b) => a.post(`${base(co)}/bank/disputes/${enc(d.id)}/resolve`, b),
      },
    ]);
  return {
    title: "Bank disputes",
    company: c,
    tab: "bank",
    body: html`${pageHeader("Bank disputes", {
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/bank")}"
          >Bank reconciliation</a
        >`,
      })}
      <form
        class="filters"
        data-nav="${companyHref(c.id, "/bank/disputes")}"
        aria-label="Dispute status"
      >
        <div class="field">
          <label for="status">Show</label
          ><select id="status" name="status">
            ${[
              ["", "All"],
              ["open", "Open"],
              ["resolved", "Resolved"],
            ].map(
              ([v, t]) =>
                html`<option value="${v}" ${v === status ? html` selected` : ""}>${t}</option>`,
            )}
          </select>
        </div>
        <button class="btn" type="submit">Show</button>
      </form>
      ${table({
        caption: "Disputes",
        rows,
        emptyText: "No disputes.",
        columns: [
          { label: "Raised", rowHeader: true, render: (d) => date(d.raised_at) },
          { label: "Reason", key: "reason" },
          { label: "Status", render: (d) => statusBadge(d.status) },
          { label: "Resolution", render: (d) => d.resolution_note || "" },
        ],
      })}
      ${specs.map((s) =>
        panelForm({
          id: s.id,
          title: s.title,
          fields: s.fields,
          currency: c.currency,
          submitText: s.submit,
        }),
      )}`,
    mount(root) {
      for (const s of specs)
        mountForm(root, "#" + s.id, s.fields, c.currency, async (b) => {
          await s.call(api, c, b);
          toast(s.done);
          ctx.refresh();
        });
    },
  };
}

// ---- RFQs and quote comparison -----------------------------------------------------------------------------------------------------------
export async function newRfq(ctx) {
  const { api, company: c } = ctx;
  const [products, suppliers] = await Promise.all([
    api.listAll(`${base(c)}/products`),
    api.listAll(`${base(c)}/suppliers`),
  ]);
  return {
    title: "Request for quotation",
    company: c,
    tab: "purchasing",
    body: html`${pageHeader("Request for quotation", {
        sub: "Ask several suppliers to price the same lines, compare, then award one.",
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/purchasing")}"
          >Purchasing</a
        >`,
      })}
      ${suppliers.length < 2
        ? notice("warning", "An RFQ needs at least two suppliers to compare.")
        : ""}
      <form id="newrfq" class="stack" novalidate>
        ${formFields(
          "rq",
          [D, { name: "valid_days", label: "Open for (days)", type: "number", value: 14, min: 1 }],
          c.currency,
        )}
        <fieldset>
          <legend>Suppliers to ask</legend>
          ${suppliers.map(
            (s, i) =>
              html`<div class="check">
                <input type="checkbox" id="sup-${i}" name="sup" value="${s.id}" />
                <label for="sup-${i}">${s.name}</label>
              </div>`,
          )}
        </fieldset>
        ${linesEditor(products, c.currency, { priced: false })}
        <div class="actions"><button class="btn btn-primary" type="submit">Open RFQ</button></div>
      </form>`,
    mount(root) {
      mountLines(root, products, c.currency, { priced: false });
      root.querySelector("#newrfq").addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const form = ev.target,
          btn = form.querySelector("[type=submit]");
        try {
          const ids = [...form.querySelectorAll("input[name=sup]:checked")].map((i) => i.value);
          if (!ids.length) throw new Error("Tick at least one supplier.");
          const lines = readLines(root, c.currency, false),
            dt = form.querySelector('[name="date"]').value,
            vd = form.querySelector('[name="valid_days"]').value;
          if (!dt) throw new Error("Date: enter a value.");
          btn.disabled = true;
          const r = await api.post(`${base(c)}/purchasing/rfqs`, {
            date: dt,
            lines,
            supplier_ids: ids,
            ...(vd ? { valid_days: parseInt(vd, 10) } : {}),
          });
          toast("RFQ opened.");
          ctx.nav(companyHref(c.id, "/purchasing/rfqs/" + enc(r.id)));
        } catch (e) {
          btn.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

export async function rfq(ctx) {
  const { api, company: c, params } = ctx,
    P = `${base(c)}/purchasing/rfqs/${enc(params.rfqid)}`;
  const [r0, cmp, suppliers, products] = await Promise.all([
    api.get(P),
    api.get(`${P}/compare`).catch(() => null),
    api.listAll(`${base(c)}/suppliers`),
    api.listAll(`${base(c)}/products`),
  ]);
  const prod = new Map(products.map((p) => [p.id, p])),
    r = {
      ...r0,
      lines: r0.lines.map((l) => ({
        ...l,
        sku: prod.get(l.product_id)?.sku,
        name: prod.get(l.product_id)?.name,
      })),
    };
  const rows = (Array.isArray(cmp) ? cmp : cmp?.items || cmp?.quotes || cmp?.rows || []).map(
    (q, i) => ({ ...q, rank: q.rank ?? i + 1 }),
  );
  const name = new Map(suppliers.map((s) => [s.id, s.name])),
    open = r.status === "OPEN",
    quoted = new Set(rows.map((q) => q.supplier_id));
  const askers = (r.requests || []).filter((q) => !quoted.has(q.supplier_id));
  const quoteFields = r.lines.map((l) => ({
    name: `u-${l.product_id}`,
    label: `${l.sku || ""} ${l.name || ""}: unit price`.trim(),
    type: "money",
    required: true,
  }));
  const specs = open
    ? [
        ...(askers.length
          ? [
              {
                id: "f-quote",
                title: "Record a supplier's quote",
                submit: "Save quote",
                done: "Quote recorded.",
                fields: [
                  {
                    name: "supplier_id",
                    label: "Supplier",
                    type: "select",
                    required: true,
                    options: askers.map((q) => ({
                      value: q.supplier_id,
                      label: name.get(q.supplier_id) || q.supplier_id,
                    })),
                  },
                  ...quoteFields,
                ],
                call: (a, co, b) =>
                  a.post(`${P}/quotes`, {
                    supplier_id: b.supplier_id,
                    lines: r.lines.map((l) => ({
                      product_id: l.product_id,
                      unit_minor: b[`u-${l.product_id}`],
                    })),
                  }),
              },
            ]
          : []),
        ...(rows.length
          ? [
              {
                id: "f-award",
                title: "Award to one supplier (creates the purchase order)",
                submit: "Award RFQ",
                done: "Awarded. A purchase order was created.",
                fields: [
                  {
                    name: "supplier_id",
                    label: "Supplier",
                    type: "select",
                    required: true,
                    options: rows.map((q) => ({
                      value: q.supplier_id,
                      label: name.get(q.supplier_id) || q.supplier_id,
                    })),
                  },
                  {
                    name: "emergency_reason",
                    label: "Reason (only if there was no approved requisition)",
                    type: "text",
                  },
                ],
                call: async (a, co, b) => {
                  const x = await a.post(`${P}/award`, b);
                  ctx.nav(
                    companyHref(
                      c.id,
                      "/trade/" +
                        enc(typeof x === "string" ? x : x.purchase_order_id || x.po_id || x.id),
                    ),
                  );
                },
              },
            ]
          : []),
      ]
    : [];
  return {
    title: "Request for quotation",
    company: c,
    tab: "purchasing",
    body: html`${pageHeader(`RFQ ${r.number || ""}`.trim(), {
        sub: html`${date(r.date)} ${statusBadge(r.status)}`,
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/purchasing")}"
          >Purchasing</a
        >`,
      })}
      ${table({
        caption: "Lines to be priced",
        rows: r.lines,
        columns: [
          {
            label: "Product",
            rowHeader: true,
            render: (l) => `${l.sku || ""} ${l.name || ""}`.trim(),
          },
          { label: "Quantity", num: true, key: "qty" },
        ],
      })}
      <h2>Quotes, cheapest first</h2>
      ${table({
        caption: "Quote comparison",
        rows,
        emptyText: "No quotes yet.",
        columns: [
          {
            label: "Supplier",
            rowHeader: true,
            render: (q) => name.get(q.supplier_id) || q.supplier_id,
          },
          { label: "Total", num: true, render: (q) => amount(q.total_minor, c.currency) },
          {
            label: "Lead time",
            render: (q) => (q.lead_time_days !== undefined ? `${q.lead_time_days} days` : ""),
          },
          { label: "Rank", num: true, render: (q) => q.rank ?? "" },
        ],
      })}
      ${specs.map((s) =>
        panelForm({
          id: s.id,
          title: s.title,
          fields: s.fields,
          currency: c.currency,
          submitText: s.submit,
        }),
      )}
      ${open
        ? html`<section class="panel">
            <button class="btn btn-danger" type="button" id="cancel-rfq">Cancel this RFQ</button>
          </section>`
        : ""}`,
    mount(root) {
      for (const s of specs)
        mountForm(root, "#" + s.id, s.fields, c.currency, async (b) => {
          await s.call(api, c, b);
          toast(s.done);
          ctx.refresh();
        });
      root.querySelector("#cancel-rfq")?.addEventListener("click", async (ev) => {
        if (
          !(await confirmAction(
            "The RFQ will be cancelled. Quotes already recorded are kept for reference.",
            { confirmText: "Cancel RFQ" },
          ))
        )
          return;
        ev.target.disabled = true;
        try {
          await api.post(`${P}/cancel`, {});
          toast("RFQ cancelled.");
          ctx.refresh();
        } catch (e) {
          ev.target.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ---- rubric builder -----------------------------------------------------------------------------------------------------------------------------
// One criterion per line. "id: description" or just a description (ids are made as c1, c2, ...).
export function parseCriteria(text) {
  const out = [],
    seen = new Set();
  for (const [i, raw] of String(text || "")
    .split(/\r?\n/)
    .entries()) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([A-Za-z][\w-]{0,30})\s*:\s*(.+)$/.exec(line);
    const id = m ? m[1] : `c${out.length + 1}`,
      description = (m ? m[2] : line).trim();
    if (seen.has(id)) throw new Error(`Line ${i + 1}: the id "${id}" is used twice.`);
    seen.add(id);
    out.push({ id, description });
  }
  if (!out.length) throw new Error("Write at least one criterion.");
  return out;
}
export function rubricSpec(competencyId, current) {
  return {
    id: "f-rubric",
    title: current ? "Publish a new rubric version" : "Publish the first rubric",
    submit: "Publish rubric",
    done: "Rubric published. Earlier versions are kept.",
    fields: [
      { name: "title", label: "Title", type: "text", required: true, value: current?.title || "" },
      {
        name: "criteria",
        label: "Criteria: one per line",
        type: "textarea",
        required: true,
        value: (current?.criteria || []).map((x) => `${x.id}: ${x.description}`).join("\n"),
        hint: "Write each as id: description, for example safe: Works safely. Every criterion must be met to be Competent.",
      },
      {
        name: "max_attempts",
        label: "Most attempts allowed",
        type: "number",
        value: current?.max_attempts || 3,
        min: 1,
      },
    ],
    call: (api, b) =>
      api.post(`/competencies/${enc(competencyId)}/rubric`, {
        title: b.title,
        criteria: parseCriteria(b.criteria),
        ...(b.max_attempts ? { max_attempts: b.max_attempts } : {}),
      }),
  };
}
export function rubricPanel(spec, versions) {
  return html`<section class="panel" aria-labelledby="h-rbb">
    <h2 id="h-rbb">Rubric versions</h2>
    ${table({
      caption: "Rubric versions",
      rows: versions,
      emptyText: "No rubric yet.",
      columns: [
        { label: "Version", num: true, rowHeader: true, key: "version" },
        { label: "Title", key: "title" },
        { label: "Criteria", num: true, render: (v) => v.criteria.length },
        { label: "Attempts", num: true, key: "max_attempts" },
      ],
    })}
    ${panelForm({
      id: spec.id,
      title: spec.title,
      fields: spec.fields,
      currency: "KES",
      submitText: spec.submit,
    })}
  </section>`;
}
export function wireRubric(root, spec, ctx) {
  mountForm(root, "#" + spec.id, spec.fields, "KES", async (b) => {
    await spec.call(ctx.api, b);
    toast(spec.done);
    ctx.refresh();
  });
}

// ---- generic: render and wire a list of panel specs ---------------------------------------------------------------------------------------------
export function specPanels(specs, currency) {
  return specs.map((s) =>
    s.empty
      ? html`<section class="panel">
          <h2>${s.title}</h2>
          <p class="hint">${s.empty}</p>
        </section>`
      : panelForm({ id: s.id, title: s.title, fields: s.fields, currency, submitText: s.submit }),
  );
}
export function wireSpecPanels(root, specs, ctx) {
  for (const s of specs)
    if (!s.empty)
      mountForm(root, "#" + s.id, s.fields, ctx.company.currency, async (b) => {
        await s.call(ctx.api, ctx.company, b);
        toast(s.done);
        ctx.refresh();
      });
}
