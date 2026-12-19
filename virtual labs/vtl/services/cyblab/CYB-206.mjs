import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "CYB-206",
  lab: "CYBLAB",
  title: "Quantitative risk: SLE / ARO / ALE and return on security investment per control",
  summary:
    "Computes single-loss expectancy (asset value x exposure factor), annualised loss expectancy for each threat, then for each proposed control the ALE reduction, the annual control cost, the net benefit and ROSI, ranks the controls and flags those that cost more than the risk they remove.",
  fields: [
    f("assets", "json", [
      {
        name: "Student records DB",
        value: 12000000,
        threats: [
          { name: "Ransomware", exposureFactor: 0.6, aro: 0.15 },
          { name: "Insider leak", exposureFactor: 0.3, aro: 0.2 },
        ],
      },
      {
        name: "Exam server",
        value: 3000000,
        threats: [
          { name: "DDoS", exposureFactor: 0.4, aro: 0.5 },
          { name: "Power failure", exposureFactor: 0.25, aro: 1 },
        ],
      },
    ]),
    f("controls", "json", [
      {
        name: "Offline backups + restore drills",
        annualCost: 400000,
        reduces: { Ransomware: 0.7 },
      },
      { name: "DLP + access logging", annualCost: 600000, reduces: { "Insider leak": 0.5 } },
      { name: "DDoS scrubbing", annualCost: 900000, reduces: { DDoS: 0.8 } },
      { name: "UPS + generator", annualCost: 250000, reduces: { "Power failure": 0.9 } },
    ]),
  ],
  run(i) {
    need(
      Array.isArray(i.assets) && i.assets.length && Array.isArray(i.controls),
      "assets[] and controls[]",
    );
    const T = [];
    for (const a of i.assets) {
      need(a.value > 0 && Array.isArray(a.threats), `${a.name}: value and threats[] required`);
      for (const t of a.threats) {
        need(
          t.exposureFactor > 0 && t.exposureFactor <= 1 && t.aro >= 0,
          `${a.name}/${t.name}: exposureFactor 0-1, aro >= 0`,
        );
        const sle = a.value * t.exposureFactor;
        T.push({
          asset: a.name,
          threat: t.name,
          sle: round(sle, 0),
          aro: t.aro,
          ale: round(sle * t.aro, 0),
        });
      }
    }
    const total = T.reduce((s, t) => s + t.ale, 0),
      ctl = i.controls
        .map((c) => {
          let cut = 0;
          for (const [th, p] of Object.entries(c.reduces)) {
            need(p >= 0 && p <= 1, `${c.name}: reduction 0-1`);
            cut += T.filter((t) => t.threat === th).reduce((s, t) => s + t.ale * p, 0);
          }
          const net = cut - c.annualCost;
          return {
            control: c.name,
            annualCost: c.annualCost,
            aleReduction: round(cut, 0),
            netAnnualBenefit: round(net, 0),
            rosiPct: round((net / c.annualCost) * 100, 1),
            verdict: net > 0 ? "JUSTIFIED" : "COSTS MORE THAN THE RISK IT REMOVES",
          };
        })
        .sort((a, b) => b.netAnnualBenefit - a.netAnnualBenefit),
      adopted = ctl.filter((c) => c.netAnnualBenefit > 0);
    return {
      threatAnalysis: T.sort((a, b) => b.ale - a.ale),
      totalAle: total,
      controls: ctl,
      residualAleIfAllJustifiedAdopted: round(
        total - adopted.reduce((s, c) => s + c.aleReduction, 0),
        0,
      ),
      caveat:
        "Reductions of the same threat by several controls are not additive in reality; ALE inputs are estimates, so run with low/high values (sensitivity) before deciding. Non-financial impact (reputation, legal duty) is outside this model.",
    };
  },
});
