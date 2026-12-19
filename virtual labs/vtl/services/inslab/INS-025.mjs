import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
const FLAGS = [
  [
    "claimSoonAfterInception",
    (c) => c.daysSinceInception <= 30,
    3,
    "Loss within 30 days of inception",
  ],
  ["recentIncrease", (c) => c.coverIncreasedRecently, 3, "Cover increased shortly before loss"],
  ["noPoliceReport", (c) => c.theft && !c.policeReport, 3, "Theft without a police report"],
  [
    "inconsistentStatements",
    (c) => c.inconsistentStatements,
    4,
    "Statements inconsistent between interviews",
  ],
  ["frequentClaimant", (c) => c.claimsLast2y >= 3, 2, "3+ claims in two years"],
  [
    "roundSumNoReceipts",
    (c) => c.amount % 10000 === 0 && !c.receipts,
    2,
    "Round-sum claim with no receipts",
  ],
  [
    "financialPressure",
    (c) => c.financialPressureNoted,
    1,
    "Documented financial pressure (context only)",
  ],
  ["reluctantDocs", (c) => c.refusesDocuments, 3, "Reluctance to provide supporting documents"],
];
export default svc({
  id: "INS-025",
  lab: "INSLAB",
  title: "Fraud red-flag screening (referral, not accusation)",
  summary:
    "Scores synthetic claim attributes against weighted red-flag indicators and recommends fast-track, enhanced review or SIU referral - always with neutral wording and next investigative steps.",
  fields: [
    f("claim", "json", {
      amount: 250000,
      daysSinceInception: 12,
      coverIncreasedRecently: true,
      theft: true,
      policeReport: false,
      inconsistentStatements: false,
      claimsLast2y: 1,
      receipts: false,
      financialPressureNoted: false,
      refusesDocuments: false,
    }),
  ],
  run(i) {
    const hit = FLAGS.filter(([, t]) => t(i.claim)),
      score = sum(hit.map((h) => h[2])),
      band =
        score >= 8
          ? "Refer to Special Investigations Unit"
          : score >= 4
            ? "Enhanced review before settlement"
            : "Standard processing";
    return {
      score,
      recommendation: band,
      indicators: hit.map((h) => ({ indicator: h[0], weight: h[2], observation: h[3] })),
      nextSteps:
        score >= 4
          ? [
              "Verify policy history and recent changes",
              "Obtain missing documents in writing",
              "Interview insured using a standard questionnaire",
              "Record every step and reason on file",
            ]
          : ["Process within service standards"],
      conduct: [
        "Red flags indicate a need to look closer, NOT that fraud occurred",
        "Never accuse the customer; keep communication neutral and factual",
        "Decisions must rest on evidence, documented and reviewable",
      ],
      disclaimer: "TRAINING SIMULATION on synthetic claims.",
    };
  },
});
