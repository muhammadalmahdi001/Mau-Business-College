import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "BNK-110",
  lab: "BNKLAB",
  title: "Expected credit loss (IFRS 9 style): staging, PD x LGD x EAD and provision coverage",
  summary:
    "Assigns each loan to Stage 1, 2 or 3 using days-past-due and significant-increase-in-risk triggers, computes 12-month or lifetime ECL from PD, LGD and EAD with discounting, and reports provisions, coverage ratios and the movement caused by a stress to PD/LGD.",
  fields: [
    f("loans", "json", [
      {
        id: "L1",
        ead: 1000000,
        pd12mPct: 1.5,
        lgdPct: 40,
        dpd: 0,
        remainingYears: 3,
        ratingDowngrades: 0,
        eirPct: 14,
      },
      {
        id: "L2",
        ead: 800000,
        pd12mPct: 6,
        lgdPct: 45,
        dpd: 35,
        remainingYears: 4,
        ratingDowngrades: 2,
        eirPct: 15,
      },
      {
        id: "L3",
        ead: 500000,
        pd12mPct: 100,
        lgdPct: 60,
        dpd: 120,
        remainingYears: 2,
        ratingDowngrades: 3,
        eirPct: 16,
      },
      {
        id: "L4",
        ead: 2000000,
        pd12mPct: 0.8,
        lgdPct: 35,
        dpd: 5,
        remainingYears: 5,
        ratingDowngrades: 0,
        eirPct: 13,
      },
    ]),
    f("stressPdMultiplier", "number", 1.5),
    f("stressLgdAddPct", "number", 10),
    f("sicrPdMultiple", "number", 2.5, "stage 2 if PD >= origination PD x this"),
    f("originationPd", "json", { L1: 1.4, L2: 1.5, L3: 1.0, L4: 0.8 }),
  ],
  run(i) {
    const calc = (l, pdm, lgdAdd) => {
        need(
          l.ead > 0 && l.pd12mPct >= 0 && l.pd12mPct <= 100 && l.lgdPct >= 0 && l.lgdPct <= 100,
          `${l.id}: ead>0, PD/LGD 0-100`,
        );
        const pd = Math.min(1, (l.pd12mPct / 100) * pdm),
          lgd = Math.min(1, (l.lgdPct + lgdAdd) / 100),
          orig = i.originationPd[l.id] ?? l.pd12mPct,
          stage =
            l.dpd > 90 || l.pd12mPct >= 100
              ? 3
              : l.dpd > 30 || l.pd12mPct / orig >= i.sicrPdMultiple || l.ratingDowngrades >= 2
                ? 2
                : 1,
          r = l.eirPct / 100;
        let ecl;
        if (stage === 3) ecl = l.ead * lgd;
        else {
          const yrs = stage === 1 ? 1 : Math.max(1, Math.ceil(l.remainingYears));
          let surv = 1;
          ecl = 0;
          for (let t = 1; t <= yrs; t++) {
            const marg = surv * pd;
            surv -= marg;
            ecl += (marg * lgd * l.ead) / (1 + r) ** t;
          }
        }
        return {
          id: l.id,
          stage,
          horizon: stage === 1 ? "12-month" : stage === 2 ? "lifetime" : "credit-impaired",
          ead: l.ead,
          ecl: round(ecl, 0),
          coveragePct: round((ecl / l.ead) * 100, 2),
          triggers: [
            l.dpd > 90 ? ">90 dpd (default)" : null,
            l.dpd > 30 && l.dpd <= 90 ? ">30 dpd (backstop SICR)" : null,
            l.pd12mPct / orig >= i.sicrPdMultiple
              ? `PD rose x${round(l.pd12mPct / orig, 1)} since origination`
              : null,
            l.ratingDowngrades >= 2 ? `${l.ratingDowngrades} rating notches down` : null,
          ].filter(Boolean),
        };
      },
      base = i.loans.map((l) => calc(l, 1, 0)),
      stress = i.loans.map((l) => calc(l, i.stressPdMultiplier, i.stressLgdAddPct)),
      tot = (a) => sum(a.map((x) => x.ecl)),
      ead = sum(i.loans.map((l) => l.ead));
    return {
      loans: base,
      byStage: [1, 2, 3].map((s) => ({
        stage: s,
        loans: base.filter((x) => x.stage === s).length,
        ead: sum(base.filter((x) => x.stage === s).map((x) => x.ead)),
        ecl: tot(base.filter((x) => x.stage === s)),
        coveragePct: sum(base.filter((x) => x.stage === s).map((x) => x.ead))
          ? round(
              (tot(base.filter((x) => x.stage === s)) /
                sum(base.filter((x) => x.stage === s).map((x) => x.ead))) *
                100,
              2,
            )
          : 0,
      })),
      totalEcl: tot(base),
      totalCoveragePct: round((tot(base) / ead) * 100, 2),
      stress: {
        pdMultiplier: i.stressPdMultiplier,
        lgdAddPct: i.stressLgdAddPct,
        totalEcl: tot(stress),
        increase: tot(stress) - tot(base),
        increasePct: round(((tot(stress) - tot(base)) / tot(base)) * 100, 1),
      },
      note: "Simplified: constant marginal PD per year, no forward-looking scenario weighting or prepayment, and EAD held flat. Real IFRS 9 models use scenario-weighted macro-economic overlays.",
    };
  },
});
