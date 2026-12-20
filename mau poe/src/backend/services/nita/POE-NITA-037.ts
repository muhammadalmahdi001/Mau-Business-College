import { defineService } from "../../core/service";
export interface Report {
  by: "examiner" | "supervisor";
  authorId: string;
  submittedAt: string;
  ratings: Record<string, "competent" | "not_yet">;
  incidents?: string[];
}
/** Reconciles an examiner's report with the workplace supervisor's report for the same session: both exist and come from different people, they cover the same criteria, and disagreements and unreported incidents are surfaced for a human to resolve. */
export default defineService<
  { sessionId: string; reports: Report[]; sessionDate: string; maxDaysLate?: number },
  {
    complete: boolean;
    problems: string[];
    disagreements: Array<{ criterionId: string; examiner: string; supervisor: string }>;
    onlyOneSide: string[];
    incidentsMissingFromExaminer: string[];
    late: string[];
  }
>(
  {
    code: "POE-NITA-037",
    name: "Support applicable examiner and supervisor reports",
    roles: ["centre_manager", "qa_officer", "programme_coordinator", "internal_assessor"],
  },
  ({ reports, sessionDate, maxDaysLate = 7 }) => {
    const ex = reports.find((r) => r.by === "examiner");
    const su = reports.find((r) => r.by === "supervisor");
    const problems: string[] = [];
    if (!ex) problems.push("examiner report missing");
    if (!su) problems.push("supervisor report missing");
    if (ex && su && ex.authorId === su.authorId)
      problems.push("both reports come from the same person");
    const dis: Array<{ criterionId: string; examiner: string; supervisor: string }> = [];
    const only: string[] = [];
    const late: string[] = [];
    if (ex && su) {
      const keys = new Set([...Object.keys(ex.ratings), ...Object.keys(su.ratings)]);
      for (const k of keys) {
        if (!(k in ex.ratings) || !(k in su.ratings)) only.push(k);
        else if (ex.ratings[k] !== su.ratings[k])
          dis.push({ criterionId: k, examiner: ex.ratings[k], supervisor: su.ratings[k] });
      }
    }
    for (const r of reports)
      if ((Date.parse(r.submittedAt) - Date.parse(sessionDate)) / 86400000 > maxDaysLate)
        late.push(r.by);
    const missingInc =
      ex && su
        ? (su.incidents ?? []).filter(
            (i) =>
              !(ex.incidents ?? []).some((e) =>
                e.toLowerCase().includes(i.toLowerCase().slice(0, 20)),
              ),
          )
        : [];
    return {
      complete: !problems.length && !dis.length && !only.length && !missingInc.length,
      problems,
      disagreements: dis,
      onlyOneSide: only,
      incidentsMissingFromExaminer: missingInc,
      late,
    };
  },
);
