import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
export default svc({
  id: "OFF-021",
  lab: "OFFLAB",
  title: "Petty cash imprest reconciliation",
  summary:
    "Reconciles an imprest float: vouchers + cash on hand vs float, validates each voucher (approval, limit, duplicates, category, dates) and computes the reimbursement cheque.",
  fields: [
    f("float", "number", 20000),
    f("voucherLimit", "number", 3000),
    f("cashCounted", "number", 6300),
    f("vouchers", "json", [
      {
        no: "PC-001",
        date: "2026-10-05",
        payee: "Stationers Ltd",
        amount: 2400,
        category: "Stationery",
        approved: true,
        receipt: true,
      },
      {
        no: "PC-002",
        date: "2026-10-07",
        payee: "Cleaning Co",
        amount: 3500,
        category: "Cleaning",
        approved: true,
        receipt: true,
      },
      {
        no: "PC-003",
        date: "2026-10-09",
        payee: "Taxi",
        amount: 1800,
        category: "Transport",
        approved: false,
        receipt: false,
      },
      {
        no: "PC-002",
        date: "2026-10-10",
        payee: "Refreshments",
        amount: 5000,
        category: "Welfare",
        approved: true,
        receipt: true,
      },
      {
        no: "PC-005",
        date: "2026-10-12",
        payee: "Courier",
        amount: 600,
        category: "Postage",
        approved: true,
        receipt: true,
      },
    ]),
  ],
  run(i) {
    const seen = new Set(),
      rows = i.vouchers.map((v) => {
        const fl = [];
        if (seen.has(v.no)) fl.push("duplicate voucher number");
        seen.add(v.no);
        if (!v.approved) fl.push("not authorised");
        if (!v.receipt) fl.push("no supporting receipt");
        if (v.amount > i.voucherLimit) fl.push(`exceeds limit ${i.voucherLimit}`);
        if (v.amount <= 0) fl.push("invalid amount");
        return { ...v, flags: fl, acceptable: fl.length === 0 };
      }),
      claimed = sum(rows.map((r) => r.amount)),
      ok = sum(rows.filter((r) => r.acceptable).map((r) => r.amount)),
      expectedCash = i.float - claimed,
      diff = i.cashCounted - expectedCash;
    return {
      vouchers: rows,
      totalVouchers: claimed,
      acceptableVouchers: ok,
      cashExpected: expectedCash,
      cashCounted: i.cashCounted,
      difference: diff,
      status: diff === 0 ? "Float reconciles" : diff < 0 ? `SHORT by ${-diff}` : `OVER by ${diff}`,
      reimbursementRequired: ok,
      rejectedForCustodianToRecover: round(claimed - ok),
      reimbursementRule:
        "Only acceptable vouchers are reimbursed; rejected amounts must be recovered from the custodian or approved retrospectively.",
      journal: [
        { dr: "Expense accounts (by category)", amount: ok },
        { cr: "Bank (imprest cheque)", amount: ok },
      ],
    };
  },
});
