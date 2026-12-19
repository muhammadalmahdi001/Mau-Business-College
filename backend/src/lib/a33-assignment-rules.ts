// A33 cluster 3 — pure rules for assignment objectives, attachments, media submissions/feedback, late approval, drafts, withdrawal, group authorisation,
// blind/anonymous marking, marking guides, inline comments, allocation, double marking, export and retention. No prisma import.
const DAY = 86_400_000;
// ASN006
export function objectivesProblem(
  list: { text: string; outcomeCode?: string | null }[],
): string | null {
  if (!Array.isArray(list) || list.length < 1 || list.length > 12)
    return "Give between 1 and 12 objectives.";
  const seen = new Set<string>();
  for (const [i, o] of list.entries()) {
    const t = (o.text ?? "").trim();
    if (t.length < 8 || t.length > 300) return `Objective ${i + 1} must be 8–300 characters.`;
    if (seen.has(t.toLowerCase())) return `Objective ${i + 1} repeats an earlier one.`;
    seen.add(t.toLowerCase());
    if (o.outcomeCode && !/^[A-Za-z0-9._-]{1,30}$/.test(o.outcomeCode))
      return `Objective ${i + 1} has an invalid outcome code.`;
  }
  return null;
}
// ASN007
export function attachmentProblem(
  i: { kind: string; name: string; ref: string; sizeBytes: number | null },
  existing: number,
): string | null {
  if (!["file", "link"].includes(i.kind)) return "An attachment is a file or a link.";
  if (!(i.name ?? "").trim() || i.name.length > 160) return "Name the attachment.";
  if (existing >= 10) return "An assignment can carry at most 10 attachments.";
  if (i.kind === "link" && !/^https?:\/\/[^\s]{4,500}$/i.test(i.ref ?? ""))
    return "Give a full web link starting with http:// or https://.";
  if (i.kind === "file" && !(i.ref ?? "").trim()) return "Upload the file first, then attach it.";
  if (i.sizeBytes !== null && i.sizeBytes > 50 * 1048576)
    return "Attachments are limited to 50 MB.";
  return null;
}
// ASN014/015/041/042 — audio and video
export const AUDIO_MIMES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
  "audio/aac",
  "audio/x-m4a",
];
export const VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime", "video/ogg"];
export const MEDIA_LIMITS = {
  audio: { seconds: 900, bytes: 50 * 1048576 },
  video: { seconds: 600, bytes: 200 * 1048576 },
} as const;
export function mediaProblem(
  kind: "audio" | "video",
  asset: { kind: string; mimeType: string; sizeBytes: number; ownerUserId: string } | null,
  ownerId: string,
  durationSeconds: number,
): string | null {
  if (!asset) return `Upload the ${kind} first.`;
  if (asset.ownerUserId !== ownerId) return `That ${kind} file was uploaded by someone else.`;
  if (!(kind === "audio" ? AUDIO_MIMES : VIDEO_MIMES).includes(asset.mimeType.toLowerCase()))
    return `That file is not a supported ${kind} format.`;
  if (!Number.isFinite(durationSeconds) || durationSeconds < 1)
    return `Give the length of the ${kind} in seconds.`;
  if (durationSeconds > MEDIA_LIMITS[kind].seconds)
    return `${kind === "audio" ? "Audio" : "Video"} can be at most ${MEDIA_LIMITS[kind].seconds / 60} minutes.`;
  if (asset.sizeBytes > MEDIA_LIMITS[kind].bytes)
    return `${kind === "audio" ? "Audio" : "Video"} files are limited to ${MEDIA_LIMITS[kind].bytes / 1048576} MB.`;
  return null;
}
export const assignmentAllowsMedia = (
  kind: "audio" | "video",
  a: { allowFiles: boolean; allowedKinds: string[] },
) => a.allowFiles && (a.allowedKinds.length === 0 || a.allowedKinds.includes(kind));
// ASN022 — late acceptance
export const LATE_TIER_DAYS = 7;
export const lateTier = (daysLate: number): "TRAINER" | "REGISTRAR" =>
  daysLate > LATE_TIER_DAYS ? "REGISTRAR" : "TRAINER";
export function lateRequestProblem(
  i: {
    reason: string;
    cutoffAt: Date | null;
    dueAt: Date;
    lateMode: string;
    existingStatus: string | null;
  },
  now: Date,
): string | null {
  const limit = i.cutoffAt ?? i.dueAt;
  if (i.lateMode === "ACCEPT" && !i.cutoffAt)
    return "Late work is already accepted for this assignment.";
  if (now.getTime() <= limit.getTime())
    return "The deadline has not passed; submit normally or ask for an extension.";
  if ((i.reason ?? "").trim().length < 20)
    return "Explain why the work is late (at least a couple of sentences).";
  if (i.existingStatus === "pending") return "Your request is already waiting for a decision.";
  if (i.existingStatus === "approved") return "Your request was already approved.";
  return null;
}
export const daysLateOf = (limit: Date, now: Date) =>
  Math.max(1, Math.ceil((now.getTime() - limit.getTime()) / DAY));
export function lateDecisionProblem(
  r: { status: string; tier: string; studentUserId: string },
  actor: { id: string; role: string },
  approve: boolean,
  note: string | null,
): string | null {
  if (r.status !== "pending") return "This request is already decided.";
  if (r.studentUserId === actor.id) return "You cannot decide your own request.";
  const top = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role);
  if (r.tier === "REGISTRAR" && !top)
    return "Work more than a week late is decided by the registrar's office.";
  if (!approve && (note ?? "").trim().length < 5) return "Say why it is refused.";
  return null;
}
export const lateGrantUntil = (now: Date, hours = 48) =>
  new Date(now.getTime() + hours * 3_600_000);
// ASN023 — drafts
export function draftSaveProblem(i: {
  text: string | null;
  fileCount: number;
  expectedRevision: number | null;
  currentRevision: number | null;
}): string | null {
  if ((i.text ?? "").length > 200_000) return "The draft is too long.";
  if (i.fileCount > 20) return "Too many files on one draft.";
  if (
    i.currentRevision !== null &&
    i.expectedRevision !== null &&
    i.expectedRevision !== i.currentRevision
  )
    return "Your draft was saved somewhere else since you opened it (revision changed). Reload before saving.";
  return null;
}
// ASN028 — withdrawal
export function withdrawalProblem(i: {
  graded: boolean;
  isDraft: boolean;
  reason: string;
  cutoffAt: Date | null;
  dueAt: Date;
  now: Date;
  withdrawnBefore: number;
}): string | null {
  if (i.isDraft) return "This work was never handed in.";
  if (i.graded)
    return "Marked work cannot be withdrawn. Ask your trainer to invite a resubmission.";
  if (i.now.getTime() > (i.cutoffAt ?? i.dueAt).getTime())
    return "The deadline has passed; withdrawing now would leave you with nothing handed in.";
  if (i.withdrawnBefore >= 3) return "You have already withdrawn this hand-in three times.";
  if ((i.reason ?? "").trim().length < 5) return "Say why you are withdrawing it.";
  return null;
}
// ASN032 — group authorisation
export function groupAuthState(
  members: string[],
  auths: { memberUserId: string; submitterUserId: string; status: string }[],
  submitter: string,
) {
  const others = members.filter((m) => m !== submitter);
  const mine = auths.filter((a) => a.submitterUserId === submitter);
  const declined = others.filter(
    (m) => mine.find((a) => a.memberUserId === m)?.status === "declined",
  );
  const pending = others.filter((m) => {
    const s = mine.find((a) => a.memberUserId === m)?.status;
    return !s || s === "pending";
  });
  return {
    ok: declined.length === 0 && pending.length === 0,
    declined,
    pending,
    needed: others.length,
  };
}
export function groupAuthBlock(state: ReturnType<typeof groupAuthState>): string | null {
  if (state.declined.length)
    return `${state.declined.length} group member(s) declined to authorise this hand-in.`;
  if (state.pending.length)
    return `${state.pending.length} group member(s) still need to authorise this hand-in.`;
  return null;
}
// ASN039 — marking guide
export type GuideItem = { id: string; text: string; marks: number; guidance?: string };
export function guideProblem(items: GuideItem[], totalMarks: number): string | null {
  if (!Array.isArray(items) || items.length < 1 || items.length > 40)
    return "A marking guide has 1 to 40 items.";
  const ids = new Set<string>();
  let sum = 0;
  for (const it of items) {
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(it.id ?? ""))
      return "Each item needs a short id (letters, digits, - or _).";
    if (ids.has(it.id)) return `Item id "${it.id}" is used twice.`;
    ids.add(it.id);
    if (!(it.text ?? "").trim() || it.text.length > 300)
      return `Item ${it.id} needs a description under 300 characters.`;
    if (!Number.isFinite(it.marks) || it.marks <= 0 || it.marks > totalMarks)
      return `Item ${it.id}: marks must be above 0 and at most ${totalMarks}.`;
    sum += it.marks;
  }
  return Math.abs(sum - totalMarks) > 0.001
    ? `The items add up to ${sum} but the assignment is out of ${totalMarks}.`
    : null;
}
export function scoreGuide(items: GuideItem[], awards: { id: string; marks: number }[]) {
  const by = new Map(items.map((i) => [i.id, i]));
  const errors: string[] = [];
  const rows: { id: string; text: string; maxMarks: number; score: number }[] = [];
  for (const a of awards) {
    const it = by.get(a.id);
    if (!it) {
      errors.push(`Unknown item ${a.id}.`);
      continue;
    }
    if (!Number.isFinite(a.marks) || a.marks < 0 || a.marks > it.marks) {
      errors.push(`${a.id}: marks must be between 0 and ${it.marks}.`);
      continue;
    }
    rows.push({ id: a.id, text: it.text, maxMarks: it.marks, score: a.marks });
  }
  const missing = items.filter((i) => !awards.some((a) => a.id === i.id)).map((i) => i.id);
  if (missing.length) errors.push(`Not marked yet: ${missing.join(", ")}.`);
  return { total: Math.round(rows.reduce((t, r) => t + r.score, 0) * 100) / 100, rows, errors };
}
// ASN040 — inline comments
export function inlineCommentProblem(
  text: string | null,
  start: number,
  end: number,
  comment: string,
  existing: number,
): string | null {
  if (!text) return "There is no written work to comment on.";
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > text.length
  )
    return "The highlighted span is outside the student's text.";
  if (end - start > 2000) return "Highlight at most 2000 characters.";
  if ((comment ?? "").trim().length < 2 || comment.length > 1000)
    return "Write a comment (up to 1000 characters).";
  if (existing >= 200) return "That submission already has 200 comments.";
  return null;
}
export const quoteOf = (text: string, start: number, end: number) =>
  text.slice(start, end).slice(0, 300);
// ASN034/035 — views
export function markerView<T extends { id: string; studentUserId: string }>(
  rows: T[],
  blind: boolean,
  revealed: boolean,
  codes: Map<string, string>,
) {
  if (!blind || revealed) return rows;
  return rows.map((r) => ({
    ...r,
    studentUserId: undefined,
    studentName: undefined,
    fullName: undefined,
    studentNumber: undefined,
    intake: undefined,
    groupId: undefined,
    fileAssetIds: undefined,
    candidate: codes.get(r.studentUserId) ?? "unassigned",
  }));
}
export function studentFeedbackView<T extends { gradedById?: string | null }>(
  row: T,
  anonymous: boolean,
) {
  return anonymous ? { ...row, gradedById: null, markedBy: "Your marker" } : row;
}
// ASN045 — double marking
export function reconcileMarks(m1: number, m2: number, totalMarks: number, tolerancePct = 10) {
  const gap = Math.abs(m1 - m2),
    allowed = (totalMarks * tolerancePct) / 100;
  return gap <= allowed
    ? { status: "agreed" as const, agreed: Math.round(((m1 + m2) / 2) * 100) / 100, gap }
    : { status: "needs_third" as const, agreed: null, gap };
}
export function thirdMarkResolution(m1: number, m2: number, m3: number) {
  const s = [m1, m2, m3].sort((a, b) => a - b);
  return s[1];
}
export function doubleMarkProblem(i: {
  markerNumber: number;
  score: number;
  totalMarks: number;
  markerId: string;
  otherMarkerId: string | null;
}): string | null {
  if (![1, 2, 3].includes(i.markerNumber)) return "Marker number is 1, 2 or 3.";
  if (!Number.isFinite(i.score) || i.score < 0 || i.score > i.totalMarks)
    return `The mark must be between 0 and ${i.totalMarks}.`;
  if (i.otherMarkerId && i.otherMarkerId === i.markerId)
    return "A different person must give the second mark.";
  return null;
}
// ASN051 — export
export const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (header: string[], rows: unknown[][]) =>
  [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
// ASN055 — retention
export function retentionProblem(i: {
  retainMonths: number;
  action: string;
  hasCourse: boolean;
  hasAssignment: boolean;
}): string | null {
  if (i.hasCourse === i.hasAssignment)
    return "Set the policy for either one course or one assignment.";
  if (!Number.isInteger(i.retainMonths) || i.retainMonths < 12 || i.retainMonths > 240)
    return "Keep work between 12 months and 20 years.";
  if (!["anonymise", "delete_files"].includes(i.action)) return "Choose anonymise or delete_files.";
  return null;
}
export const retentionCutoff = (months: number, now: Date) => {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
};
export const isDueForRetention = (
  submittedAt: Date,
  months: number,
  now: Date,
  legalHold: boolean,
) => !legalHold && submittedAt.getTime() < retentionCutoff(months, now).getTime();
