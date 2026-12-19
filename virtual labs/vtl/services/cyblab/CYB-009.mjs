import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "CYB-009",
  lab: "CYBLAB",
  title: "Incident triage & severity classification",
  summary:
    "Scores an incident from asset criticality, data sensitivity, spread, attacker activity and impact; assigns P1-P4, response clocks, escalation and data-breach notification duties.",
  fields: [
    f("assetCriticality", "number", 4, "1-5"),
    f("dataSensitivity", "number", 3, "1 public … 4 personal/financial"),
    f("spread", "text", "multiple", "single | multiple | network"),
    f("activeAttack", "number", 1),
    f("personalDataExposed", "number", 1),
    f("serviceDown", "number", 0),
    f("description", "text", "Ransomware note on 3 lab PCs; file server shares show renamed files"),
  ],
  run(i) {
    need(
      i.assetCriticality >= 1 &&
        i.assetCriticality <= 5 &&
        i.dataSensitivity >= 1 &&
        i.dataSensitivity <= 4,
      "criticality 1-5, sensitivity 1-4",
    );
    const sp = { single: 1, multiple: 3, network: 5 }[i.spread];
    need(sp, "spread must be single|multiple|network");
    const pts =
        i.assetCriticality * 2 +
        i.dataSensitivity * 2 +
        sp +
        (i.activeAttack ? 4 : 0) +
        (i.serviceDown ? 3 : 0) +
        (i.personalDataExposed ? 3 : 0),
      sev = pts >= 24 ? "P1" : pts >= 17 ? "P2" : pts >= 10 ? "P3" : "P4",
      clock = {
        P1: { ack: "15 min", contain: "1 h", update: "every 30 min" },
        P2: { ack: "1 h", contain: "4 h", update: "every 2 h" },
        P3: { ack: "4 h", contain: "1 business day", update: "daily" },
        P4: { ack: "1 business day", contain: "5 business days", update: "on closure" },
      }[sev];
    return {
      points: pts,
      severity: sev,
      responseTargets: clock,
      immediateActions: [
        i.activeAttack &&
          "Isolate affected hosts from the network (do not power off: preserve memory evidence)",
        "Preserve logs and start chain-of-custody (CYB-024)",
        i.spread !== "single" && "Assemble incident response team and notify management",
        i.serviceDown && "Activate business continuity plan",
        "Open incident record with timeline",
      ].filter(Boolean),
      notifications: i.personalDataExposed
        ? [
            "Personal data may be involved: notify the Data Protection Officer immediately; many regimes (e.g. Kenya Data Protection Act) require notifying the regulator within 72 hours of becoming aware - confirm with your legal advisor",
          ]
        : [],
      escalate: sev === "P1" || sev === "P2",
    };
  },
});
