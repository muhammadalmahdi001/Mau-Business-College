import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-006",
  lab: "BNKLAB",
  title: "Deposit, withdrawal & transfer posting engine",
  summary:
    "Posts simulated transactions with double-entry ledger lines, enforcing KYC status, minimum balance, overdraft and daily-limit rules; produces statement lines and a balanced trial balance.",
  fields: [
    f("accounts", "json", {
      "ACC-001": { name: "Amina W.", balance: 20000, kyc: "verified", overdraft: 0 },
      "ACC-002": { name: "Brian O.", balance: 5000, kyc: "verified", overdraft: 10000 },
      "ACC-003": { name: "Carol M.", balance: 1000, kyc: "pending", overdraft: 0 },
    }),
    f("rules", "json", { minBalance: 500, dailyWithdrawalLimit: 50000 }),
    f("transactions", "json", [
      { id: "T1", type: "deposit", to: "ACC-001", amount: 15000 },
      { id: "T2", type: "withdraw", from: "ACC-001", amount: 40000 },
      { id: "T3", type: "transfer", from: "ACC-002", to: "ACC-001", amount: 12000 },
      { id: "T4", type: "withdraw", from: "ACC-003", amount: 100 },
      { id: "T5", type: "withdraw", from: "ACC-001", amount: 20000 },
      { id: "T6", type: "deposit", to: "ACC-999", amount: 1 },
    ]),
  ],
  run(i) {
    const A = structuredClone(i.accounts),
      CASH = { bal: 0 },
      out = [],
      ledger = [],
      daily = {},
      stm = {};
    const rej = (t, r) => out.push({ id: t.id, status: "REJECTED", reason: r }),
      line = (t, acct, dr, cr) => ledger.push({ txn: t.id, account: acct, debit: dr, credit: cr });
    for (const t of i.transactions) {
      if (!(t.amount > 0)) {
        rej(t, "Amount must be positive");
        continue;
      }
      const from = t.from && A[t.from],
        to = t.to && A[t.to];
      if ((t.from && !from) || (t.to && !to)) {
        rej(t, "Unknown account");
        continue;
      }
      if ([from, to].some((a) => a && a.kyc !== "verified")) {
        rej(t, "KYC not verified: account restricted");
        continue;
      }
      if (from) {
        const floor = i.rules.minBalance - from.overdraft;
        if (from.balance - t.amount < floor) {
          rej(
            t,
            `Insufficient funds (min balance ${i.rules.minBalance}, overdraft ${from.overdraft})`,
          );
          continue;
        }
        if (t.type === "withdraw") {
          daily[t.from] = (daily[t.from] || 0) + t.amount;
          if (daily[t.from] > i.rules.dailyWithdrawalLimit) {
            daily[t.from] -= t.amount;
            rej(t, `Daily withdrawal limit ${i.rules.dailyWithdrawalLimit} exceeded`);
            continue;
          }
        }
      }
      if (t.type === "deposit") {
        to.balance += t.amount;
        CASH.bal += t.amount;
        line(t, "CASH (GL)", t.amount, 0);
        line(t, t.to, 0, t.amount);
        (stm[t.to] ||= []).push({
          txn: t.id,
          desc: "Cash deposit",
          credit: t.amount,
          balance: to.balance,
        });
      } else if (t.type === "withdraw") {
        from.balance -= t.amount;
        CASH.bal -= t.amount;
        line(t, t.from, t.amount, 0);
        line(t, "CASH (GL)", 0, t.amount);
        (stm[t.from] ||= []).push({
          txn: t.id,
          desc: "Cash withdrawal",
          debit: t.amount,
          balance: from.balance,
        });
      } else if (t.type === "transfer") {
        need(from && to, "transfer needs from and to");
        from.balance -= t.amount;
        to.balance += t.amount;
        line(t, t.from, t.amount, 0);
        line(t, t.to, 0, t.amount);
        (stm[t.from] ||= []).push({
          txn: t.id,
          desc: `Transfer to ${t.to}`,
          debit: t.amount,
          balance: from.balance,
        });
        (stm[t.to] ||= []).push({
          txn: t.id,
          desc: `Transfer from ${t.from}`,
          credit: t.amount,
          balance: to.balance,
        });
      } else {
        rej(t, "Unknown transaction type");
        continue;
      }
      out.push({ id: t.id, status: "POSTED" });
    }
    const dr = sum(ledger.map((l) => l.debit)),
      cr = sum(ledger.map((l) => l.credit));
    return {
      results: out,
      closingBalances: Object.fromEntries(Object.entries(A).map(([k, v]) => [k, v.balance])),
      statements: stm,
      ledger,
      trialBalance: { totalDebits: dr, totalCredits: cr, balanced: dr === cr },
      banner: "SIMULATED TRANSACTIONS - no real money or accounts",
    };
  },
});
