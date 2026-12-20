import { defineService, ensure } from "../../core/service";
import { daysBetween, isoOk } from "../../core/validate";

export interface ReportInput {
  report: {
    title: string;
    learnerId: string;
    kind: "project" | "assignment" | "report";
    wordCount: number;
    sections: string[];
    submittedAt: string;
    deadline?: string;
    declarationSigned: boolean;
    supervisorName?: string;
  };
  requirements: {
    minWords: number;
    maxWords?: number;
    requiredSections: string[];
    needsSupervisor?: boolean;
  };
}
export interface ReportOutput {
  accepted: boolean;
  problems: string[];
  missingSections: string[];
  lateByDays: number;
  draftEvidence: { title: string; kind: string; tags: string[] };
}

/** Checks a project report or assignment against its brief before it is captured as evidence; lateness is reported, not penalised. */
export default defineService<ReportInput, ReportOutput>(
  {
    code: "POE-EVID-014",
    name: "Capture project reports and completed assignments",
    roles: ["student", "trainer", "internal_assessor"],
  },
  ({ report, requirements }) => {
    ensure(report.title.trim().length >= 3, "report needs a title");
    ensure(isoOk(report.submittedAt), "submittedAt must be a valid date");
    const problems: string[] = [];
    const have = new Set(report.sections.map((s) => s.trim().toLowerCase()));
    const missingSections = requirements.requiredSections.filter(
      (s) => !have.has(s.trim().toLowerCase()),
    );
    if (missingSections.length) problems.push(`missing sections: ${missingSections.join(", ")}`);
    if (report.wordCount < requirements.minWords)
      problems.push(`${report.wordCount} words is below the minimum of ${requirements.minWords}`);
    if (requirements.maxWords !== undefined && report.wordCount > requirements.maxWords)
      problems.push(`${report.wordCount} words exceeds the maximum of ${requirements.maxWords}`);
    if (!report.declarationSigned) problems.push("authenticity declaration has not been signed");
    if (requirements.needsSupervisor && !(report.supervisorName ?? "").trim())
      problems.push("supervisor name is required for this kind of report");
    const lateByDays =
      report.deadline && isoOk(report.deadline)
        ? Math.max(0, daysBetween(report.deadline, report.submittedAt))
        : 0;
    return {
      accepted: problems.length === 0,
      problems,
      missingSections,
      lateByDays,
      draftEvidence: {
        title: report.title.trim(),
        kind: report.kind === "project" ? "project_report" : report.kind,
        tags: ["written", report.kind, ...(lateByDays > 0 ? ["late"] : [])],
      },
    };
  },
);
