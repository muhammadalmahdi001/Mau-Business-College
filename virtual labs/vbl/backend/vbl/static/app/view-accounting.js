import { html, raw } from "./html.js";
import {
  pageHeader,
  table,
  amount,
  notice,
  dateRange,
  asAtForm,
  pager,
  badge,
  statusBadge,
  field,
  can,
} from "./components.js";
import { companyHref } from "./layout.js";
import * as post from "./view-post.js";
import { periodPanel } from "./view-batch43.js";
import { renamePanel, wireRename } from "./view-batch46.js";
import { date, money, yearStart, yearEnd, today, isIsoDate, label, pct } from "./format.js";

const enc = encodeURIComponent;
const base = (c) => `/companies/${enc(c.id)}`;

export async function accounts(ctx) {
  const { api, company: c, me } = ctx;
  const staff = can(me, "accounting.manage");
  const pp = periodPanel();
  const [accs, periods] = await Promise.all([
    api.listAll(`${base(c)}/accounts`),
    api.get(`${base(c)}/periods`),
  ]);
  const byType = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"];
  const sorted = [...accs].sort(
    (a, b) => byType.indexOf(a.type) - byType.indexOf(b.type) || a.code.localeCompare(b.code),
  );
  return {
    title: "Chart of accounts",
    company: c,
    tab: "accounts",
    body: html`${pageHeader("Chart of accounts", { sub: `${accs.length} accounts` })}
      ${table({
        caption: "Chart of accounts",
        rows: sorted,
        emptyText: "This company has no chart of accounts yet.",
        columns: [
          {
            label: "Code",
            rowHeader: true,
            render: (a) =>
              html`<a href="${companyHref(c.id, "/ledger/" + enc(a.code))}">${a.code}</a>`,
          },
          { label: "Account", key: "name" },
          { label: "Type", render: (a) => label(a.type) },
          { label: "Control account", render: (a) => (a.control ? badge(a.control) : "") },
          { label: "Status", render: (a) => statusBadge(a.active ? "ACTIVE" : "CLOSED") },
          {
            label: "Change",
            render: (a) =>
              html`<button
                class="btn btn-quiet"
                type="button"
                data-toggle="${a.id}"
                data-to="${a.active ? "0" : "1"}"
              >
                ${a.active ? "Deactivate" : "Activate"} ${a.code}
              </button>`,
          },
        ],
      })}
      ${accs.length
        ? ""
        : html`<div class="actions">
            <button class="btn btn-primary" type="button" data-seed>
              Load the default chart of accounts
            </button>
          </div>`}
      ${post.accountForm()} ${staff ? renamePanel(accs) : ""}
      <section class="panel" aria-labelledby="h-per">
        <h2 id="h-per">Accounting periods</h2>
        ${table({
          caption: "Accounting periods",
          rows: periods.items,
          emptyText: "No periods have been created.",
          columns: [
            { label: "Period", key: "name", rowHeader: true },
            { label: "Starts", render: (p) => date(p.start_date) },
            { label: "Ends", render: (p) => date(p.end_date) },
            {
              label: "Status",
              render: (p) => statusBadge(p.stage === "LOCKED" ? "LOCKED" : p.status),
            },
            ...(staff
              ? [
                  {
                    label: "Change",
                    render: (p) =>
                      p.stage === "LOCKED"
                        ? html`<span class="muted">Locked</span>`
                        : p.status === "OPEN"
                          ? html`<button class="btn btn-quiet" type="button" data-close="${p.id}">
                              Close ${p.name}
                            </button>`
                          : html`<button class="btn btn-quiet" type="button" data-reopen="${p.id}">
                              Reopen ${p.name}
                            </button>`,
                  },
                ]
              : []),
          ],
        })}
      </section>
      <p class="hint">
        Locked periods and who locked them are on the
        <a href="${companyHref(c.id, "/periods")}">period locks</a> page. A locked period cannot be
        reopened here.
      </p>
      ${post.periodForms(periods.items, staff)} ${staff ? pp.node : ""}`,
    mount(root) {
      post.mountAccounts(root, ctx);
      if (staff) {
        wireRename(root, ctx.api, ctx, accs);
        pp.mount(root, ctx.api, base(c), ctx);
      }
    },
  };
}

export async function journals(ctx) {
  const { api, company: c, query } = ctx;
  const limit = 25,
    offset = Math.max(0, parseInt(query.offset || "0", 10) || 0);
  const page = await api.get(`${base(c)}/journals`, { limit, offset });
  return {
    title: "Journals",
    company: c,
    tab: "journals",
    body: html`${pageHeader("Journals", {
      sub: `${page.total} entries, newest first`,
      actions: html`<a class="btn" href="${companyHref(c.id, "/journals/drafts")}">For approval</a>
        <a class="btn btn-primary" href="${companyHref(c.id, "/journals/new")}">New journal</a>`,
    })}
    ${table({
      caption: "Journal entries",
      rows: page.items,
      emptyText: "No entries have been posted.",
      columns: [
        {
          label: "No.",
          num: true,
          rowHeader: true,
          render: (j) =>
            html`<a href="${companyHref(c.id, "/journals/" + enc(j.id))}">${j.number}</a>`,
        },
        { label: "Date", render: (j) => date(j.date) },
        { label: "Description", key: "description" },
        { label: "Source", render: (j) => label(j.source_type) },
      ],
    })}
    ${pager(page, (o) => companyHref(c.id, "/journals", { offset: o }))}`,
  };
}

export async function journal(ctx) {
  const { api, company: c, params } = ctx;
  const [j, per] = await Promise.all([
    api.get(`${base(c)}/journals/${enc(params.jid)}`),
    api.get(`${base(c)}/periods`),
  ]);
  const lines = j.lines || [];
  const dr = lines.reduce((s, l) => s + (l.debit_minor || 0), 0),
    cr = lines.reduce((s, l) => s + (l.credit_minor || 0), 0);
  return {
    title: `Journal ${j.number}`,
    company: c,
    tab: "journals",
    body: html`${pageHeader(`Journal ${j.number}`, {
        sub: `${date(j.date)} · ${label(j.source_type)}`,
        actions: html`<a class="btn btn-quiet" href="${companyHref(c.id, "/journals")}"
          >All journals</a
        >`,
      })}
      <p>${j.description}</p>
      ${j.reverses_journal_id
        ? notice(
            "info",
            "This entry reverses an earlier one.",
            html`<a href="${companyHref(c.id, "/journals/" + enc(j.reverses_journal_id))}"
              >View original</a
            >`,
          )
        : ""}
      ${table({
        caption: `Lines of journal ${j.number}`,
        rows: lines,
        columns: [
          {
            label: "Account",
            rowHeader: true,
            render: (l) =>
              html`<a href="${companyHref(c.id, "/ledger/" + enc(l.account))}">${l.account}</a>
                ${l.account_name}`,
          },
          { label: "Memo", key: "memo" },
          {
            label: "Debit",
            num: true,
            render: (l) => amount(l.debit_minor, c.currency, { blankZero: true }),
          },
          {
            label: "Credit",
            num: true,
            render: (l) => amount(l.credit_minor, c.currency, { blankZero: true }),
          },
        ],
        foot: ["Totals", "", amount(dr, c.currency), amount(cr, c.currency)],
      })}
      <p class="check ${dr === cr ? "ok" : "bad"}" role="status">
        ${dr === cr
          ? "Debits equal credits."
          : `Out of balance by ${money(Math.abs(dr - cr), c.currency)}.`}
      </p>
      ${post.reverseForm(j, per.items)}`,
    mount(root) {
      post.mountReverse(root, ctx, j);
    },
  };
}

export async function trialBalance(ctx) {
  const { api, company: c, query } = ctx;
  const as_at = isIsoDate(query.as_at) ? query.as_at : "";
  const tb = await api.get(`${base(c)}/trial-balance`, as_at ? { as_at } : {});
  const rows = tb.rows || [];
  const dr = rows.reduce((s, r) => s + r.debit_minor, 0),
    cr = rows.reduce((s, r) => s + r.credit_minor, 0);
  return {
    title: "Trial balance",
    company: c,
    tab: "trial-balance",
    body: html`${pageHeader("Trial balance", {
      sub: as_at ? `As at ${date(as_at)}` : "All posted entries",
    })}
    ${asAtForm({ action: companyHref(c.id, "/trial-balance"), as_at: as_at || today() })}
    ${table({
      caption: "Trial balance",
      rows,
      emptyText: "Nothing has been posted yet.",
      columns: [
        {
          label: "Code",
          rowHeader: true,
          render: (r) =>
            html`<a href="${companyHref(c.id, "/ledger/" + enc(r.code))}">${r.code}</a>`,
        },
        { label: "Account", key: "name" },
        {
          label: "Debit",
          num: true,
          render: (r) => amount(r.debit_minor, c.currency, { blankZero: true }),
        },
        {
          label: "Credit",
          num: true,
          render: (r) => amount(r.credit_minor, c.currency, { blankZero: true }),
        },
      ],
      foot: ["Totals", "", amount(dr, c.currency), amount(cr, c.currency)],
    })}
    ${rows.length
      ? html`<p class="check ${dr === cr ? "ok" : "bad"}" role="status">
          ${dr === cr
            ? "The trial balance balances."
            : `Out of balance by ${money(Math.abs(dr - cr), c.currency)}. Look for a one-sided entry or a transposed figure.`}
        </p>`
      : ""}`,
  };
}

function statementSection(title, rows, cur, totalLabel, total) {
  return html`<section class="panel" aria-label="${title}">
    <h2>${title}</h2>
    ${table({
      caption: title,
      rows,
      emptyText: "None.",
      columns: [
        { label: "Account", rowHeader: true, render: (r) => html`${r.code} ${r.name}` },
        { label: "Amount", num: true, render: (r) => amount(r.amount_minor, cur) },
      ],
      foot: total === undefined ? undefined : [totalLabel, amount(total, cur)],
    })}
  </section>`;
}

export async function profitAndLoss(ctx) {
  const { api, company: c, query } = ctx;
  const from = isIsoDate(query.from) ? query.from : yearStart(),
    to = isIsoDate(query.to) ? query.to : yearEnd();
  const [pl, kp] = await Promise.all([
    api.get(`${base(c)}/profit-and-loss`, { from_date: from, to_date: to }),
    api.get(`${base(c)}/analytics/kpis`, { from_date: from, to_date: to }).catch(() => null),
  ]);
  const k = kp?.kpis;
  return {
    title: "Profit and loss",
    company: c,
    tab: "profit-and-loss",
    body: html`${pageHeader("Profit and loss", { sub: `${date(from)} to ${date(to)}` })}
      ${dateRange({ action: companyHref(c.id, "/profit-and-loss"), from, to })}
      ${statementSection(
        "Revenue",
        pl.revenue,
        c.currency,
        "Total revenue",
        pl.total_revenue_minor,
      )}
      ${statementSection(
        "Expenses",
        pl.expenses,
        c.currency,
        "Total expenses",
        pl.total_expenses_minor,
      )}
      <p class="result ${pl.net_profit_minor < 0 ? "loss" : "profit"}">
        <span>${pl.net_profit_minor < 0 ? "Net loss" : "Net profit"}</span> ${amount(
          pl.net_profit_minor,
          c.currency,
        )}
      </p>
      ${k
        ? html`<section class="panel" aria-labelledby="h-kpi">
            <h2 id="h-kpi">Ratios for this period</h2>
            <dl class="stats">
              ${[
                ["Revenue", amount(k.revenue_minor, c.currency)],
                ["Net profit", amount(k.net_profit_minor, c.currency)],
                ["Gross margin", pct(k.gross_margin_pct), "gross_margin_pct"],
                ["Net margin", pct(k.net_margin_pct), "net_margin_pct"],
                ["Current ratio", k.current_ratio ?? "n/a", "current_ratio"],
                ["Working capital", amount(k.working_capital_minor, c.currency)],
                ["Receivable days", k.receivable_days ?? "n/a", "receivable_days"],
                ["Payable days", k.payable_days ?? "n/a"],
                ["Asset turnover", k.asset_turnover ?? "n/a"],
              ].map(
                ([n, v, key]) =>
                  html`<div class="stat">
                    <dt>${n}</dt>
                    <dd>${v} ${key && kp.status?.[key] ? statusBadge(kp.status[key]) : ""}</dd>
                  </div>`,
              )}
            </dl>
            <p class="hint">
              Green, amber and red are shown for the four ratios that have a target. Trend over the
              period: ${label(kp.trend_direction || "flat")}.
            </p>
            ${(kp.months || []).length > 1
              ? table({
                  caption: "Month by month",
                  rows: kp.months,
                  columns: [
                    { label: "Month", rowHeader: true, key: "month" },
                    {
                      label: "Revenue",
                      num: true,
                      render: (m) => amount(m.revenue_minor, c.currency),
                    },
                    {
                      label: "Expenses",
                      num: true,
                      render: (m) => amount(m.expenses_minor, c.currency),
                    },
                    {
                      label: "Net profit",
                      num: true,
                      render: (m) => amount(m.net_profit_minor, c.currency),
                    },
                    {
                      label: "Revenue change",
                      num: true,
                      render: (m) =>
                        m.revenue_change_pct === null || m.revenue_change_pct === undefined
                          ? ""
                          : pct(m.revenue_change_pct),
                    },
                  ],
                })
              : ""}
          </section>`
        : ""}`,
  };
}

export async function balanceSheet(ctx) {
  const { api, company: c, query } = ctx;
  const as_at = isIsoDate(query.as_at) ? query.as_at : yearEnd();
  const bs = await api.get(`${base(c)}/balance-sheet`, { as_at });
  const eq = [
    ...(bs.equity || []),
    { code: "", name: "Current year earnings", amount_minor: bs.current_earnings_minor },
  ];
  return {
    title: "Balance sheet",
    company: c,
    tab: "balance-sheet",
    body: html`${pageHeader("Balance sheet", { sub: `As at ${date(as_at)}` })}
      ${asAtForm({ action: companyHref(c.id, "/balance-sheet"), as_at })}
      ${statementSection("Assets", bs.assets, c.currency, "Total assets", bs.total_assets_minor)}
      ${statementSection(
        "Liabilities",
        bs.liabilities,
        c.currency,
        "Total liabilities",
        bs.total_liabilities_minor,
      )}
      ${statementSection("Equity", eq, c.currency, "Total equity", bs.total_equity_minor)}
      <p class="check ${bs.balanced ? "ok" : "bad"}" role="status">
        ${bs.balanced
          ? "Assets equal liabilities plus equity."
          : "The balance sheet does not balance. Check the trial balance first."}
      </p>`,
  };
}

export async function ledger(ctx) {
  const { api, company: c, params } = ctx;
  const [led, accs] = await Promise.all([
    api.get(`${base(c)}/ledger/${enc(params.code)}`),
    api.listAll(`${base(c)}/accounts`),
  ]);
  const opts = accs
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }));
  return {
    title: `Ledger ${led.account.code}`,
    company: c,
    tab: "accounts",
    body: html`${pageHeader(`${led.account.code} ${led.account.name}`, {
        sub: `${label(led.account.type)} account ledger`,
      })}
      <form
        class="inline-form"
        data-nav="${companyHref(c.id, "/ledger/:account")}"
        aria-label="Choose an account"
      >
        ${field({
          id: "f-acc",
          name: "account",
          label: "Account",
          options: opts,
          value: led.account.code,
        })}<button class="btn" type="submit">Open</button>
      </form>
      <p class="opening">
        Opening balance <strong>${amount(led.opening_minor, c.currency)}</strong>
      </p>
      ${table({
        caption: `Ledger for ${led.account.name}`,
        rows: led.entries,
        emptyText: "No entries on this account.",
        columns: [
          { label: "Date", rowHeader: true, render: (e) => date(e.date) },
          {
            label: "Journal",
            num: true,
            render: (e) =>
              html`<a href="${companyHref(c.id, "/journals/" + enc(e.journal_id))}"
                >${e.number}</a
              >`,
          },
          { label: "Description", key: "description" },
          {
            label: "Debit",
            num: true,
            render: (e) => amount(e.debit_minor, c.currency, { blankZero: true }),
          },
          {
            label: "Credit",
            num: true,
            render: (e) => amount(e.credit_minor, c.currency, { blankZero: true }),
          },
          { label: "Balance", num: true, render: (e) => amount(e.balance_minor, c.currency) },
        ],
        foot: ["Closing balance", "", "", "", "", amount(led.closing_minor, c.currency)],
      })}`,
  };
}
