import { defineService } from "../../core/service";
/** Integrity check on a simulated accounting output: the trial balance must balance and every posting must reference a known account. */
export default defineService<
  {
    accounts: Array<{
      code: string;
      type: "asset" | "liability" | "equity" | "income" | "expense";
    }>;
    postings: Array<{ id: string; account: string; debit: number; credit: number }>;
  },
  {
    balanced: boolean;
    totalDebit: number;
    totalCredit: number;
    difference: number;
    problems: string[];
    equationHolds: boolean;
  }
>(
  {
    code: "POE-VBL-005",
    name: "Link accounting exercises and financial records to evidence criteria",
    roles: "any",
  },
  ({ accounts, postings }) => {
    const known = new Map(accounts.map((a) => [a.code, a.type]));
    const problems: string[] = [];
    let d = 0;
    let c = 0;
    const bal: Record<string, number> = {
      asset: 0,
      liability: 0,
      equity: 0,
      income: 0,
      expense: 0,
    };
    for (const p of postings) {
      if (!known.has(p.account)) problems.push(`${p.id}: unknown account ${p.account}`);
      if (p.debit < 0 || p.credit < 0) problems.push(`${p.id}: negative amount`);
      if (p.debit > 0 && p.credit > 0) problems.push(`${p.id}: both debit and credit on one line`);
      d += p.debit;
      c += p.credit;
      const t = known.get(p.account);
      if (t) bal[t] += t === "asset" || t === "expense" ? p.debit - p.credit : p.credit - p.debit;
    }
    const r = (n: number) => Math.round(n * 100) / 100;
    const diff = r(d - c);
    return {
      balanced: diff === 0,
      totalDebit: r(d),
      totalCredit: r(c),
      difference: diff,
      problems,
      equationHolds: r(bal.asset) === r(bal.liability + bal.equity + bal.income - bal.expense),
    };
  },
);
