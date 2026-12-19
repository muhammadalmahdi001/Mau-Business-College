// Batch 35: writing to the ledger. Journal entry (post now or send for approval), drafts and approval, reversal,
// chart-of-accounts and period management. Uses the batch 34 input components (typeahead, money, period-aware date).
import { html } from "./html.js";
import { pageHeader, table, notice, field, statusBadge, amount, can, pager } from "./components.js";
import { onSubmit, toast, confirmAction, showFormError } from "./dom.js";
import {
  lookupField,
  moneyField,
  periodDateField,
  wireLookups,
  wireMoney,
  wirePeriodDates,
  moneyProblem,
  periodState,
} from "./inputs.js";
import { toMinor, money, date, today, label } from "./format.js";
import { companyHref } from "./layout.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
export const MIN_LINES = 2;

// ---- pure logic (tested without a browser) --------------------------------------------------------------------------
// rows: [{account, memo, debit, credit}] with the text a person typed. Fully blank rows are ignored.
export function linesFromRows(rows, currency = "KES") {
  const lines = [],
    errors = [];
  let debit = 0,
    credit = 0,
    n = 0;
  rows.forEach((r, idx) => {
    const d = String(r.debit ?? "").trim(),
      k = String(r.credit ?? "").trim();
    if (!r.account && !d && !k && !String(r.memo ?? "").trim()) return;
    n += 1;
    const at = `Line ${idx + 1}`;
    if (!r.account) {
      errors.push(`${at}: choose an account.`);
      return;
    }
    if (d && k) {
      errors.push(`${at}: enter a debit or a credit, not both.`);
      return;
    }
    const text = d || k;
    if (!text) {
      errors.push(`${at}: enter a debit or a credit amount.`);
      return;
    }
    const p = moneyProblem(text, currency);
    if (p) {
      errors.push(`${at}: ${p}`);
      return;
    }
    const minor = toMinor(text, currency);
    if (minor === 0) {
      errors.push(`${at}: the amount must be more than zero.`);
      return;
    }
    if (d) debit += minor;
    else credit += minor;
    lines.push({
      account: r.account,
      debit: d ? minor : 0,
      credit: k ? minor : 0,
      memo: String(r.memo ?? "").trim(),
    });
  });
  if (!errors.length && n < MIN_LINES) errors.push("A journal needs at least two lines.");
  return { lines, errors, debit, credit, balanced: debit === credit && debit > 0 };
}

export function balanceMessage(debit, credit, currency = "KES") {
  if (!debit && !credit)
    return { ok: false, text: "Enter the lines. Debits must equal credits before you can post." };
  if (debit === credit) return { ok: true, text: `Balanced: ${money(debit, currency)} each side.` };
  const diff = Math.abs(debit - credit);
  return {
    ok: false,
    text: `Out of balance by ${money(diff, currency)}: ${debit > credit ? "credits are short" : "debits are short"}.`,
  };
}

export const postable = (accounts) => (accounts || []).filter((a) => a.active && !a.control);
export const accountOptions = (accounts) =>
  postable(accounts)
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));

export function draftTotal(d) {
  let lines = d.lines;
  if (!lines) {
    try {
      lines = JSON.parse(d.lines_json || "[]");
    } catch {
      lines = [];
    }
  }
  return (lines || []).reduce((s, l) => s + (l.debit || 0), 0);
}

export function lineRowHtml(i, options, currency, v = {}) {
  return html`<fieldset class="jline" data-line>
    <legend>Line ${i}</legend>
    ${lookupField({
      id: `jl-acc-${i}`,
      name: `account-${i}`,
      label: "Account",
      options,
      value: v.account || "",
      hint: "Type a code or a name.",
    })}
    ${field({ id: `jl-memo-${i}`, name: `memo-${i}`, label: "Memo", value: v.memo || "" })}
    ${moneyField({
      id: `jl-dr-${i}`,
      name: `debit-${i}`,
      label: "Debit",
      currency,
      minor: v.debit || null,
    })}
    ${moneyField({
      id: `jl-cr-${i}`,
      name: `credit-${i}`,
      label: "Credit",
      currency,
      minor: v.credit || null,
    })}
    <button class="btn btn-quiet" type="button" data-remove-line>Remove line ${i}</button>
  </fieldset>`;
}

function readRows(root) {
  return [...root.querySelectorAll("[data-line]")].map((f) => ({
    account: f.querySelector("[data-lookup-for]")?.value || "",
    memo: f.querySelector('input[name^="memo-"]')?.value || "",
    debit: f.querySelector('input[name^="debit-"]')?.value || "",
    credit: f.querySelector('input[name^="credit-"]')?.value || "",
  }));
}

// ---- journal entry --------------------------------------------------------------------------------------------------
export async function newJournal(ctx) {
  const { api, company: c, me } = ctx;
  const [accs, periods, tpls] = await Promise.all([
    api.listAll(`${base(c)}/accounts`),
    api.get(`${base(c)}/periods`),
    api.get(`${base(c)}/journal-templates`, { active: "true" }).catch(() => ({ items: [] })),
  ]);
  const options = accountOptions(accs);
  const dateVal = today();
  return {
    title: "New journal",
    company: c,
    tab: "journals",
    body: html`${pageHeader("New journal", {
        sub: "Debits must equal credits. Posting goes straight to the ledger; sending for approval lets your trainer check it first.",
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/journals")}">Cancel</a>`,
      })}
      ${options.length
        ? ""
        : notice(
            "warning",
            "This company has no accounts you can post to.",
            html`<a href="${companyHref(c.id, "/accounts")}">Set up the chart of accounts</a>`,
          )}
      <form id="jnl" class="stack" novalidate>
        ${periodDateField({
          id: "jdate",
          name: "date",
          label: "Date",
          value: dateVal,
          periods: periods.items,
          required: true,
        })}
        ${field({
          id: "jdesc",
          name: "description",
          label: "Description",
          required: true,
          hint: "Say what happened, for example: Owner paid in capital.",
        })}
        ${(tpls.items || []).length
          ? field({
              id: "jtpl",
              name: "template",
              label: "Start from a template (optional)",
              options: [
                { value: "", label: "None" },
                ...tpls.items.map((t) => ({ value: t.id, label: t.name })),
              ],
            })
          : ""}
        <div id="jlines">${[1, 2].map((i) => lineRowHtml(i, options, c.currency))}</div>
        <div class="actions"><button class="btn" type="button" id="jadd">Add a line</button></div>
        <p id="jtotals" class="check" role="status" aria-live="polite"></p>
        <div class="actions">
          <button class="btn btn-primary" type="submit">Post to the ledger</button>
          <button class="btn" type="button" id="jdraft">Send for approval</button>
        </div>
      </form>`,
    mount(root) {
      const box = root.querySelector("#jlines"),
        totals = root.querySelector("#jtotals"),
        form = root.querySelector("#jnl");
      let next = 3;
      const wire = (el) => {
        wireLookups(el);
        wireMoney(el);
      };
      const refresh = () => {
        const r = linesFromRows(readRows(root), c.currency),
          m = balanceMessage(r.debit, r.credit, c.currency);
        totals.textContent = m.text;
        totals.className = `check ${m.ok ? "ok" : "bad"}`;
        root.querySelectorAll("[data-remove-line]").forEach((b) => {
          b.disabled = box.querySelectorAll("[data-line]").length <= MIN_LINES;
        });
      };
      const addRow = (v) => {
        const i = next++;
        const t = document.createElement("div");
        t.innerHTML = lineRowHtml(i, options, c.currency, v).toString();
        const el = t.firstElementChild;
        box.appendChild(el);
        wire(el);
        return el;
      };
      wire(root);
      wirePeriodDates(root);
      refresh();
      box.addEventListener("input", refresh);
      box.addEventListener("change", refresh);
      box.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-remove-line]");
        if (!b || b.disabled) return;
        b.closest("[data-line]").remove();
        refresh();
      });
      root.querySelector("#jadd").addEventListener("click", () => {
        addRow().querySelector("input")?.focus();
        refresh();
      });
      root.querySelector("#jtpl")?.addEventListener("change", (ev) => {
        const t = (tpls.items || []).find((x) => x.id === ev.target.value);
        if (!t) return;
        let spec = [];
        try {
          spec = JSON.parse(t.lines_json || "[]");
        } catch {
          /* no lines */
        }
        box.innerHTML = "";
        next = 1;
        spec.forEach((l) =>
          addRow({
            account: l.account,
            memo: l.memo,
            debit: l.side === "debit" ? l.amount_minor : null,
            credit: l.side === "credit" ? l.amount_minor : null,
          }),
        );
        while (box.querySelectorAll("[data-line]").length < MIN_LINES) addRow();
        if (!form.elements.description.value)
          form.elements.description.value = t.description || t.name;
        refresh();
      });
      const send = async (d, kind) => {
        const st = periodState(periods.items, d.date);
        if (st.state === "invalid" || st.state === "empty") throw new Error("Enter a real date.");
        if (kind === "post" && (st.state === "missing" || st.state === "closed"))
          throw new Error(st.message);
        if (!String(d.description).trim()) throw new Error("Enter a description.");
        const r = linesFromRows(readRows(root), c.currency);
        if (r.errors.length) throw new Error(r.errors.join(" "));
        if (!r.balanced) throw new Error(balanceMessage(r.debit, r.credit, c.currency).text);
        const body = { date: d.date, description: d.description.trim(), lines: r.lines };
        if (kind === "post") {
          const j = await api.post(`${base(c)}/journals`, body);
          toast("Journal posted.");
          ctx.nav(companyHref(c.id, "/journals/" + enc(j.id)));
        } else {
          await api.post(`${base(c)}/journal-drafts`, body);
          toast("Sent for approval.");
          ctx.nav(companyHref(c.id, "/journals/drafts"));
        }
      };
      onSubmit(root, "#jnl", (d) => send(d, "post"));
      root.querySelector("#jdraft").addEventListener("click", async () => {
        const b = root.querySelector("#jdraft");
        b.disabled = true;
        showFormError(form, "");
        try {
          await send(Object.fromEntries(new FormData(form)), "draft");
        } catch (e) {
          showFormError(form, e.detail || e.message);
        } finally {
          b.disabled = false;
        }
      });
    },
  };
}

// ---- drafts and approval --------------------------------------------------------------------------------------------
export async function drafts(ctx) {
  const { api, company: c, me, query } = ctx;
  const limit = 25,
    offset = Math.max(0, parseInt(query.offset || "0", 10) || 0);
  const page = await api.get(`${base(c)}/journal-drafts`, { status: query.status, limit, offset });
  const staff = can(me, "accounting.manage");
  const st = [
    { value: "", label: "All" },
    { value: "DRAFT", label: "Waiting" },
    { value: "APPROVED", label: "Approved" },
    { value: "REJECTED", label: "Rejected" },
  ];
  return {
    title: "Journals for approval",
    company: c,
    tab: "journals",
    body: html`${pageHeader("Journals for approval", {
        sub: staff
          ? "Approving posts the journal to the ledger, once."
          : "Your trainer approves these before they reach the ledger.",
        actions: html`<a class="btn btn-primary" href="${companyHref(c.id, "/journals/new")}"
          >New journal</a
        >`,
      })}
      <form class="filters" method="get" id="dflt">
        ${field({
          id: "dstatus",
          name: "status",
          label: "Show",
          options: st,
          value: query.status || "",
        })}<button class="btn" type="submit">Filter</button>
      </form>
      ${table({
        caption: "Journal drafts",
        rows: page.items,
        emptyText: "No journals are waiting.",
        columns: [
          { label: "Date", rowHeader: true, render: (d) => date(d.date) },
          { label: "Description", key: "description" },
          { label: "Total", num: true, render: (d) => amount(draftTotal(d), c.currency) },
          { label: "Status", render: (d) => statusBadge(d.status) },
          {
            label: "Decision",
            render: (d) =>
              d.status === "APPROVED" && d.journal_id
                ? html`<a href="${companyHref(c.id, "/journals/" + enc(d.journal_id))}"
                    >View journal</a
                  >`
                : d.status === "REJECTED"
                  ? d.reject_reason || ""
                  : staff
                    ? html`<button class="btn btn-primary" type="button" data-approve="${d.id}">
                          Approve
                        </button>
                        <button class="btn" type="button" data-reject="${d.id}">Reject</button>`
                    : "Waiting",
          },
        ],
      })}
      ${pager(page, (o) =>
        companyHref(c.id, "/journals/drafts", { offset: o, status: query.status }),
      )}`,
    mount(root) {
      root.querySelector("#dflt")?.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const s = root.querySelector("#dstatus").value;
        ctx.nav(companyHref(c.id, "/journals/drafts", s ? { status: s } : undefined));
      });
      root.addEventListener("click", async (ev) => {
        const a = ev.target.closest("[data-approve]"),
          r = ev.target.closest("[data-reject]");
        if (!a && !r) return;
        const b = a || r;
        b.disabled = true;
        try {
          if (a) {
            if (
              !(await confirmAction(
                "Approving posts this journal to the ledger. It can be reversed afterwards, not deleted.",
                { confirmText: "Approve and post", danger: false },
              ))
            ) {
              b.disabled = false;
              return;
            }
            await api.post(`${base(c)}/journal-drafts/${enc(a.dataset.approve)}/approve`, {});
            toast("Journal approved and posted.");
          } else {
            const reason =
              (typeof prompt === "function" ? prompt("Why is this journal being rejected?") : "") ||
              "";
            if (!reason.trim()) {
              b.disabled = false;
              toast("A reason is required to reject a journal.", "error");
              return;
            }
            await api.post(`${base(c)}/journal-drafts/${enc(r.dataset.reject)}/reject`, {
              reason: reason.trim(),
            });
            toast("Journal rejected.");
          }
          ctx.refresh();
        } catch (e) {
          b.disabled = false;
          toast(e.detail || e.message, "error");
        }
      });
    },
  };
}

// ---- reversal (shown on the journal page) ---------------------------------------------------------------------------
export const canReverse = (j) =>
  !j.reversed_by &&
  !j.reverses_journal_id &&
  !["SUBLEDGER", "INVENTORY", "REVERSAL"].includes(j.source_type);

export function reverseForm(j, periods) {
  if (j.reversed_by)
    return notice(
      "info",
      "This entry has been reversed.",
      html`<a href="#" data-goto-reversal="${j.reversed_by}">View the reversal</a>`,
    );
  if (!canReverse(j))
    return j.source_type === "SUBLEDGER" || j.source_type === "INVENTORY"
      ? notice(
          "info",
          "Entries from invoices, payments and stock are corrected with a credit note or a stock adjustment, not a reversal.",
        )
      : "";
  return html`<section class="panel" aria-labelledby="h-rev">
    <h2 id="h-rev">Reverse this entry</h2>
    <form id="rev" class="stack" novalidate>
      ${periodDateField({
        id: "rdate",
        name: "date",
        label: "Reversal date",
        value: today(),
        periods,
        required: true,
      })}
      ${field({
        id: "rreason",
        name: "reason",
        label: "Reason",
        required: true,
        hint: "A reversal swaps debits and credits in a new entry. The original stays.",
      })}
      <div class="actions"><button class="btn" type="submit">Reverse entry</button></div>
    </form>
  </section>`;
}

export function mountReverse(root, ctx, j) {
  wirePeriodDates(root);
  root.querySelector("[data-goto-reversal]")?.addEventListener("click", async (ev) => {
    ev.preventDefault();
    try {
      const all = await ctx.api.get(`${base(ctx.company)}/journals`, { limit: 500 });
      const r = (all.items || []).find((x) => x.id === j.reversed_by);
      if (r) ctx.nav(companyHref(ctx.company.id, "/journals/" + enc(r.id)));
    } catch (e) {
      toast(e.detail || e.message, "error");
    }
  });
  onSubmit(root, "#rev", async (d) => {
    if (!d.reason.trim()) throw new Error("Enter a reason.");
    if (
      !(await confirmAction("This posts a new entry that cancels this one.", {
        confirmText: "Reverse it",
        danger: true,
      }))
    )
      return;
    const r = await ctx.api.post(`${base(ctx.company)}/journals/${enc(j.id)}/reverse`, {
      date: d.date,
      reason: d.reason.trim(),
    });
    toast("Entry reversed.");
    ctx.nav(companyHref(ctx.company.id, "/journals/" + enc(r.id)));
  });
}

// ---- chart of accounts and period management ------------------------------------------------------------------------
const TYPES = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"];

export function accountForm() {
  return html`<section class="panel" aria-labelledby="h-addacc">
    <h2 id="h-addacc">Add an account</h2>
    <form id="addacc" class="stack" novalidate>
      ${field({
        id: "acode",
        name: "code",
        label: "Code",
        required: true,
        hint: "For example 6510.",
      })}
      ${field({ id: "aname", name: "name", label: "Name", required: true })}
      ${field({
        id: "atype",
        name: "type",
        label: "Type",
        required: true,
        options: TYPES.map((t) => ({ value: t, label: label(t) })),
      })}
      <div class="actions"><button class="btn btn-primary" type="submit">Add account</button></div>
    </form>
  </section>`;
}

export function periodForms(periods, staff) {
  return html`<section class="panel" aria-labelledby="h-addper">
    <h2 id="h-addper">Create periods</h2>
    <form id="monthly" class="stack" novalidate>
      ${field({
        id: "pyear",
        name: "year",
        label: "Year",
        type: "number",
        required: true,
        value: today().slice(0, 4),
        attrs: ' min="2000" max="2100" inputmode="numeric"',
      })}
      <div class="actions">
        <button class="btn" type="submit">Create twelve monthly periods</button>
      </div>
    </form>
    ${staff
      ? html`<p class="hint">
          Closing a period stops anyone posting into it. Reopen it to allow corrections.
        </p>`
      : html`<p class="hint">Your trainer closes and reopens periods.</p>`}
  </section>`;
}

export function mountAccounts(root, ctx) {
  const { api, company: c } = ctx;
  onSubmit(root, "#addacc", async (d) => {
    if (!d.code.trim() || !d.name.trim()) throw new Error("Enter a code and a name.");
    await api.post(`${base(c)}/accounts`, {
      code: d.code.trim(),
      name: d.name.trim(),
      type: d.type,
    });
    toast("Account added.");
    ctx.refresh();
  });
  onSubmit(root, "#monthly", async (d) => {
    const y = parseInt(d.year, 10);
    if (!(y >= 2000 && y <= 2100)) throw new Error("Enter a year between 2000 and 2100.");
    await api.post(`${base(c)}/periods/monthly`, { year: y });
    toast(`Periods created for ${y}.`);
    ctx.refresh();
  });
  root.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-seed],[data-toggle],[data-close],[data-reopen]");
    if (!b) return;
    b.disabled = true;
    try {
      if (b.dataset.seed !== undefined) {
        await api.post(`${base(c)}/accounts/seed-default`, {});
        toast("Default chart loaded.");
      } else if (b.dataset.toggle) {
        await api.put(`${base(c)}/accounts/${enc(b.dataset.toggle)}/active`, {
          active: b.dataset.to === "1",
        });
        toast("Account updated.");
      } else if (b.dataset.close) {
        if (
          !(await confirmAction("No one can post into this period while it is closed.", {
            confirmText: "Close period",
          }))
        ) {
          b.disabled = false;
          return;
        }
        await api.post(`${base(c)}/periods/${enc(b.dataset.close)}/close`, {});
        toast("Period closed.");
      } else {
        await api.post(`${base(c)}/periods/${enc(b.dataset.reopen)}/reopen`, {});
        toast("Period reopened.");
      }
      ctx.refresh();
    } catch (e) {
      b.disabled = false;
      toast(e.detail || e.message, "error");
    }
  });
}
