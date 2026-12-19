import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "PAD-102",
  lab: "PADLAB",
  title: "Procurement method selector with threshold table & tender-evaluation scoring",
  summary:
    "Selects the procurement method from value, category and urgency using a configurable threshold table, lists the mandatory steps and minimum timelines, and scores bidders on a weighted technical/financial matrix with a technical pass mark.",
  fields: [
    f("category", "text", "goods", "goods | works | services"),
    f("value", "number", 4500000),
    f("urgent", "text", "no", "yes | no"),
    f("singleSource", "text", "no", "yes | no"),
    f(
      "thresholds",
      "json",
      [
        { upTo: 500000, method: "Request for quotations (3 quotes)", minDays: 5 },
        { upTo: 5000000, method: "Request for proposals / restricted tender", minDays: 14 },
        { upTo: 1e15, method: "Open competitive tender", minDays: 21 },
      ],
      "ILLUSTRATIVE values: use the current schedule in the procurement regulations",
    ),
    f("technicalWeightPct", "number", 70),
    f("technicalPassMark", "number", 70),
    f("bids", "json", [
      { bidder: "AlphaTech", technical: 82, price: 4200000 },
      { bidder: "BetaSupplies", technical: 74, price: 3800000 },
      { bidder: "Gamma Ltd", technical: 65, price: 3200000 },
    ]),
  ],
  run(i) {
    need(
      ["goods", "works", "services"].includes(i.category) && i.value > 0,
      "category goods|works|services, value>0",
    );
    const band = i.thresholds.find((t) => i.value <= t.upTo);
    let method = band.method,
      minDays = band.minDays;
    const notes = [];
    if (i.urgent === "yes") {
      notes.push(
        "Urgency does not waive competition: use restricted or accelerated tendering only with written justification and approval.",
      );
      minDays = Math.ceil(minDays / 2);
    }
    if (i.singleSource === "yes") {
      method = "Direct / single-source procurement";
      notes.push(
        "Allowed only on documented grounds (sole supplier, proprietary item, emergency): needs high-level approval and audit trail.",
      );
    }
    const steps = [
        "Approved annual procurement plan & budget confirmation",
        "Specification / terms of reference",
        `Advertise or invite for at least ${minDays} days`,
        "Receive bids to a firm closing time; record opening",
        "Evaluate against the published criteria only",
        "Award recommendation & committee approval",
        "Notify bidders and observe standstill period",
        "Contract signing, delivery and payment against inspection",
      ],
      w = i.technicalWeightPct / 100,
      passed = i.bids.filter((b) => b.technical >= i.technicalPassMark),
      minP = Math.min(...passed.map((b) => b.price)),
      ev = i.bids
        .map((b) => {
          const pass = b.technical >= i.technicalPassMark,
            fin = pass ? (minP / b.price) * 100 : 0;
          return {
            bidder: b.bidder,
            technical: b.technical,
            technicallyResponsive: pass,
            financialScore: Math.round(fin * 100) / 100,
            combined: pass ? Math.round((w * b.technical + (1 - w) * fin) * 100) / 100 : null,
          };
        })
        .sort((a, b) => (b.combined ?? -1) - (a.combined ?? -1));
    return {
      method,
      minimumAdvertisingDays: minDays,
      mandatorySteps: steps,
      notes,
      evaluation: ev,
      recommendedAward: ev[0].combined !== null ? ev[0].bidder : "No responsive bid: re-tender",
      financialScoreRule: "Lowest responsive price = 100; others = lowest/price x 100",
      warning:
        "Splitting a requirement to stay under a threshold is prohibited: aggregate related purchases.",
    };
  },
});
