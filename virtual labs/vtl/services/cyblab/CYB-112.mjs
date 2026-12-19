import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Personal-data-breach clock and risk triage. The regulator window is a PARAMETER (default 72h): verify against current law/guidance.
const W = {
  volume: [
    [1, 1],
    [100, 2],
    [1000, 3],
    [10000, 4],
  ],
  sensitivity: { low: 1, personal: 2, financial: 3, health_or_children: 4 },
};
export default svc({
  id: "CYB-112",
  lab: "CYBLAB",
  title: "Personal-data breach triage & notification deadline clock",
  summary:
    "Scores a breach by volume, sensitivity, identifiability and ease of misuse to judge whether notification is likely required, and computes the regulator and data-subject deadlines from the time the organisation became aware, with time remaining and a task checklist.",
  fields: [
    f("awareAt", "text", "2026-10-24T08:30:00+03:00"),
    f("now", "text", "2026-10-25T15:00:00+03:00"),
    f(
      "regulatorWindowHours",
      "number",
      72,
      "check the applicable statute (e.g. Kenya DPA 2019 s.43 requires 72h)",
    ),
    f("records", "number", 3200),
    f("sensitivity", "text", "financial", "", Object.keys(W.sensitivity)),
    f("identifiable", "text", "direct", "", [
      "direct",
      "indirect",
      "pseudonymised",
      "encrypted_key_safe",
    ]),
    f("misuseEase", "number", 4, "1 hard - 5 trivial"),
    f("tasksDone", "json", ["contain", "preserve evidence"]),
  ],
  run(i) {
    const a = Date.parse(i.awareAt),
      n = Date.parse(i.now);
    need(
      !Number.isNaN(a) && !Number.isNaN(n) && n >= a,
      "awareAt/now must be ISO times with now >= awareAt",
    );
    need(W.sensitivity[i.sensitivity], "unknown sensitivity");
    const vol = [...W.volume].reverse().find(([t]) => i.records >= t)?.[1] ?? 1,
      id = { direct: 3, indirect: 2, pseudonymised: 1, encrypted_key_safe: 0 }[i.identifiable] ?? 2,
      score = vol + W.sensitivity[i.sensitivity] + id + i.misuseEase,
      level =
        i.identifiable === "encrypted_key_safe"
          ? "LOW"
          : score >= 12
            ? "HIGH"
            : score >= 8
              ? "MEDIUM"
              : "LOW",
      deadline = a + i.regulatorWindowHours * 3600e3,
      left = (deadline - n) / 3600e3,
      TASKS = [
        "contain",
        "preserve evidence",
        "assess risk",
        "notify regulator",
        "notify data subjects",
        "record in breach register",
        "root cause & remediation",
      ];
    return {
      riskScore: score,
      riskLevel: level,
      notifyRegulator:
        level !== "LOW"
          ? "LIKELY REQUIRED (risk to individuals)"
          : "document the decision; may not be required if risk is unlikely",
      notifyDataSubjects:
        level === "HIGH"
          ? "REQUIRED without undue delay (high risk to rights and freedoms)"
          : "assess: required if high risk",
      regulatorDeadline: new Date(deadline).toISOString(),
      hoursElapsed: round((n - a) / 3600e3, 1),
      hoursRemaining: round(left, 1),
      status:
        left < 0
          ? `OVERDUE by ${round(-left, 1)}h: notify now with reasons for delay`
          : left < 12
            ? "URGENT: under 12 hours left"
            : "ON TRACK",
      checklist: TASKS.map((t) => ({ task: t, done: i.tasksDone.includes(t) })),
      note: "The clock normally starts when the organisation becomes aware, not when the breach began. Window length is a parameter; legal advice governs. Keep a breach register even for breaches you do not notify.",
    };
  },
});
