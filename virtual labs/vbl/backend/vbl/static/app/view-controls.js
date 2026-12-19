// Batch 40: accounting controls, comparison, year-end and treasury (FE-ACW-09, FE-ACC-12, FE-ACW-10, FE-TRY-05). Routes are in api/routes_batch40.py.
//   /c/:cid/controls   suspense account and items, backdated journals, postings by people who lost the right, corrections
//   /c/:cid/compare    compare two periods, compare fiscal years, create a fiscal year
//   /c/:cid/closing    pre-flight checklist, closing entries, roll the year over
//   /c/:cid/treasury   accounts, cash position, transfers, scheduled payments and receipts, forecast
// Every rule is on the server; these screens ask and show what it says. The parser below is pure so the Node tests can check it.
import { html } from "./html.js";
import {
  pageHeader,
  table,
  notice,
  stat,
  amount,
  field,
  badge,
  statusBadge,
} from "./components.js";
import { toast, confirmAction } from "./dom.js";
import { label, pct, date, today, toMinor, isIsoDate } from "./format.js";
import { companyHref } from "./layout.js";
import { panelForm, mountForm } from "./forms.js";
import { moneyProblem } from "./inputs.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;
const dl = (items) => html`<dl class="stats">${items.map(([n, v, h]) => stat(n, v, h))}</dl>`;
const addDays = (iso, n) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const bp = (v) => (v === null || v === undefined ? "n/a" : pct(v / 100));

// "1000, 800.00, 0" per line: account, debit, credit (money typed in the company currency) -> journal lines in minor units.
export function parseCorrectionLines(text, currency = "KES") {
  const out = [];
  String(text || "")
    .split(/\r?\n/)
    .map((l, i) => [i + 1, l.trim()])
    .filter(([, l]) => l)
    .forEach(([n, l]) => {
      // ; or a tab separates the fields when an amount has a thousands comma (1,250.50); otherwise commas do
      const parts = l.split(/[;\t]/).length > 1 ? l.split(/\s*[;\t]\s*/) : l.split(/\s*,\s*/);
      if (parts.length !== 3)
        throw new Error(
          `Line ${n}: write the account code, the debit and the credit, for example 1000, 800.00, 0 (put ; between the fields to type 1,250.50)`,
        );
      const side = (t, w) => {
        const clean = t.replace(/,/g, "");
        if (clean === "" || clean === "0") return 0;
        const p = moneyProblem(clean, currency);
        if (p) throw new Error(`Line ${n}, ${w}: ${p}`);
        return toMinor(clean, currency);
      };
      const debit = side(parts[1], "debit"),
        credit = side(parts[2], "credit");
      if (debit > 0 === credit > 0)
        throw new Error(`Line ${n}: give a debit or a credit, not both and not neither.`);
      out.push({ account: parts[0], debit, credit });
    });
  if (out.length < 2) throw new Error("A correcting journal needs at least two lines.");
  return out;
}

// ---- /c/:cid/controls -----------------------------------------------------------------------------------------------------------------------
export async function controls(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c),
    days = /^\d+$/.test(query.days || "") ? query.days : "7";
  const [susp, back, unauth, corr, accounts] = await Promise.all([
    api.get(`${P}/controls/suspense`),
    api.get(`${P}/controls/backdated`, { threshold_days: days }),
    api.get(`${P}/controls/unauthorized`),
    api.get(`${P}/controls/corrections`).then((r) => r.items),
    api.listAll(`${P}/accounts`),
  ]);
  const usable = accounts
    .filter((a) => a.active && !a.control)
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  const open = susp.items.filter((i) => i.status === "OPEN");
  const forms = {
    designate: {
      id: "f-designate",
      title: "Choose the suspense account",
      fields: [
        { name: "account_code", label: "Account", type: "select", required: true, options: usable },
      ],
    },
    park: {
      id: "f-park",
      title: "Park an amount in suspense",
      fields: [
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        {
          name: "suspense_side",
          label: "Suspense is",
          type: "select",
          required: true,
          value: "debit",
          options: [
            { value: "debit", label: "Debited (money went out, reason unknown)" },
            { value: "credit", label: "Credited (money came in, reason unknown)" },
          ],
        },
        {
          name: "contra_account",
          label: "Other side of the entry",
          type: "select",
          required: true,
          options: usable,
        },
        { name: "description", label: "What is known about it", required: true },
      ],
    },
    clear: {
      id: "f-clear",
      title: "Clear a suspense item",
      fields: [
        {
          name: "item_id",
          label: "Item",
          type: "select",
          required: true,
          options: open.map((i) => ({
            value: i.id,
            label: `${i.description} (${label(i.suspense_side)})`,
          })),
        },
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        {
          name: "resolution_account",
          label: "Belongs in",
          type: "select",
          required: true,
          options: usable,
        },
      ],
    },
    correct: {
      id: "f-correct",
      title: "Correct a journal",
      fields: [
        {
          name: "journal_id",
          label: "Journal id",
          required: true,
          hint: "Open the journal and copy its id from the address.",
        },
        {
          name: "date",
          label: "Date of the correction",
          type: "date",
          required: true,
          value: "today",
        },
        {
          name: "lines",
          label: "Corrected lines",
          type: "textarea",
          required: true,
          hint: "One line per account: code, debit, credit. Example: 1000, 800.00, 0",
        },
        { name: "reason", label: "Why", required: true },
      ],
    },
  };
  const f = (k, extra = {}) =>
    panelForm({
      ...forms[k],
      currency: c.currency,
      submitText: extra.submit || "Save",
      open: !!extra.open,
    });
  return {
    title: "Ledger controls",
    company: c,
    tab: "controls",
    body: html`${pageHeader("Ledger controls", {
        sub: "Checks that show where the books may have gone wrong, and the tools to put it right.",
      })}
      <section class="panel" aria-labelledby="h-sp">
        <h2 id="h-sp">Suspense account</h2>
        ${susp.designated
          ? html`${dl([
              ["Account", `${susp.account.code} ${susp.account.name}`],
              ["Balance in suspense", amount(susp.balance_minor, c.currency)],
              ["Open items", String(open.length)],
            ])}
            ${table({
              caption: "Suspense items",
              rows: susp.items,
              emptyText: "Nothing has been parked in suspense.",
              columns: [
                { label: "Item", rowHeader: true, key: "description" },
                { label: "Side", render: (i) => label(i.suspense_side) },
                { label: "Amount", num: true, render: (i) => amount(i.amount_minor, c.currency) },
                {
                  label: "Status",
                  render: (i) => statusBadge(i.status === "OPEN" ? "PENDING" : "DONE"),
                },
              ],
            })}
            ${f("park", { submit: "Park in suspense" })}${open.length
              ? f("clear", { submit: "Clear item" })
              : ""}`
          : html`${notice(
              "info",
              "No suspense account is chosen yet. It holds money that has moved before anyone knows what it was for.",
            )}${f("designate", { submit: "Use this account", open: true })}`}
      </section>
      <section class="panel" aria-labelledby="h-bd">
        <h2 id="h-bd">Journals dated well before they were recorded</h2>
        <form
          class="inline-form"
          data-nav="${companyHref(c.id, "/controls")}"
          aria-label="Threshold"
        >
          ${field({
            id: "f-days",
            name: "days",
            label: "Flag when the gap is more than (days)",
            type: "number",
            value: days,
            attrs: ' inputmode="numeric" min="0" step="1"',
          })}<button class="btn" type="submit">Check</button>
        </form>
        ${table({
          caption: "Backdated journals",
          rows: back.flagged,
          emptyText: "No journal is backdated by that many days.",
          columns: [
            { label: "Journal", rowHeader: true, render: (j) => `J${j.journal_number}` },
            { label: "Dated", render: (j) => date(j.date) },
            { label: "Recorded", render: (j) => date(j.created_at.slice(0, 10)) },
            { label: "Gap", num: true, render: (j) => `${j.days_gap} days` },
            { label: "Source", render: (j) => label(j.source_type) },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-ua">
        <h2 id="h-ua">Postings by people who have since lost the right to post</h2>
        ${table({
          caption: "Postings to review",
          rows: unauth.flagged,
          emptyText: "Nothing to review.",
          columns: [
            { label: "Journal", rowHeader: true, render: (j) => `J${j.journal_number}` },
            { label: "Dated", render: (j) => date(j.date) },
            { label: "Why it is listed", render: (j) => j.reasons.join("; ") },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-co">
        <h2 id="h-co">Corrections</h2>
        <p class="hint">
          A correction reverses the journal and posts the right figures, so both stay in the record.
        </p>
        ${table({
          caption: "Corrections made",
          rows: corr,
          emptyText: "No journal has been corrected.",
          columns: [
            {
              label: "Original",
              rowHeader: true,
              render: (x) => x.original_journal_id.slice(0, 8),
            },
            { label: "Reason", key: "reason" },
            { label: "Date", render: (x) => date(x.created_at.slice(0, 10)) },
          ],
        })}
        ${f("correct", { submit: "Correct journal" })}
      </section>`,
    mount(root) {
      const done = (m) => {
        toast(m);
        ctx.refresh();
      };
      if (!susp.designated)
        mountForm(root, "#f-designate", forms.designate.fields, c.currency, async (b) => {
          await api.post(`${P}/controls/suspense/designate`, b);
          done("Suspense account chosen.");
        });
      else {
        mountForm(root, "#f-park", forms.park.fields, c.currency, async (b) => {
          await api.post(`${P}/controls/suspense/items`, b);
          done("Amount parked in suspense.");
        });
        if (open.length)
          mountForm(root, "#f-clear", forms.clear.fields, c.currency, async (b) => {
            const { item_id, ...rest } = b;
            await api.post(`${P}/controls/suspense/items/${enc(item_id)}/clear`, rest);
            done("Suspense item cleared.");
          });
      }
      mountForm(
        root,
        "#f-correct",
        forms.correct.fields.map((x) => (x.name === "lines" ? { ...x, type: "text" } : x)),
        c.currency,
        async (b) => {
          await api.post(`${P}/controls/corrections`, {
            ...b,
            lines: parseCorrectionLines(b.lines, c.currency),
          });
          done("Journal corrected.");
        },
      );
    },
  };
}

// ---- /c/:cid/compare ------------------------------------------------------------------------------------------------------------------------
export async function compare(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const [periods, years] = await Promise.all([
    api.listAll(`${P}/periods`),
    api.get(`${P}/fiscal-years`).then((r) => r.items),
  ]);
  const popt = periods.map((p) => ({ value: p.id, label: p.name })),
    yopt = years.map((y) => ({ value: y.id, label: y.name }));
  const pa = periods.find((p) => p.id === query.a)?.id || "",
    pb = periods.find((p) => p.id === query.b)?.id || "";
  const ids = [query.y1, query.y2, query.y3].filter((id) => years.some((y) => y.id === id));
  const [pc, yc] = await Promise.all([
    pa && pb && pa !== pb ? api.get(`${P}/comparison/periods`, { a: pa, b: pb }) : null,
    ids.length >= 2 ? api.get(`${P}/fiscal-years/compare`, { ids: ids.join(",") }) : null,
  ]);
  const varianceTable = (caption, rows, a, b) =>
    table({
      caption,
      rows,
      emptyText: "No figures in either period.",
      columns: [
        { label: "Account", rowHeader: true, render: (r) => `${r.code} ${r.name}` },
        { label: a, num: true, render: (r) => amount(r.amount_a_minor, c.currency) },
        { label: b, num: true, render: (r) => amount(r.amount_b_minor, c.currency) },
        { label: "Change", num: true, render: (r) => amount(r.variance_minor, c.currency) },
        { label: "Change %", num: true, render: (r) => bp(r.variance_bp) },
      ],
    });
  const fy = {
    id: "f-fy",
    title: "Create a fiscal year",
    fields: [
      { name: "name", label: "Name", required: true, hint: "For example FY2027" },
      { name: "start_date", label: "Starts", type: "date", required: true },
      { name: "end_date", label: "Ends", type: "date", required: true },
    ],
  };
  const sel = (id, name, text, value, options) =>
    field({
      id,
      name,
      label: text,
      value,
      options: [{ value: "", label: "(choose)" }, ...options],
    });
  return {
    title: "Compare periods and years",
    company: c,
    tab: "compare",
    body: html`${pageHeader("Compare periods and years", {
        sub: "Both comparisons are read from the ledger. Change is the second figure minus the first.",
      })}
      <section class="panel" aria-labelledby="h-pc">
        <h2 id="h-pc">Two periods</h2>
        ${periods.length < 2
          ? notice(
              "info",
              "Create at least two accounting periods first (Chart of accounts and periods).",
            )
          : html` <form
              class="inline-form"
              data-nav="${companyHref(c.id, "/compare")}"
              aria-label="Periods"
            >
              ${sel("f-pa", "a", "First period", pa, popt)}${sel(
                "f-pb",
                "b",
                "Second period",
                pb,
                popt,
              )}<button class="btn" type="submit">Compare</button>
            </form>`}
        ${pa && pa === pb ? notice("error", "Choose two different periods.") : ""}
        ${pc
          ? html`${dl([
                [pc.period_a.name + " net profit", amount(pc.net_profit_a_minor, c.currency)],
                [pc.period_b.name + " net profit", amount(pc.net_profit_b_minor, c.currency)],
                ["Change", amount(pc.net_profit_variance_minor, c.currency)],
              ])}
              <h3>Revenue</h3>
              ${varianceTable(
                "Revenue by account",
                pc.revenue_variance,
                pc.period_a.name,
                pc.period_b.name,
              )}
              <h3>Expenses</h3>
              ${varianceTable(
                "Expenses by account",
                pc.expense_variance,
                pc.period_a.name,
                pc.period_b.name,
              )}`
          : ""}
      </section>
      <section class="panel" aria-labelledby="h-yc">
        <h2 id="h-yc">Fiscal years</h2>
        ${years.length < 2
          ? notice("info", "Create two or more fiscal years to compare them.")
          : html` <form
              class="inline-form"
              data-nav="${companyHref(c.id, "/compare")}"
              aria-label="Fiscal years"
            >
              ${sel("f-y1", "y1", "Earlier year", query.y1 || "", yopt)}${sel(
                "f-y2",
                "y2",
                "Next year",
                query.y2 || "",
                yopt,
              )}${sel("f-y3", "y3", "Third year (optional)", query.y3 || "", yopt)}<button
                class="btn"
                type="submit"
              >
                Compare
              </button>
            </form>`}
        ${yc
          ? table({
              caption: "Fiscal years side by side",
              rows: yc.years,
              columns: [
                { label: "Year", rowHeader: true, render: (y) => y.fiscal_year.name },
                {
                  label: "Revenue",
                  num: true,
                  render: (y) => amount(y.total_revenue_minor, c.currency),
                },
                {
                  label: "Expenses",
                  num: true,
                  render: (y) => amount(y.total_expenses_minor, c.currency),
                },
                {
                  label: "Net profit",
                  num: true,
                  render: (y) => amount(y.net_profit_minor, c.currency),
                },
                {
                  label: "Change in profit",
                  num: true,
                  render: (y) =>
                    y.net_profit_variance_minor === null
                      ? ""
                      : amount(y.net_profit_variance_minor, c.currency),
                },
                { label: "Change %", num: true, render: (y) => bp(y.net_profit_variance_bp) },
                {
                  label: "Assets",
                  num: true,
                  render: (y) => amount(y.total_assets_minor, c.currency),
                },
                {
                  label: "Equity",
                  num: true,
                  render: (y) => amount(y.total_equity_minor, c.currency),
                },
              ],
            })
          : ""}
        ${table({
          caption: "Fiscal years",
          rows: years,
          emptyText: "No fiscal year yet.",
          columns: [
            { label: "Year", rowHeader: true, key: "name" },
            { label: "From", render: (y) => date(y.start_date) },
            { label: "To", render: (y) => date(y.end_date) },
            { label: "Current", render: (y) => (y.is_current ? badge("Current", "good") : "") },
          ],
        })}
        ${panelForm({
          ...fy,
          currency: c.currency,
          submitText: "Create fiscal year",
          open: !years.length,
        })}
      </section>`,
    mount(root) {
      mountForm(root, "#f-fy", fy.fields, c.currency, async (b) => {
        await api.post(`${P}/fiscal-years`, b);
        toast("Fiscal year created.");
        ctx.refresh();
      });
    },
  };
}

// ---- /c/:cid/closing ------------------------------------------------------------------------------------------------------------------------
export async function closing(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const to = isIsoDate(query.to) ? query.to : today().slice(0, 4) + "-12-31";
  const [chk, done, years] = await Promise.all([
    api.get(`${P}/closing/checklist`, { to_date: to }),
    api.get(`${P}/closing`).then((r) => r.items),
    api.get(`${P}/fiscal-years`).then((r) => r.items),
  ]);
  const close = {
    id: "f-close",
    title: "Post the closing entries",
    fields: [
      { name: "to_date", label: "Close the books up to", type: "date", required: true, value: to },
      {
        name: "retained_earnings_account",
        label: "Retained earnings account code",
        value: "3100",
        hint: "Profit or loss for the whole period is moved here.",
      },
    ],
  };
  const roll = {
    id: "f-roll",
    title: "Close a fiscal year and open the next",
    fields: [
      {
        name: "fiscal_year_id",
        label: "Year to close",
        type: "select",
        required: true,
        options: years.map((y) => ({ value: y.id, label: `${y.name} (to ${date(y.end_date)})` })),
      },
      { name: "new_name", label: "Next year's name", required: true },
      { name: "new_start", label: "Starts", type: "date", required: true },
      { name: "new_end", label: "Ends", type: "date", required: true },
    ],
  };
  return {
    title: "Year-end closing",
    company: c,
    tab: "closing",
    body: html`${pageHeader("Year-end closing", {
        sub: "Closing moves every revenue and expense balance into retained earnings. Balance sheet accounts carry forward untouched.",
      })}
      <section class="panel" aria-labelledby="h-ck">
        <h2 id="h-ck">Ready to close up to ${date(to)}?</h2>
        <form
          class="inline-form"
          data-nav="${companyHref(c.id, "/closing")}"
          aria-label="Closing date"
        >
          ${field({
            id: "f-to",
            name: "to",
            label: "Up to",
            type: "date",
            value: to,
            required: true,
          })}<button class="btn" type="submit">Check</button>
        </form>
        ${notice(
          chk.ready_to_close ? "success" : "error",
          chk.ready_to_close
            ? "Every check passes. You can post the closing entries."
            : "Something needs attention before the books can be closed.",
        )}
        ${table({
          caption: "Closing checklist",
          rows: chk.items,
          columns: [
            { label: "Check", rowHeader: true, render: (i) => label(i.code) },
            {
              label: "Result",
              render: (i) => (i.ok ? badge("Passed", "good") : badge("Needs attention", "bad")),
            },
            { label: "Detail", key: "detail" },
          ],
        })}
      </section>
      <section class="panel" aria-labelledby="h-cl">
        <h2 id="h-cl">Closing entries posted</h2>
        ${table({
          caption: "Closings",
          rows: done,
          emptyText: "The books have not been closed yet.",
          columns: [
            { label: "Up to", rowHeader: true, render: (x) => date(x.to_date) },
            { label: "From", render: (x) => date(x.from_date) },
            {
              label: "Profit moved",
              num: true,
              render: (x) => amount(x.net_profit_minor, c.currency),
            },
          ],
        })}
        ${panelForm({
          ...close,
          currency: c.currency,
          submitText: "Close the books",
          open: chk.ready_to_close && !done.length,
        })}
        ${years.length
          ? panelForm({ ...roll, currency: c.currency, submitText: "Close year and open next" })
          : notice("info", "Create a fiscal year (Compare periods) to roll a year over.")}
      </section>`,
    mount(root) {
      mountForm(root, "#f-close", close.fields, c.currency, async (b) => {
        if (
          !(await confirmAction(
            `Post the closing entries up to ${date(b.to_date)}? The next closing must be after this date.`,
            { confirmText: "Close the books", danger: false },
          ))
        )
          return;
        await api.post(`${P}/closing`, b);
        toast("Closing entries posted.");
        ctx.refresh();
      });
      mountForm(root, "#f-roll", roll.fields, c.currency, async (b) => {
        const { fiscal_year_id, ...rest } = b;
        if (
          !(await confirmAction(
            "This closes the year, locks its periods and opens the next year with its periods.",
            { confirmText: "Roll over", danger: false },
          ))
        )
          return;
        await api.post(`${P}/fiscal-years/${enc(fiscal_year_id)}/rollover`, rest);
        toast("Year closed and the next year opened.");
        ctx.refresh();
      });
    },
  };
}

// ---- /c/:cid/treasury -----------------------------------------------------------------------------------------------------------------------
export async function treasury(ctx) {
  const { api, company: c, query } = ctx,
    P = base(c);
  const asAt = isIsoDate(query.as_at) ? query.as_at : today(),
    horizon = isIsoDate(query.horizon) && query.horizon >= asAt ? query.horizon : addDays(asAt, 30);
  const soft = (p) =>
    p.catch((e) => {
      if (e.status === 422) return { problem: e.detail };
      throw e;
    });
  const [tas, sch, accounts, pos] = await Promise.all([
    api.get(`${P}/treasury/accounts`).then((r) => r.items),
    api.get(`${P}/treasury/schedules`).then((r) => r.items),
    api.listAll(`${P}/accounts`),
    soft(api.get(`${P}/treasury/position`, { as_at: asAt })),
  ]);
  const [fc, lq] = pos.problem
    ? [null, null]
    : await Promise.all([
        soft(api.get(`${P}/treasury/forecast`, { as_at: asAt, horizon_end: horizon })),
        soft(api.get(`${P}/treasury/liquidity`, { as_at: asAt, horizon_end: horizon })),
      ]);
  const reg = new Set(tas.map((t) => t.account_code));
  const assets = accounts
    .filter((a) => a.active && !a.control && a.type === "ASSET" && !reg.has(a.code))
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  const treasuryOpts = tas
    .filter((t) => t.status === "ACTIVE")
    .map((t) => ({ value: t.account_code, label: `${t.account_code} ${t.account_name}` }));
  const allOpts = accounts
    .filter((a) => a.active && !a.control)
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  const live = sch.filter((s) => s.status === "DRAFT" || s.status === "APPROVED");
  const forms = {
    register: {
      id: "f-reg",
      title: "Register a bank or cash account",
      fields: [
        {
          name: "account_code",
          label: "Ledger account",
          type: "select",
          required: true,
          options: assets,
        },
        {
          name: "kind",
          label: "Kind",
          type: "select",
          required: true,
          value: "BANK",
          options: [
            { value: "BANK", label: "Bank" },
            { value: "CASH", label: "Cash" },
          ],
        },
        { name: "bank_name", label: "Bank name" },
        { name: "account_number", label: "Account number" },
      ],
    },
    transfer: {
      id: "f-xfer",
      title: "Move cash between accounts",
      fields: [
        { name: "date", label: "Date", type: "date", required: true, value: "today" },
        {
          name: "from_account",
          label: "From",
          type: "select",
          required: true,
          options: treasuryOpts,
        },
        { name: "to_account", label: "To", type: "select", required: true, options: treasuryOpts },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        { name: "description", label: "Note" },
      ],
    },
    schedule: {
      id: "f-sch",
      title: "Schedule a payment or receipt",
      fields: [
        {
          name: "kind",
          label: "Kind",
          type: "select",
          required: true,
          value: "payments",
          options: [
            { value: "payments", label: "Payment (money out)" },
            { value: "receipts", label: "Receipt (money in)" },
          ],
        },
        {
          name: "account_code",
          label: "Bank or cash account",
          type: "select",
          required: true,
          options: treasuryOpts,
        },
        {
          name: "contra_account_code",
          label: "Other account",
          type: "select",
          required: true,
          options: allOpts,
        },
        { name: "amount_minor", label: "Amount", type: "money", required: true },
        { name: "due_date", label: "Due", type: "date", required: true },
        { name: "description", label: "What for", required: true },
        { name: "counterparty", label: "Who" },
      ],
    },
    act: {
      id: "f-act",
      title: "Approve, run or cancel a schedule",
      hint: "Drafting is open to everyone in the company; approving is for staff. Running posts the journal.",
      fields: [
        {
          name: "schedule_id",
          label: "Schedule",
          type: "select",
          required: true,
          options: live.map((s) => ({
            value: s.id,
            label: `${label(s.kind)} ${s.description}, due ${date(s.due_date)} (${label(s.status)})`,
          })),
        },
        {
          name: "action",
          label: "Do",
          type: "select",
          required: true,
          value: "approve",
          options: [
            { value: "approve", label: "Approve" },
            { value: "execute", label: "Run now" },
            { value: "cancel", label: "Cancel" },
          ],
        },
        { name: "reason", label: "Reason (needed to cancel)" },
      ],
    },
  };
  const days = (rows, cols) =>
    table({
      caption: "Days with money moving, and any day the balance would go below zero",
      rows: rows.filter((d) => d.shortfall || cols.some((k) => d[k] !== 0)).slice(0, 60),
      emptyText: "No scheduled money moves in this period.",
      columns: [
        { label: "Date", rowHeader: true, render: (d) => date(d.date) },
        ...cols.map((k) => ({
          label: label(k.replace(/_minor$/, "")),
          num: true,
          render: (d) => amount(d[k], c.currency),
        })),
        {
          label: "Projected balance",
          num: true,
          render: (d) => amount(d.projected_balance_minor, c.currency),
        },
        { label: "Below zero", render: (d) => (d.shortfall ? badge("Shortfall", "bad") : "") },
      ],
    });
  return {
    title: "Treasury",
    company: c,
    tab: "treasury",
    body: html`${pageHeader("Treasury", {
        sub: "Bank and cash accounts, what is in them, and what is expected to move.",
      })}
      <section class="panel" aria-labelledby="h-ta">
        <h2 id="h-ta">Bank and cash accounts</h2>
        ${table({
          caption: "Treasury accounts",
          rows: tas,
          emptyText: "No bank or cash account is registered yet.",
          columns: [
            {
              label: "Account",
              rowHeader: true,
              render: (t) => `${t.account_code} ${t.account_name}`,
            },
            { label: "Kind", render: (t) => label(t.kind) },
            { label: "Bank", render: (t) => t.bank_name || "" },
            { label: "Status", render: (t) => statusBadge(t.status) },
          ],
        })}
        ${assets.length
          ? panelForm({
              ...forms.register,
              currency: c.currency,
              submitText: "Register account",
              open: !tas.length,
            })
          : ""}
      </section>
      <section class="panel" aria-labelledby="h-tp">
        <h2 id="h-tp">Cash position</h2>
        <form class="inline-form" data-nav="${companyHref(c.id, "/treasury")}" aria-label="Dates">
          ${field({
            id: "f-asat",
            name: "as_at",
            label: "As at",
            type: "date",
            value: asAt,
            required: true,
          })}${field({
            id: "f-hor",
            name: "horizon",
            label: "Forecast to",
            type: "date",
            value: horizon,
            required: true,
          })}<button class="btn" type="submit">Show</button>
        </form>
        ${pos.problem
          ? notice("info", "Register a bank or cash account to see your position.")
          : html`${dl([
              ["Total cash", amount(pos.total_minor, c.currency)],
              ["Accounts", String(pos.accounts.length)],
            ])}
            ${table({
              caption: "Balance by account",
              rows: pos.accounts,
              columns: [
                { label: "Account", rowHeader: true, render: (a) => `${a.account} ${a.name}` },
                { label: "Kind", render: (a) => label(a.kind) },
                { label: "Balance", num: true, render: (a) => amount(a.balance_minor, c.currency) },
              ],
            })}`}
        ${treasuryOpts.length > 1
          ? panelForm({ ...forms.transfer, currency: c.currency, submitText: "Move cash" })
          : ""}
      </section>
      <section class="panel" aria-labelledby="h-ts">
        <h2 id="h-ts">Scheduled payments and receipts</h2>
        ${table({
          caption: "Schedules",
          rows: sch,
          emptyText: "Nothing is scheduled.",
          columns: [
            { label: "What for", rowHeader: true, key: "description" },
            { label: "Kind", render: (s) => label(s.kind) },
            { label: "Due", render: (s) => date(s.due_date) },
            { label: "Amount", num: true, render: (s) => amount(s.amount_minor, c.currency) },
            { label: "Status", render: (s) => statusBadge(s.status) },
          ],
        })}
        ${treasuryOpts.length
          ? panelForm({ ...forms.schedule, currency: c.currency, submitText: "Schedule it" })
          : ""}${live.length
          ? panelForm({ ...forms.act, currency: c.currency, submitText: "Go" })
          : ""}
      </section>
      ${fc && !fc.problem
        ? html`<section class="panel" aria-labelledby="h-tf">
            <h2 id="h-tf">Forecast to ${date(horizon)}</h2>
            ${fc.any_shortfall
              ? notice(
                  "error",
                  `The balance would go below zero. Lowest point: ${amount(fc.lowest_projected_minor, c.currency)}.`,
                )
              : notice(
                  "success",
                  `The balance stays above zero. Lowest point: ${amount(fc.lowest_projected_minor, c.currency)}.`,
                )}
            <h3>Approved schedules only</h3>
            ${days(fc.days, ["net_scheduled_minor"])}
            ${lq && !lq.problem
              ? html`<h3>With invoices falling due</h3>
                  <p class="hint">
                    Adds open customer invoices (money in) and supplier invoices (money out) by due
                    date.
                  </p>
                  ${days(lq.days, ["scheduled_net_minor", "ar_ap_net_minor"])}`
              : ""}
          </section>`
        : ""}`,
    mount(root) {
      const done = (m) => {
        toast(m);
        ctx.refresh();
      };
      const bodyOf = (b) =>
        Object.fromEntries(Object.entries(b).filter(([, v]) => v !== "" && v !== undefined));
      if (assets.length)
        mountForm(root, "#f-reg", forms.register.fields, c.currency, async (b) => {
          await api.post(`${P}/treasury/accounts`, bodyOf(b));
          done("Account registered.");
        });
      if (treasuryOpts.length > 1)
        mountForm(root, "#f-xfer", forms.transfer.fields, c.currency, async (b) => {
          await api.post(`${P}/treasury/transfers`, bodyOf(b));
          done("Cash moved.");
        });
      if (treasuryOpts.length)
        mountForm(root, "#f-sch", forms.schedule.fields, c.currency, async (b) => {
          const { kind, ...rest } = b;
          await api.post(`${P}/treasury/schedules/${kind}`, bodyOf(rest));
          done("Scheduled.");
        });
      if (live.length)
        mountForm(root, "#f-act", forms.act.fields, c.currency, async (b) => {
          const url = `${P}/treasury/schedules/${enc(b.schedule_id)}/${b.action}`;
          if (b.action === "cancel") {
            if (!b.reason) throw new Error("Give a reason to cancel.");
            await api.post(url, { reason: b.reason });
          } else await api.post(url, {});
          done(
            { approve: "Approved.", execute: "Posted to the ledger.", cancel: "Cancelled." }[
              b.action
            ],
          );
        });
    },
  };
}
