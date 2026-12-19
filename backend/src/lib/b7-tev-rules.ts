// B7 TVC-030 TVETS 05:2023 clause mapping: the standard's own clause headings and rules for claiming a clause is met. Pure.
import { DAY } from "./b6-util.js";

export const STANDARD = "TVETS 05:2023";
// Headings copied from the published standard (ODeL requirements and guidelines). Requirement text is deliberately not reproduced.
export const CLAUSES: { clause: string; title: string; parent: string | null }[] = [
  { clause: "4.1", title: "Needs assessment", parent: null },
  { clause: "4.2", title: "Governance and administration", parent: null },
  { clause: "4.2.1", title: "Establishment of the ODeL centre", parent: "4.2" },
  { clause: "4.2.2", title: "Vision and mission statements", parent: "4.2" },
  { clause: "4.2.3", title: "Objectives and strategies of the ODeL centre", parent: "4.2" },
  { clause: "4.2.4", title: "Institutional ODeL policy and action plan", parent: "4.2" },
  { clause: "4.2.5", title: "Responsibility of organs of governance", parent: "4.2" },
  { clause: "4.2.6", title: "Administrative structures", parent: "4.2" },
  { clause: "4.2.7", title: "Institutional budget and policy", parent: "4.2" },
  { clause: "4.2.8", title: "Marketing", parent: "4.2" },
  { clause: "4.2.9", title: "Collaborative arrangements", parent: "4.2" },
  { clause: "4.2.10", title: "Internal Quality Assurance (IQA)", parent: "4.2" },
  { clause: "4.2.11", title: "Gender and diversity inclusion", parent: "4.2" },
  { clause: "4.2.12", title: "ODeL centre leadership", parent: "4.2" },
  { clause: "4.3", title: "Accreditation of the ODeL centre and programmes", parent: null },
  { clause: "4.4", title: "Human resource", parent: null },
  { clause: "4.4.1", title: "Human resource policy", parent: "4.4" },
  { clause: "4.4.2", title: "Staff support", parent: "4.4" },
  { clause: "4.4.3", title: "Orientation of trainers", parent: "4.4" },
  { clause: "4.4.4", title: "Orientation of non-training staff", parent: "4.4" },
  { clause: "4.5", title: "Infrastructure", parent: null },
  {
    clause: "4.5.1",
    title: "Institutional, technical and ICT support infrastructure",
    parent: "4.5",
  },
  { clause: "4.5.2", title: "Institutional infrastructure", parent: "4.5" },
  { clause: "4.5.3", title: "Technical services", parent: "4.5" },
  { clause: "4.5.4", title: "ICT support", parent: "4.5" },
  { clause: "4.6", title: "Programme and course materials development", parent: null },
  { clause: "4.6.1", title: "Curriculum development and implementation", parent: "4.6" },
  { clause: "4.6.2", title: "Duration and structures of CBET programmes", parent: "4.6" },
  { clause: "4.6.3", title: "Preparation of course materials for ODeL", parent: "4.6" },
  { clause: "4.6.4", title: "Self-Learning Materials (SLMs)", parent: "4.6" },
  { clause: "4.6.5", title: "Pre-testing or piloting learning materials", parent: "4.6" },
  { clause: "4.6.6", title: "Review of curriculum and learning materials", parent: "4.6" },
  { clause: "4.6.7", title: "Intellectual property and copyrights", parent: "4.6" },
  {
    clause: "4.7",
    title: "Course delivery, conduct of assessments and certification",
    parent: null,
  },
  { clause: "4.7.1", title: "Mode of delivery", parent: "4.7" },
  { clause: "4.7.2", title: "Learning management system", parent: "4.7" },
  { clause: "4.7.3", title: "Assessment requirements", parent: "4.7" },
  { clause: "4.7.4", title: "Assessments regulations", parent: "4.7" },
  { clause: "4.7.5", title: "Assessment procedure", parent: "4.7" },
  { clause: "4.8", title: "Trainee support services", parent: null },
  { clause: "4.8.1", title: "Communication to trainees before admission", parent: "4.8" },
  { clause: "4.8.2", title: "Orientation of trainees", parent: "4.8" },
  { clause: "4.8.3", title: "Technical support", parent: "4.8" },
  { clause: "4.8.4", title: "Residential sessions", parent: "4.8" },
  { clause: "4.9", title: "Monitoring and evaluation of ODeL", parent: null },
  { clause: "4.9.1", title: "M & E mechanisms", parent: "4.9" },
  { clause: "4.9.2", title: "Trainee evaluation", parent: "4.9" },
  { clause: "4.9.3", title: "Course evaluation", parent: "4.9" },
  { clause: "4.9.4", title: "Evaluation of trainees support services", parent: "4.9" },
  { clause: "4.9.5", title: "Appraisal of staff", parent: "4.9" },
];
export const STATUSES = [
  { id: "met", label: "Met" },
  { id: "partial", label: "Partly met" },
  { id: "gap", label: "Not met" },
  { id: "not_applicable", label: "Does not apply" },
] as const;
export const BASIS = [
  { id: "system_report", label: "A report from this system" },
  { id: "evidence", label: "Approved item in the evidence register" },
  { id: "record", label: "A record held elsewhere" },
  { id: "process", label: "A documented process" },
] as const;
export const sortKey = (clause: string) => {
  const p = clause.split(".").map(Number);
  return p[0] * 1_000_000 + (p[1] ?? 0) * 1_000 + (p[2] ?? 0);
};

export function assessProblem(i: {
  status: string;
  basisType: string;
  basisRef: string;
  note: string;
  nextReviewAt: Date;
  evidenceApproved: boolean | null;
  now: Date;
}): string | null {
  if (!STATUSES.some((s) => s.id === i.status)) return "Choose how far the clause is met.";
  if (!BASIS.some((b) => b.id === i.basisType)) return "Choose what the claim rests on.";
  if (i.nextReviewAt.getTime() <= i.now.getTime()) return "Set a review date in the future.";
  if (i.nextReviewAt.getTime() > i.now.getTime() + 400 * DAY) return "Review at least once a year.";
  if (i.status === "not_applicable")
    return i.note.trim().length < 30
      ? "Explain why the clause does not apply in at least 30 characters."
      : null;
  if (i.status === "gap")
    return i.note.trim().length < 20 ? "Say what is missing in at least 20 characters." : null;
  if (i.basisRef.trim().length < 5) return "Say where the proof can be found.";
  if (i.status === "partial" && i.note.trim().length < 20)
    return "Say what is still missing in at least 20 characters.";
  if (i.status === "met" && i.basisType === "evidence" && i.evidenceApproved !== true)
    return "A clause can be marked met on evidence only when that evidence is approved in the register.";
  if (i.status === "met" && i.note.trim().length < 10)
    return "Add a short note on how the clause is met.";
  return null;
}
export type Health = "met" | "partial" | "gap" | "not_applicable" | "unassessed" | "stale";
export function health(m: { status: string; nextReviewAt: Date } | null, now: Date): Health {
  if (!m) return "unassessed";
  if (m.status !== "gap" && m.nextReviewAt.getTime() < now.getTime()) return "stale";
  return m.status as Health;
}
export function summarise(rows: Health[]) {
  const n = (h: Health) => rows.filter((r) => r === h).length;
  const applicable = rows.length - n("not_applicable");
  return {
    total: rows.length,
    met: n("met"),
    partial: n("partial"),
    gap: n("gap"),
    unassessed: n("unassessed"),
    stale: n("stale"),
    notApplicable: n("not_applicable"),
    readinessPercent: applicable ? Math.round((n("met") / applicable) * 100) : 0,
  };
}
export function parseClauseCsv(text: string): {
  rows: { clause: string; title: string }[];
  errors: string[];
} {
  const errors: string[] = [];
  const rows: { clause: string; title: string }[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  for (const [i, l] of lines.entries()) {
    if (i === 0 && /clause/i.test(l)) continue;
    const m = /^"?([0-9]+(?:\.[0-9]+)*)"?\s*,\s*"?(.+?)"?\s*$/.exec(l);
    if (!m) errors.push(`Line ${i + 1}: expected clause number, title`);
    else rows.push({ clause: m[1], title: m[2] });
  }
  return { rows, errors };
}
