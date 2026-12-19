// A35 EXT — pure rules for external examiners: ID verification, expiry and extension, confidentiality versioning, script sampling, marker consistency, discrepancy reports, anonymous codes, restricted export. No database here.
import { createHmac } from "node:crypto";

export const DAY = 86_400_000;
export const CONFIDENTIALITY_VERSION = "2026-1";
export const EXPIRY_WARNING_DAYS = 14;
export const MAX_EXTENSIONS = 2;
export const MAX_EXTENSION_DAYS = 180;
export const MAX_TOTAL_DAYS = 800;

/** EXT002 — an ID reference is a document type and number, kept short; the number itself is never echoed back in full. */
export const ID_KINDS = ["passport", "national_id", "staff_card", "letter_of_appointment"] as const;
export function idProblem(kind: string, ref: string): string | null {
  if (!(ID_KINDS as readonly string[]).includes(kind))
    return `Choose one of: ${ID_KINDS.join(", ")}.`;
  const r = ref.trim();
  if (r.length < 4 || r.length > 40) return "Give the document number (4 to 40 characters).";
  if (!/^[A-Za-z0-9 \-/.]+$/.test(r))
    return "The document number can only use letters, digits, spaces, - / and .";
  return null;
}
export const maskRef = (kind: string, ref: string) =>
  `${kind}: ${"•".repeat(Math.max(0, ref.trim().length - 3))}${ref.trim().slice(-3)}`;

/** Two different staff must verify, and neither may be the person who made the appointment alone. */
export type Meta = { verifiedById: string | null; verifiedBySecondId: string | null };
export const verificationState = (m: Meta | null): "unverified" | "one_check" | "verified" =>
  !m || !m.verifiedById ? "unverified" : m.verifiedBySecondId ? "verified" : "one_check";
export function verifyProblem(
  m: Meta | null,
  verifierId: string,
  examinerUserId: string,
): string | null {
  if (verifierId === examinerUserId) return "You can't verify your own identity.";
  if (!m || !m.verifiedById) return null;
  if (m.verifiedById === verifierId || m.verifiedBySecondId === verifierId)
    return "A different member of staff must do the second check.";
  if (m.verifiedBySecondId) return "This examiner's identity is already verified.";
  return null;
}

/** EXT003 / EXT016 */
export type Window = { status: string; validFrom: Date; validTo: Date };
export const daysLeft = (validTo: Date, now: Date) =>
  Math.ceil((validTo.getTime() - now.getTime()) / DAY);
export const isExpired = (w: Window, now: Date) =>
  w.status === "active" && w.validTo.getTime() < now.getTime();
export function dueForWarning(w: Window, warnedAt: Date | null, now: Date): boolean {
  if (w.status !== "active" || warnedAt) return false;
  const d = daysLeft(w.validTo, now);
  return d >= 0 && d <= EXPIRY_WARNING_DAYS;
}
export function extensionProblem(
  w: Window,
  newTo: Date,
  extendedCount: number,
  now: Date,
): string | null {
  if (Number.isNaN(newTo.getTime())) return "Give a valid new end date.";
  if (w.status === "revoked" || w.status === "declined")
    return "An ended or declined appointment can't be extended. Appoint again instead.";
  if (newTo.getTime() <= w.validTo.getTime())
    return "The new end date must be after the current one.";
  if (extendedCount >= MAX_EXTENSIONS)
    return `An appointment can be extended ${MAX_EXTENSIONS} times at most. Appoint again instead.`;
  if ((newTo.getTime() - w.validTo.getTime()) / DAY > MAX_EXTENSION_DAYS)
    return `One extension can add at most ${MAX_EXTENSION_DAYS} days.`;
  if ((newTo.getTime() - w.validFrom.getTime()) / DAY > MAX_TOTAL_DAYS)
    return "That would make the appointment longer than the maximum.";
  if (w.validTo.getTime() < now.getTime() - 30 * DAY)
    return "This appointment ended more than 30 days ago. Appoint again instead.";
  return null;
}

/** EXT018 — the acknowledgement has to match the terms in force. */
export const ackCurrent = (acceptedAt: Date | null, ackVersion: string | null) =>
  !!acceptedAt && ackVersion === CONFIDENTIALITY_VERSION;

/** EXT001 — everything the gate checks, in one decision. */
export type GateInput = {
  status: string;
  validFrom: Date;
  validTo: Date;
  conflictOfInterest: boolean | null;
  acceptedAt: Date | null;
  ackVersion: string | null;
  verification: "unverified" | "one_check" | "verified";
  courseConflict: boolean;
  requireVerification: boolean;
};
export function gateDecision(g: GateInput, now: Date): { allowed: boolean; reason: string | null } {
  if (g.status === "revoked") return { allowed: false, reason: "Your appointment has ended." };
  if (g.status !== "active")
    return { allowed: false, reason: "Your appointment is not active yet." };
  if (g.validFrom.getTime() > now.getTime())
    return { allowed: false, reason: "Your appointment has not started." };
  if (g.validTo.getTime() < now.getTime())
    return { allowed: false, reason: "Your appointment has expired." };
  if (g.conflictOfInterest)
    return { allowed: false, reason: "You declared a conflict of interest." };
  if (g.courseConflict)
    return { allowed: false, reason: "You declared a conflict for this course." };
  if (!ackCurrent(g.acceptedAt, g.ackVersion))
    return {
      allowed: false,
      reason: "Please read and accept the current confidentiality terms first.",
    };
  if (g.requireVerification && g.verification !== "verified")
    return { allowed: false, reason: "The college is still verifying your identity." };
  return { allowed: true, reason: null };
}

/** EXT006 — a sample of scripts: always the highest and lowest, those closest to the pass mark, then evenly spread; deterministic for a seed so the same sample is shown every time. */
export type Script = { id: string; percent: number };
export function sampleSizeFor(n: number, pct = 10, min = 5, max = 30): number {
  if (n <= 0) return 0;
  return Math.min(n, Math.max(min, Math.min(max, Math.ceil((n * pct) / 100))));
}
function hash(seed: string, id: string) {
  let h = 2166136261;
  for (const c of seed + id) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
export function sampleScripts(
  all: Script[],
  size: number,
  passPercent: number,
  seed: string,
): Script[] {
  if (size >= all.length) return [...all].sort((a, b) => b.percent - a.percent);
  const picked = new Map<string, Script>();
  const add = (s?: Script) => {
    if (s && picked.size < size) picked.set(s.id, s);
  };
  const sorted = [...all].sort((a, b) => b.percent - a.percent || a.id.localeCompare(b.id));
  add(sorted[0]);
  add(sorted[sorted.length - 1]);
  for (const s of [...all]
    .sort(
      (a, b) =>
        Math.abs(a.percent - passPercent) - Math.abs(b.percent - passPercent) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, Math.max(1, Math.floor(size / 3))))
    add(s);
  const rest = sorted
    .filter((s) => !picked.has(s.id))
    .sort((a, b) => hash(seed, a.id) - hash(seed, b.id));
  for (const s of rest) add(s);
  return [...picked.values()].sort((a, b) => b.percent - a.percent);
}
export const bandOf = (percent: number): string =>
  percent >= 70 ? "high" : percent >= 50 ? "mid" : "low";

/** EXT008 — does the sample's grade spread look like the whole cohort's? */
export function gradeDistribution(percents: number[]) {
  const bands = { high: 0, mid: 0, low: 0 };
  for (const p of percents) bands[bandOf(p) as keyof typeof bands]++;
  const n = percents.length;
  const mean = n ? percents.reduce((s, x) => s + x, 0) / n : 0;
  return {
    n,
    mean: Math.round(mean * 10) / 10,
    bands,
    passRate: n ? Math.round((percents.filter((p) => p >= 50).length / n) * 100) : 0,
  };
}
export function sampleRepresentative(
  sample: number[],
  cohort: number[],
): { ok: boolean; note: string } {
  if (sample.length < 3 || cohort.length < 3)
    return { ok: true, note: "Too few scripts to compare." };
  const a = gradeDistribution(sample),
    b = gradeDistribution(cohort);
  const gap = Math.abs(a.mean - b.mean);
  return gap > 10
    ? {
        ok: false,
        note: `The sample averages ${a.mean}% but the cohort averages ${b.mean}%. Ask for a different sample.`,
      }
    : { ok: true, note: `Sample ${a.mean}% against cohort ${b.mean}%.` };
}

/** EXT009 — marker consistency */
export type MarkRow = { markerId: string; percent: number };
export function markerConsistency(rows: MarkRow[], gapPoints = 10, minEach = 3) {
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.markerId, [...(by.get(r.markerId) ?? []), r.percent]);
  const all = rows.map((r) => r.percent);
  const overall = all.length ? all.reduce((s, x) => s + x, 0) / all.length : 0;
  const markers = [...by.entries()].map(([markerId, v]) => {
    const mean = v.reduce((s, x) => s + x, 0) / v.length;
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length);
    const diff = mean - overall;
    return {
      markerId,
      n: v.length,
      mean: Math.round(mean * 10) / 10,
      sd: Math.round(sd * 10) / 10,
      diffFromAll: Math.round(diff * 10) / 10,
      flag:
        v.length >= minEach && by.size > 1 && Math.abs(diff) > gapPoints
          ? diff > 0
            ? "generous"
            : "severe"
          : null,
    };
  });
  return {
    overallMean: Math.round(overall * 10) / 10,
    markers: markers.sort((a, b) => Math.abs(b.diffFromAll) - Math.abs(a.diffFromAll)),
  };
}

/** EXT012 — discrepancy reports */
export const DISCREPANCY_KINDS = [
  "marking_inconsistent",
  "marks_total_wrong",
  "guide_unclear",
  "question_error",
  "grade_boundary",
  "other",
] as const;
export const DISCREPANCY_STATES = ["open", "acknowledged", "resolved", "disputed"] as const;
export function discrepancyProblem(kind: string, detail: string): string | null {
  if (!(DISCREPANCY_KINDS as readonly string[]).includes(kind))
    return `Choose one of: ${DISCREPANCY_KINDS.join(", ")}.`;
  return detail.trim().length < 20
    ? "Describe the discrepancy in at least 20 characters."
    : detail.length > 4000
      ? "Keep it under 4000 characters."
      : null;
}
export function resolutionProblem(state: string, current: string, note: string): string | null {
  if (!(DISCREPANCY_STATES as readonly string[]).includes(state) || state === "open")
    return "Choose acknowledged, resolved or disputed.";
  if (current === "resolved") return "This discrepancy is already resolved.";
  return (state === "resolved" || state === "disputed") && note.trim().length < 10
    ? "Say what was done, or why it is disputed (at least 10 characters)."
    : null;
}

/** EXT014 — report */
export function reportProblem(r: {
  summary: string;
  recommendation: string;
  reviewed: number;
  openDiscrepancies: number;
}): string | null {
  if (r.reviewed < 1) return "Review at least one paper before writing the report.";
  if (r.summary.trim().length < 50) return "Write a summary of at least 50 characters.";
  if (!["confirm", "confirm_with_changes", "do_not_confirm"].includes(r.recommendation))
    return "Choose confirm, confirm_with_changes or do_not_confirm.";
  return null;
}
export const RECOMMENDATIONS = ["confirm", "confirm_with_changes", "do_not_confirm"] as const;

/** EXT015 / EXT006 — students are never named to an examiner: a stable code per examiner and student. */
export const anonCode = (secret: string, examinerId: string, studentId: string) =>
  "C-" +
  createHmac("sha256", secret)
    .update(`${examinerId}:${studentId}`)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
export const EXPORT_SCOPES = ["paper", "sample", "discrepancies", "report"] as const;
/** Fields that must never leave in an examiner export. */
const BANNED =
  /^(studentUserId|studentId|email|fullName|name|phone|userId|fileUrl|fileAssetIds|gradedById|markedById|ipAddress)$/i;
export function stripIdentifying<T extends Record<string, unknown>>(row: T): Partial<T> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!BANNED.test(k)) o[k] = v;
  return o as Partial<T>;
}
export function exportProblem(scope: string, rows: number): string | null {
  if (!(EXPORT_SCOPES as readonly string[]).includes(scope))
    return `Choose one of: ${EXPORT_SCOPES.join(", ")}.`;
  return rows > 2000 ? "That is too large for an examiner export." : null;
}
export const csvSafe = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** EXT020 — revocation takes effect at once and the examiner is shown nothing further. */
export function revocationProblem(reason: string, status: string): string | null {
  if (status === "revoked") return "Already ended.";
  return reason.trim().length < 5 ? "Give a reason for ending the appointment." : null;
}

/** EXT010 — a competency evidence verdict */
export const EVIDENCE_VERDICTS = ["sufficient", "insufficient", "needs_more"] as const;
export const evidenceVerdictProblem = (verdict: string, note: string) =>
  !(EVIDENCE_VERDICTS as readonly string[]).includes(verdict)
    ? `Choose one of: ${EVIDENCE_VERDICTS.join(", ")}.`
    : verdict !== "sufficient" && note.trim().length < 10
      ? "Say what is missing (at least 10 characters)."
      : null;
export const watermarkLine = (examinerId: string, at: Date) =>
  `# Confidential — examiner ${examinerId.slice(-6).toUpperCase()} — ${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
