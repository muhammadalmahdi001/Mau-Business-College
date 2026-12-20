import { defineService } from "../../core/service";
export interface PracticalSession {
  id: string;
  candidateId: string;
  task: string;
  startedAt: string;
  endedAt: string;
  assessorId: string;
  location: string;
  evidenceIds: string[];
  ratings: Record<string, "competent" | "not_yet">;
  safetyBriefingGiven: boolean;
  reassessmentOf?: string;
}
/** Approved practical assessment record: approved task, within approved window, safety briefing, assessor independence, evidence captured, and every criterion of the task rated. Re-assessments must reference a prior failed session. */
export default defineService<
  {
    session: PracticalSession;
    approvedTasks: Array<{ task: string; criterionIds: string[]; maxMinutes: number }>;
    window: { from: string; to: string };
    priorSessions: Array<{ id: string; candidateId: string; outcome: "competent" | "not_yet" }>;
    trainerIds: string[];
  },
  { valid: boolean; outcome: "competent" | "not_yet" | "incomplete"; problems: string[] }
>(
  {
    code: "POE-CDACC-024",
    name: "Support approved practical assessment records",
    roles: ["internal_assessor", "external_assessor", "programme_coordinator"],
  },
  ({ session: s, approvedTasks, window, priorSessions, trainerIds }) => {
    const problems: string[] = [];
    const t = approvedTasks.find((x) => x.task === s.task);
    if (!t) problems.push(`'${s.task}' is not an approved practical task`);
    if (s.startedAt < window.from || s.endedAt > window.to)
      problems.push("session is outside the approved assessment window");
    const mins = (Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60000;
    if (!(mins > 0)) problems.push("end is not after start");
    else if (t && mins > t.maxMinutes)
      problems.push(`took ${Math.round(mins)} min; task allows ${t.maxMinutes}`);
    if (!s.safetyBriefingGiven) problems.push("safety briefing not recorded");
    if (trainerIds.includes(s.assessorId)) problems.push("assessor also trained the candidate");
    if (!s.evidenceIds.length) problems.push("no evidence captured");
    const unrated = t ? t.criterionIds.filter((c) => !(c in s.ratings)) : [];
    if (unrated.length) problems.push(`criteria not rated: ${unrated.join(", ")}`);
    if (t)
      for (const k of Object.keys(s.ratings))
        if (!t.criterionIds.includes(k))
          problems.push(`rating for ${k}, which is not a criterion of this task`);
    if (s.reassessmentOf) {
      const p = priorSessions.find((x) => x.id === s.reassessmentOf);
      if (!p) problems.push("re-assessment refers to an unknown session");
      else if (p.candidateId !== s.candidateId)
        problems.push("re-assessment refers to another candidate's session");
      else if (p.outcome === "competent")
        problems.push("the earlier session was already competent");
    }
    const vals = Object.values(s.ratings);
    return {
      valid: !problems.length,
      outcome:
        unrated.length || !vals.length
          ? "incomplete"
          : vals.every((v) => v === "competent")
            ? "competent"
            : "not_yet",
      problems,
    };
  },
);
