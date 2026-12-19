import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "BNK-106",
  lab: "BNKLAB",
  title: "Double-entry bookkeeping engine: journal to trial balance and financial statements",
  summary:
    "Validates every journal entry balances, posts to ledger accounts using the chart of accounts, produces the trial balance, income statement and balance sheet, and proves the accounting equation (assets = liabilities + equity) with closing of profit to equity.",
  fields: [
    f("chart", "json", {
      Cash: "asset",
      Receivables: "asset",
      Equipment: "asset",
      Payables: "liability",
      Loan: "liability",
      Capital: "equity",
      Sales: "income",
      "Cost of sales": "expense",
      Rent: "expense",
      Salaries: "expense",
      Depreciation: "expense",
      "Accum depreciation": "contra-asset",
    }),
    f("journal", "json", [
      {
        ref: "J1",
        memo: "Owner invests",
        lines: [
          { account: "Cash", dr: 500000 },
          { account: "Capital", cr: 500000 },
        ],
      },
      {
        ref: "J2",
        memo: "Buy equipment on credit",
        lines: [
          { account: "Equipment", dr: 200000 },
          { account: "Payables", cr: 200000 },
        ],
      },
      {
        ref: "J3",
        memo: "Cash sales",
        lines: [
          { account: "Cash", dr: 180000 },
          { account: "Sales", cr: 180000 },
        ],
      },
      {
        ref: "J4",
        memo: "Credit sales",
        lines: [
          { account: "Receivables", dr: 90000 },
          { account: "Sales", cr: 90000 },
        ],
      },
      {
        ref: "J5",
        memo: "Pay rent and salaries",
        lines: [
          { account: "Rent", dr: 40000 },
          { account: "Salaries", dr: 60000 },
          { account: "Cash", cr: 100000 },
        ],
      },
      {
        ref: "J6",
        memo: "Depreciation",
        lines: [
          { account: "Depreciation", dr: 20000 },
          { account: "Accum depreciation", cr: 20000 },
        ],
      },
    ]),
  ],
  run(i) {
    const bal = {},
      errs = [];
    for (const e of i.journal) {
      const dr = sum(e.lines.map((l) => l.dr || 0)),
        cr = sum(e.lines.map((l) => l.cr || 0));
      if (Math.abs(dr - cr) > 0.005)
        errs.push({
          ref: e.ref,
          problem: `unbalanced: debits ${dr} vs credits ${cr}`,
          difference: round(dr - cr, 2),
        });
      for (const l of e.lines) {
        need(i.chart[l.account], `${e.ref}: account "${l.account}" is not in the chart`);
        need(!(l.dr && l.cr), `${e.ref}: a line cannot have both debit and credit`);
        bal[l.account] ||= { dr: 0, cr: 0 };
        bal[l.account].dr += l.dr || 0;
        bal[l.account].cr += l.cr || 0;
      }
    }
    need(!errs.length, `Journal rejected: ${errs.map((x) => `${x.ref} ${x.problem}`).join("; ")}`);
    const net = (a) => bal[a].dr - bal[a].cr,
      tb = Object.keys(bal)
        .sort()
        .map((a) => ({
          account: a,
          type: i.chart[a],
          debit: net(a) > 0 ? round(net(a), 2) : 0,
          credit: net(a) < 0 ? round(-net(a), 2) : 0,
        })),
      by = (t) => Object.keys(bal).filter((a) => i.chart[a] === t),
      inc = sum(by("income").map((a) => -net(a))),
      exp = sum(by("expense").map((a) => net(a))),
      profit = inc - exp,
      assets = sum(by("asset").map(net)) + sum(by("contra-asset").map(net)),
      liab = sum(by("liability").map((a) => -net(a))),
      eq = sum(by("equity").map((a) => -net(a))) + profit;
    return {
      trialBalance: {
        rows: tb,
        totalDebit: round(sum(tb.map((r) => r.debit)), 2),
        totalCredit: round(sum(tb.map((r) => r.credit)), 2),
        balanced: Math.abs(sum(tb.map((r) => r.debit)) - sum(tb.map((r) => r.credit))) < 0.005,
      },
      incomeStatement: {
        revenue: round(inc, 2),
        expenses: Object.fromEntries(by("expense").map((a) => [a, round(net(a), 2)])),
        totalExpenses: round(exp, 2),
        netProfit: round(profit, 2),
        netMarginPct: inc ? round((profit / inc) * 100, 1) : null,
      },
      balanceSheet: {
        assets: Object.fromEntries(
          [...by("asset"), ...by("contra-asset")].map((a) => [a, round(net(a), 2)]),
        ),
        totalAssets: round(assets, 2),
        liabilities: Object.fromEntries(by("liability").map((a) => [a, round(-net(a), 2)])),
        totalLiabilities: round(liab, 2),
        equity: {
          capital: round(sum(by("equity").map((a) => -net(a))), 2),
          retainedProfit: round(profit, 2),
          total: round(eq, 2),
        },
        accountingEquationHolds: Math.abs(assets - (liab + eq)) < 0.005,
      },
      note: "A balanced trial balance does not prove the books are right: wrong accounts, omissions and compensating errors still balance.",
    };
  },
});
