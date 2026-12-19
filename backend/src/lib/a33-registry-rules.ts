// A33 cluster 1 — pure rules for attendance evidence/disputes/reconciliation, certificate approval/revocation/correction/sharing,
// temporary access, and examination paper/invigilation/identity/blind marking/reassessment/absence/storage/archival, plus gradebook snapshots. No prisma import.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
const DAY = 86_400_000;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const sha256 = sha;
export const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );

// ATT009 — evidence references (text note or URL; no file storage)
export const EVIDENCE_TYPES = ["text", "url"] as const;
export function evidenceProblem(
  i: { refType: string; ref: string },
  existing: number,
): string | null {
  if (!(EVIDENCE_TYPES as readonly string[]).includes(i.refType))
    return "Evidence is either a written note or a link.";
  const r = (i.ref ?? "").trim();
  if (i.refType === "text" && r.length < 10) return "Describe the evidence in at least a sentence.";
  if (i.refType === "url" && !/^https?:\/\/[^\s]{4,500}$/i.test(r))
    return "Give a full web link starting with http:// or https://.";
  if (r.length > 1000) return "Keep the evidence under 1000 characters.";
  if (existing >= 10) return "A request can carry at most 10 pieces of evidence.";
  return null;
}
// ATT019 — disputes
export const DISPUTE_WINDOW_DAYS = 30;
export function disputeProblem(
  i: { reason: string; sessionDate: Date; hasRecord: boolean; openForSession: boolean },
  now: Date,
): string | null {
  if ((i.reason ?? "").trim().length < 15)
    return "Explain why you dispute this record (at least a sentence).";
  if (!i.hasRecord) return "There is no attendance record for that session to dispute.";
  if (i.sessionDate.getTime() > now.getTime()) return "That session has not happened yet.";
  if (now.getTime() - i.sessionDate.getTime() > DISPUTE_WINDOW_DAYS * DAY)
    return `Disputes must be raised within ${DISPUTE_WINDOW_DAYS} days of the session.`;
  if (i.openForSession) return "A dispute for that session is already open.";
  return null;
}
export function disputeDecisionProblem(
  d: { status: string; raisedById: string },
  actorId: string,
  outcome: string,
  note: string | null,
): string | null {
  if (!["open", "under_review"].includes(d.status)) return "This dispute is already decided.";
  if (!["upheld", "dismissed"].includes(outcome)) return "Decide: upheld or dismissed.";
  if (d.raisedById === actorId) return "You cannot decide a dispute you raised.";
  if ((note ?? "").trim().length < 5) return "Record the reason for the decision.";
  return null;
}
// ATT018 — reconciliation of the register against enrolments
export type ReconRecord = { studentId: string; day: string; status: string; present: boolean };
export type ReconFinding = {
  kind: "not_enrolled" | "status_flag_mismatch" | "missing_record" | "duplicate_day";
  studentId: string;
  day: string;
  detail: string;
};
export function reconcileRegister(
  records: ReconRecord[],
  enrolled: string[],
  sessionDays: string[],
): ReconFinding[] {
  const out: ReconFinding[] = [];
  const enrolledSet = new Set(enrolled);
  const seen = new Map<string, number>();
  for (const r of records) {
    const k = `${r.studentId}|${r.day}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    if (!enrolledSet.has(r.studentId))
      out.push({
        kind: "not_enrolled",
        studentId: r.studentId,
        day: r.day,
        detail: "Attendance recorded for someone who is not enrolled.",
      });
    const shouldBePresent = r.status === "PRESENT" || r.status === "LATE";
    if (r.present !== shouldBePresent)
      out.push({
        kind: "status_flag_mismatch",
        studentId: r.studentId,
        day: r.day,
        detail: `Status ${r.status} but present flag is ${r.present}.`,
      });
  }
  for (const [k, n] of seen)
    if (n > 1) {
      const [studentId, day] = k.split("|");
      out.push({ kind: "duplicate_day", studentId, day, detail: `${n} records for the same day.` });
    }
  for (const day of sessionDays)
    for (const s of enrolled)
      if (!seen.has(`${s}|${day}`))
        out.push({
          kind: "missing_record",
          studentId: s,
          day,
          detail: "Session was held but this student has no record.",
        });
  return out;
}
// CER007 — approval chain
export const DEFAULT_CHAIN = ["REGISTRAR", "PRINCIPAL"] as const;
export function chainFrom(roles: unknown): string[] {
  const ok = ["REGISTRAR", "PRINCIPAL", "SUPER_ADMIN", "QA_OFFICER", "DEPARTMENT_HEAD"];
  const list = Array.isArray(roles)
    ? roles.filter((r): r is string => typeof r === "string" && ok.includes(r))
    : [];
  return [...new Set(list.length ? list : DEFAULT_CHAIN)].slice(0, 4);
}
export function stepDecisionProblem(
  step: { status: string; role: string; stepNo: number },
  earlier: { status: string }[],
  actor: { id: string; role: string },
  requesterId: string,
  approve: boolean,
  note: string | null,
): string | null {
  if (step.status !== "pending") return "This step is already decided.";
  if (earlier.some((e) => e.status !== "approved"))
    return "An earlier approval step is still open.";
  if (actor.role !== step.role && actor.role !== "SUPER_ADMIN")
    return `This step belongs to the ${step.role.toLowerCase().replace(/_/g, " ")}.`;
  if (actor.id === requesterId) return "You cannot approve a request you made.";
  if (!approve && (note ?? "").trim().length < 5) return "Say why it is refused.";
  return null;
}
// CER012 — revocation reasons
export const REVOCATION_CODES = [
  "issued_in_error",
  "fraud",
  "misconduct",
  "grade_changed",
  "duplicate",
  "court_order",
  "other",
] as const;
export function revocationProblem(i: { reasonCode: string; detail: string }): string | null {
  if (!(REVOCATION_CODES as readonly string[]).includes(i.reasonCode))
    return "Pick the reason for withdrawing the certificate.";
  if ((i.detail ?? "").trim().length < 10) return "Add a sentence of detail for the record.";
  return null;
}
export const reinstateProblem = (r: {
  reasonCode: string;
  reinstatedAt: Date | null;
}): string | null =>
  r.reinstatedAt
    ? "This withdrawal was already reversed."
    : ["fraud", "court_order"].includes(r.reasonCode)
      ? "Withdrawals for fraud or a court order cannot be reversed here."
      : null;
// CER013 — correction with a new code
export function correctedCode(oldCode: string | null, base: string): string {
  const m = /-R(\d+)$/.exec(oldCode ?? "");
  return `${(oldCode ?? base).replace(/-R\d+$/, "")}-R${m ? Number(m[1]) + 1 : 1}`;
}
export function certCorrectionProblem(i: {
  newGrade: string;
  oldGrade: string | null;
  reason: string;
  revoked: boolean;
}): string | null {
  if (i.revoked) return "A withdrawn certificate cannot be corrected; reinstate it first.";
  if (!(i.newGrade ?? "").trim() || i.newGrade.trim().length > 40)
    return "Give the corrected grade.";
  if (i.newGrade.trim() === (i.oldGrade ?? "")) return "The grade is already that.";
  if ((i.reason ?? "").trim().length < 10) return "Explain what is being corrected.";
  return null;
}
// CER015 — share links
export const hashToken = (t: string) => sha(`share:${t}`);
export const newShareToken = () => randomBytes(24).toString("base64url");
export function shareProblem(i: {
  ttlHours: number;
  maxViews: number;
  revoked: boolean;
}): string | null {
  if (i.revoked) return "A withdrawn certificate cannot be shared.";
  if (!Number.isInteger(i.ttlHours) || i.ttlHours < 1 || i.ttlHours > 24 * 90)
    return "A link lasts between 1 hour and 90 days.";
  if (!Number.isInteger(i.maxViews) || i.maxViews < 1 || i.maxViews > 500)
    return "Allow between 1 and 500 views.";
  return null;
}
export function shareUsable(
  l: { expiresAt: Date; revokedAt: Date | null; viewCount: number; maxViews: number },
  now: Date,
): string | null {
  if (l.revokedAt) return "This link was switched off.";
  if (l.expiresAt.getTime() <= now.getTime()) return "This link has expired.";
  if (l.viewCount >= l.maxViews) return "This link has reached its view limit.";
  return null;
}
// ENR016 — temporary learning access
export const TEMP_KINDS = ["guest", "preview"] as const;
export function tempAccessProblem(
  i: { kind: string; startsAt: Date; endsAt: Date },
  now: Date,
): string | null {
  if (!(TEMP_KINDS as readonly string[]).includes(i.kind)) return "Choose guest or preview access.";
  if (i.endsAt.getTime() <= i.startsAt.getTime()) return "The end must be after the start.";
  if (i.endsAt.getTime() <= now.getTime()) return "The end has already passed.";
  if (i.endsAt.getTime() - i.startsAt.getTime() > (i.kind === "preview" ? 14 : 60) * DAY)
    return `${i.kind === "preview" ? "Preview access is limited to 14 days" : "Guest access is limited to 60 days"}.`;
  return null;
}
export const tempAccessActive = (
  a: { startsAt: Date; endsAt: Date; revokedAt: Date | null },
  now: Date,
) => !a.revokedAt && a.startsAt.getTime() <= now.getTime() && now.getTime() < a.endsAt.getTime();
// EXM011 — paper versions
export type PaperSnapshot = {
  title: string;
  totalMarks: number;
  durationMinutes: number | null;
  questions: { id: string; marks: number }[];
};
export const paperHash = (s: PaperSnapshot) =>
  sha(stableJson({ ...s, questions: [...s.questions].sort((a, b) => a.id.localeCompare(b.id)) }));
export function diffPapers(a: PaperSnapshot, b: PaperSnapshot) {
  const am = new Map(a.questions.map((q) => [q.id, q.marks])),
    bm = new Map(b.questions.map((q) => [q.id, q.marks]));
  return {
    added: [...bm.keys()].filter((k) => !am.has(k)),
    removed: [...am.keys()].filter((k) => !bm.has(k)),
    remarked: [...bm.keys()].filter((k) => am.has(k) && am.get(k) !== bm.get(k)),
    titleChanged: a.title !== b.title,
    totalMarksChanged: a.totalMarks !== b.totalMarks,
    durationChanged: a.durationMinutes !== b.durationMinutes,
  };
}
export function versionApproveProblem(
  v: { status: string; createdById: string },
  actorId: string,
): string | null {
  if (v.status !== "draft") return "Only a draft version can be approved.";
  if (v.createdById === actorId) return "A second person must approve the paper.";
  return null;
}
// EXM020 — invigilators
export const INVIGILATOR_ROLES = ["chief", "invigilator", "reader", "scribe"] as const;
export function invigilatorProblem(i: { role: string; staffRole: string }): string | null {
  if (!(INVIGILATOR_ROLES as readonly string[]).includes(i.role))
    return "Pick chief, invigilator, reader or scribe.";
  if (
    ![
      "TRAINER",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
      "REGISTRAR",
      "PRINCIPAL",
      "SUPER_ADMIN",
      "QA_OFFICER",
    ].includes(i.staffRole)
  )
    return "Only staff can invigilate.";
  return null;
}
export function invigilatorClash(
  a: { start: Date; minutes: number },
  others: { start: Date; minutes: number }[],
): boolean {
  const e = (x: { start: Date; minutes: number }) => x.start.getTime() + x.minutes * 60_000;
  return others.some((o) => a.start.getTime() < e(o) && o.start.getTime() < e(a));
}
export const invigilationRatio = (
  candidates: number,
  invigilators: number,
  perInvigilator = 30,
) => ({
  needed: Math.max(1, Math.ceil(candidates / perInvigilator)),
  have: invigilators,
  ok: invigilators >= Math.max(1, Math.ceil(candidates / perInvigilator)),
});
// EXM021 — identity checks
export const ID_METHODS = [
  "id_card",
  "passport",
  "student_card",
  "biometric",
  "invigilator_known",
] as const;
export const ID_RESULTS = ["verified", "mismatch", "unable"] as const;
export function identityProblem(i: {
  method: string;
  result: string;
  note: string | null;
}): string | null {
  if (!(ID_METHODS as readonly string[]).includes(i.method))
    return "Pick how identity was checked.";
  if (!(ID_RESULTS as readonly string[]).includes(i.result))
    return "Record verified, mismatch or unable.";
  if (i.result !== "verified" && (i.note ?? "").trim().length < 10)
    return "Describe what was found.";
  return null;
}
export function identityStanding(
  checks: { result: string; createdAt: Date }[],
): "verified" | "blocked" | "unchecked" {
  if (!checks.length) return "unchecked";
  const latest = [...checks].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return latest.result === "verified" ? "verified" : "blocked";
}
// EXM027 — blind marking
export const newBlindCode = () => `C${randomBytes(4).toString("hex").toUpperCase()}`;
export function blindMasks(
  items: { id: string; studentId: string; studentName?: string | null }[],
  codes: Map<string, string>,
) {
  return items.map((it) => ({
    ...it,
    studentId: undefined,
    studentName: undefined,
    candidate: codes.get(it.studentId) ?? "unassigned",
  }));
}
// EXM035/036/037
export const REASSESS_CODES = [
  "failed",
  "deferred",
  "illness",
  "clash",
  "technical",
  "approved_accommodation",
] as const;
export function slotProblem(
  i: { scheduledAt: Date; reasonCode: string },
  now: Date,
): string | null {
  if (!(REASSESS_CODES as readonly string[]).includes(i.reasonCode))
    return "Pick the reason for the new sitting.";
  if (i.scheduledAt.getTime() < now.getTime() + 24 * 3_600_000)
    return "Schedule at least 24 hours ahead so the candidate can be told.";
  return null;
}
export function supplementaryProblem(i: {
  reasonCode: string;
  markCapPercent: number | null;
  origScorePercent: number | null;
  passMark: number;
  alreadyRequested: boolean;
}): string | null {
  if (!["failed", "deferred", "illness"].includes(i.reasonCode))
    return "Pick failed, deferred or illness.";
  if (i.alreadyRequested) return "A supplementary sitting is already open for this candidate.";
  if (i.reasonCode === "failed" && i.origScorePercent !== null && i.origScorePercent >= i.passMark)
    return "The candidate already passed this assessment.";
  if (i.markCapPercent !== null && (i.markCapPercent < 1 || i.markCapPercent > 100))
    return "The mark cap is a percentage between 1 and 100.";
  return null;
}
export const cappedScore = (percent: number, cap: number | null) =>
  cap === null ? percent : Math.min(percent, cap);
export const ABSENCE_CODES = [
  "illness",
  "bereavement",
  "transport",
  "clash",
  "no_reason",
  "other",
] as const;
export function absenceProblem(i: { reasonCode: string; evidence: string | null }): string | null {
  if (!(ABSENCE_CODES as readonly string[]).includes(i.reasonCode))
    return "Pick a reason for the absence.";
  if (["illness", "bereavement"].includes(i.reasonCode) && (i.evidence ?? "").trim().length < 10)
    return "Illness and bereavement need a note of the evidence seen.";
  return null;
}
export const absenceStatus = (code: string, evidence: string | null) =>
  code === "no_reason" ? "unexcused" : (evidence ?? "").trim() ? "excused" : "recorded";
export function noShows(enrolled: string[], sat: string[], absent: string[]): string[] {
  const s = new Set([...sat, ...absent]);
  return enrolled.filter((e) => !s.has(e));
}
// EXM042 — encrypted-at-rest documents (AES-256-GCM, key from scrypt)
const keyOf = (secret: string) => scryptSync(secret, "measur-exam-docs", 32);
export function encryptDoc(plain: string, secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const cipher = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return {
    cipher: cipher.toString("base64"),
    iv: iv.toString("base64"),
    tag: c.getAuthTag().toString("base64"),
    contentHash: sha(plain),
  };
}
export function decryptDoc(d: { cipher: string; iv: string; tag: string }, secret: string): string {
  const x = createDecipheriv("aes-256-gcm", keyOf(secret), Buffer.from(d.iv, "base64"));
  x.setAuthTag(Buffer.from(d.tag, "base64"));
  return Buffer.concat([x.update(Buffer.from(d.cipher, "base64")), x.final()]).toString("utf8");
}
export const DOC_KINDS = [
  "paper",
  "marking_scheme",
  "answer_key",
  "script_scan_ref",
  "moderation_note",
] as const;
export function docProblem(i: { kind: string; title: string; body: string }): string | null {
  if (!(DOC_KINDS as readonly string[]).includes(i.kind)) return "Pick the kind of document.";
  if (!(i.title ?? "").trim() || i.title.length > 160) return "Give the document a short title.";
  if (!(i.body ?? "").trim() || i.body.length > 200_000)
    return "The document body is empty or too long.";
  return null;
}
// EXM048 — archival
export function archiveProblem(
  i: {
    alreadyArchived: boolean;
    openHolds: number;
    openIncidents: number;
    resultsPublished: boolean;
    legalHoldUntil: Date | null;
  },
  now: Date,
): string | null {
  if (i.alreadyArchived) return "This assessment is already archived.";
  if (!i.resultsPublished) return "Publish the results before archiving.";
  if (i.openHolds > 0) return "Release the result holds before archiving.";
  if (i.openIncidents > 0) return "Close the open incidents before archiving.";
  if (i.legalHoldUntil && i.legalHoldUntil.getTime() > now.getTime() + 20 * 365 * DAY)
    return "A legal hold cannot run beyond 20 years.";
  return null;
}
// GRD045 — snapshots
export const snapshotChecksum = (payload: unknown) => sha(stableJson(payload));
export function snapshotProblem(label: string, existingForCourse: number): string | null {
  if (!(label ?? "").trim() || label.trim().length > 80) return "Give the snapshot a short label.";
  if (existingForCourse >= 100)
    return "This course already holds 100 snapshots; delete or archive older ones.";
  return null;
}
type SnapRow = { studentId: string; percent: number | null };
export function diffSnapshots(a: SnapRow[], b: SnapRow[]) {
  const am = new Map(a.map((r) => [r.studentId, r.percent])),
    bm = new Map(b.map((r) => [r.studentId, r.percent]));
  const changed = [...bm]
    .filter(([id, p]) => am.has(id) && am.get(id) !== p)
    .map(([id, p]) => ({ studentId: id, from: am.get(id) ?? null, to: p }));
  return {
    added: [...bm.keys()].filter((k) => !am.has(k)),
    removed: [...am.keys()].filter((k) => !bm.has(k)),
    changed,
  };
}
