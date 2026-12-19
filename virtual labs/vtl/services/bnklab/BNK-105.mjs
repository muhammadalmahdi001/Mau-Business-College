import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "BNK-105",
  lab: "BNKLAB",
  title: "SACCO operations: loan entitlement, guarantors and dividend/rebate distribution",
  summary:
    "Applies a SACCO rulebook: loan entitlement as a multiple of deposits, shortfall to be covered by guarantors' free deposits, then distributes the year's surplus to statutory reserve, dividends on share capital and interest rebate on loans, checking the dividend cap.",
  fields: [
    f("multiplier", "number", 3),
    f("members", "json", [
      { id: "M1", deposits: 120000, shares: 30000, loanBalance: 0 },
      { id: "M2", deposits: 60000, shares: 20000, loanBalance: 100000 },
      { id: "M3", deposits: 300000, shares: 50000, loanBalance: 0 },
      { id: "M4", deposits: 40000, shares: 10000, loanBalance: 0 },
    ]),
    f("application", "json", {
      member: "M1",
      amount: 500000,
      guarantors: [
        { id: "M3", pledge: 150000 },
        { id: "M2", pledge: 80000 },
      ],
    }),
    f("surplus", "number", 1200000),
    f("statutoryReservePct", "number", 20),
    f("dividendOnSharesPct", "number", 12),
    f("rebateOnInterestPct", "number", 15),
    f("interestPaidByMembers", "json", { M1: 18000, M2: 25000, M3: 0, M4: 0 }),
  ],
  run(i) {
    const M = Object.fromEntries(i.members.map((m) => [m.id, m])),
      a = i.application,
      ap = M[a.member];
    need(ap && a.amount > 0, "application member unknown or amount invalid");
    const entitled = ap.deposits * i.multiplier,
      outstanding = ap.loanBalance,
      headroom = Math.max(0, entitled - outstanding),
      shortfall = Math.max(0, a.amount - headroom),
      gl = a.guarantors.map((g) => {
        const gm = M[g.id];
        need(gm, `unknown guarantor ${g.id}`);
        need(g.id !== a.member, "a member cannot guarantee their own loan");
        const committed = i.members.length ? 0 : 0,
          free = Math.max(
            0,
            gm.deposits - (gm.loanBalance > 0 ? gm.loanBalance / i.multiplier : 0),
          ),
          eff = Math.min(g.pledge, free);
        return {
          guarantor: g.id,
          pledged: g.pledge,
          freeDeposits: round(free, 0),
          effectiveCover: round(eff, 0),
          note:
            eff < g.pledge
              ? "pledge exceeds free deposits (their own loan ties up deposits)"
              : "ok",
        };
      }),
      cover = sum(gl.map((g) => g.effectiveCover)),
      approved = Math.min(a.amount, headroom + cover),
      res = round((i.surplus * i.statutoryReservePct) / 100, 0),
      dist = i.surplus - res,
      shares = sum(i.members.map((m) => m.shares)),
      divWanted = (shares * i.dividendOnSharesPct) / 100,
      rebWanted = (sum(Object.values(i.interestPaidByMembers)) * i.rebateOnInterestPct) / 100,
      scale = Math.min(1, dist / (divWanted + rebWanted));
    return {
      loanDecision: {
        entitlement: entitled,
        existingLoan: outstanding,
        headroomWithoutGuarantors: headroom,
        requested: a.amount,
        shortfallNeedingGuarantors: shortfall,
        guarantors: gl,
        guarantorCover: round(cover, 0),
        maxApprovable: round(approved, 0),
        outcome:
          approved >= a.amount
            ? "APPROVE in full"
            : approved > 0
              ? `APPROVE PART: ${round(approved, 0)} (additional cover of ${round(a.amount - approved, 0)} needed)`
              : "DECLINE",
      },
      surplusDistribution: {
        surplus: i.surplus,
        statutoryReserve: res,
        distributable: dist,
        dividendsAtRate: round(divWanted, 0),
        rebateAtRate: round(rebWanted, 0),
        fundedFully: scale >= 1,
        scaleFactorApplied: round(scale, 4),
        effectiveDividendPct: round(i.dividendOnSharesPct * scale, 2),
        memberPayouts: i.members.map((m) => ({
          member: m.id,
          dividend: round((m.shares * i.dividendOnSharesPct * scale) / 100, 0),
          rebate: round(
            ((i.interestPaidByMembers[m.id] || 0) * i.rebateOnInterestPct * scale) / 100,
            0,
          ),
        })),
      },
      note: "Rule multipliers, reserve percentages and dividend caps come from the SACCO's by-laws and the regulator: these are parameters, not statutory constants.",
    };
  },
});
