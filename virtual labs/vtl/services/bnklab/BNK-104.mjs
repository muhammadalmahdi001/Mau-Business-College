import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
// Mobile-money ledger simulation with tariff bands, wallet limits and trust-account reconciliation. SYNTHETIC tariffs/limits: configure to the real operator schedule.
export default svc({
  id: "BNK-104",
  lab: "BNKLAB",
  title: "Mobile-money ledger: tariff bands, limits and trust-account reconciliation",
  summary:
    "Processes wallet cash-in, cash-out, send and merchant payments with banded fees, per-transaction and daily limits and agent float, then reconciles total customer e-money to the trust-account balance and detects the break.",
  fields: [
    f(
      "tariff",
      "json",
      {
        send: [
          [100, 0],
          [500, 7],
          [1000, 13],
          [2500, 33],
          [5000, 53],
          [20000, 87],
          [70000, 105],
        ],
        withdraw: [
          [100, 0],
          [2500, 29],
          [5000, 57],
          [20000, 112],
          [70000, 180],
        ],
      },
      "[upTo, fee] bands (synthetic)",
    ),
    f("limits", "json", { perTransaction: 70000, dailyOut: 140000, walletMax: 300000 }),
    f("wallets", "json", { W1: 20000, W2: 1500, AGENT1: 50000, MERCHANT: 0 }),
    f("trustAccountBalance", "number", 71500),
    f("transactions", "json", [
      { id: 1, type: "send", from: "W1", to: "W2", amount: 4000 },
      { id: 2, type: "withdraw", from: "W2", agent: "AGENT1", amount: 3000 },
      { id: 3, type: "send", from: "W2", to: "W1", amount: 90000 },
      { id: 4, type: "pay", from: "W1", to: "MERCHANT", amount: 2500 },
      { id: 5, type: "deposit", to: "W2", agent: "AGENT1", amount: 10000 },
      { id: 6, type: "send", from: "W1", to: "W9", amount: 100 },
    ]),
  ],
  run(i) {
    const fee = (kind, a) => {
        const band = (i.tariff[kind] || []).find(([u]) => a <= u);
        return band ? band[1] : null;
      },
      W = { ...i.wallets },
      rev = { fees: 0 },
      log = [],
      dailyOut = {};
    for (const t of i.transactions) {
      const rej = (why) =>
        log.push({ id: t.id, type: t.type, amount: t.amount, status: "REJECTED", reason: why });
      if (!(t.amount > 0) || t.amount > i.limits.perTransaction) {
        rej(`amount outside 0-${i.limits.perTransaction}`);
        continue;
      }
      const src = t.type === "deposit" ? t.agent : t.from,
        dst = t.type === "withdraw" ? t.agent : t.type === "deposit" ? t.to : t.to;
      for (const w of [src, dst])
        if (W[w] === undefined) {
          rej(`unknown wallet ${w}`);
          break;
        }
      if (W[src] === undefined || W[dst] === undefined) continue;
      const fk = t.type === "withdraw" ? "withdraw" : t.type === "send" ? "send" : null,
        fe = fk ? fee(fk, t.amount) : 0;
      if (fe === null) {
        rej("amount above top tariff band");
        continue;
      }
      if (t.type !== "deposit") {
        if (W[src] < t.amount + fe) {
          rej(`insufficient funds (needs ${t.amount + fe} incl. fee ${fe})`);
          continue;
        }
        dailyOut[src] = (dailyOut[src] || 0) + t.amount;
        if (dailyOut[src] > i.limits.dailyOut && !src.startsWith("AGENT")) {
          dailyOut[src] -= t.amount;
          rej("daily outflow limit");
          continue;
        }
      } else if (W[src] < t.amount) {
        rej("agent float too low");
        continue;
      }
      if (t.type === "withdraw") {
        W[src] -= t.amount + fe;
        W[dst] += t.amount;
      } else {
        W[src] -= t.amount + (t.type === "deposit" ? 0 : fe);
        W[dst] += t.amount;
      }
      if (W[dst] > i.limits.walletMax) {
        W[src] += t.amount + fe;
        W[dst] -= t.amount;
        rej("would exceed wallet maximum");
        continue;
      }
      rev.fees += fe;
      log.push({ id: t.id, type: t.type, amount: t.amount, fee: fe, status: "POSTED" });
    }
    const eMoney = sum(Object.values(W)),
      expectedTrust = eMoney + 0;
    return {
      results: log,
      closingWallets: W,
      feeRevenue: rev.fees,
      totalEMoneyInWallets: eMoney,
      trustAccountBalance: i.trustAccountBalance,
      reconciliationDifference: round(i.trustAccountBalance - eMoney, 2),
      reconciled: Math.abs(i.trustAccountBalance - eMoney) < 0.005,
      diagnosis:
        Math.abs(i.trustAccountBalance - eMoney) < 0.005
          ? "Trust account fully backs customer e-money."
          : `BREAK of ${round(i.trustAccountBalance - eMoney, 2)}: ${i.trustAccountBalance < eMoney ? "e-money is under-collateralised: regulatory breach, escalate" : "unexplained surplus: check fee income not yet transferred out of trust"}`,
      note: "Fees are shown as revenue and deducted from customer wallets: transfer them out of the trust account per the operator's policy, then reconcile again. All tariffs here are synthetic.",
    };
  },
});
