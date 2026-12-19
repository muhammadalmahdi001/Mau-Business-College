// B2 BRD-002 / BRD-012 / BRD-015 / BRD-018 / BRD-020 — board packs, COI, committees, attendance. Pure.
export const PACK_KINDS = ["agenda", "paper", "report", "minutes", "policy"] as const;

export function packProblem(i: { title: string }): string | null {
  return i.title.trim().length < 5 ? "Give the pack a title." : null;
}
export function itemProblem(i: {
  kind: string;
  title: string;
  fileUrl: string;
  packStatus: string;
}): string | null {
  if (i.packStatus !== "draft")
    return "Only a draft pack can be changed. Withdraw it and start a new version.";
  if (!(PACK_KINDS as readonly string[]).includes(i.kind))
    return "Choose what kind of document this is.";
  if (i.title.trim().length < 3) return "Give the document a title.";
  if (!/^(https?:\/\/|\/)[^\s]+$/.test(i.fileUrl.trim()))
    return "Enter the stored file address (starting with http, https or /).";
  return null;
}
export function publishProblem(i: {
  status: string;
  kinds: string[];
  meetingInPast: boolean;
  unresolvedCoi: number;
}): string | null {
  if (i.status !== "draft") return `A ${i.status} pack cannot be published.`;
  if (!i.kinds.includes("agenda"))
    return "A board pack needs an agenda before it can be published.";
  if (i.kinds.length < 2) return "Add at least one paper besides the agenda.";
  if (i.meetingInPast) return "The meeting has already taken place.";
  if (i.unresolvedCoi > 0)
    return `${i.unresolvedCoi} conflict-of-interest declaration${i.unresolvedCoi === 1 ? " is" : "s are"} not reviewed yet.`;
  return null;
}
export const canOpenPack = (status: string, role: string, memberOfBoard: boolean) =>
  status === "published" &&
  (["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"].includes(role) || memberOfBoard);

export function coiProblem(i: {
  scope: string;
  hasInterest: boolean;
  entityName?: string;
  nature?: string;
  meetingId?: string | null;
  alreadyThisYear: boolean;
}): string | null {
  if (!["annual", "meeting"].includes(i.scope)) return "Choose annual or meeting declaration.";
  if (i.scope === "meeting" && !i.meetingId) return "Choose the meeting.";
  if (i.scope === "annual" && i.alreadyThisYear)
    return "You have already made your annual declaration this year. Declare a new interest against a meeting instead.";
  if (i.hasInterest && (i.entityName ?? "").trim().length < 2)
    return "Name the organisation or person you have an interest in.";
  if (i.hasInterest && (i.nature ?? "").trim().length < 5)
    return "Describe the interest (for example: shareholder, family member, supplier).";
  return null;
}
export function coiReviewProblem(i: {
  status: string;
  plan: string;
  reviewerId: string;
  declarerId: string;
  cleared: boolean;
}): string | null {
  if (i.status !== "declared") return "This declaration has already been reviewed.";
  if (i.reviewerId === i.declarerId) return "You cannot review your own declaration.";
  if (!i.cleared && i.plan.trim().length < 10)
    return "Describe how the conflict will be managed (for example: leaves the room for item 4).";
  return null;
}

export const COMMITTEE_ROLES = ["chair", "secretary", "member"] as const;
export function committeeProblem(i: {
  name: string;
  purpose: string;
  responsibilities: string[];
  quorumPercent: number;
}): string | null {
  if (i.name.trim().length < 4) return "Name the committee.";
  if (i.purpose.trim().length < 20)
    return "State the committee's purpose (at least 20 characters).";
  if (i.responsibilities.length < 1) return "List at least one responsibility.";
  if (!Number.isInteger(i.quorumPercent) || i.quorumPercent < 25 || i.quorumPercent > 100)
    return "Quorum must be between 25% and 100%.";
  return null;
}
export function memberProblem(i: {
  role: string;
  start: Date;
  end: Date | null;
  alreadyMember: boolean;
  chairExists: boolean;
  secretaryExists: boolean;
}): string | null {
  if (!(COMMITTEE_ROLES as readonly string[]).includes(i.role))
    return "Choose chair, secretary or member.";
  if (i.end && i.end.getTime() <= i.start.getTime())
    return "The end date must be after the start date.";
  if (i.alreadyMember) return "This person is already a current member.";
  if (i.role === "chair" && i.chairExists)
    return "The committee already has a chair. End their term first.";
  if (i.role === "secretary" && i.secretaryExists)
    return "The committee already has a secretary. End their term first.";
  return null;
}

export type Att = { userId: string; status: string };
export function quorum(members: number, present: number, percent: number) {
  const needed = Math.max(1, Math.ceil((members * percent) / 100));
  return { needed, present, met: present >= needed };
}
export function attendanceProblem(i: {
  meetingStatus: string;
  entries: { userId: string; status: string }[];
  memberIds: string[];
}): string | null {
  if (i.meetingStatus === "cancelled") return "This meeting was cancelled.";
  if (i.entries.length === 0) return "Record at least one person.";
  if (i.entries.some((e) => !["present", "apology", "absent"].includes(e.status)))
    return "Each person must be present, sent apologies, or absent.";
  if (i.entries.some((e) => !i.memberIds.includes(e.userId)))
    return "Only current committee members can be recorded.";
  if (new Set(i.entries.map((e) => e.userId)).size !== i.entries.length)
    return "A person is listed twice.";
  return null;
}
/** Members whose absence without apology reaches 3 meetings in a row. */
export function repeatedAbsence(
  history: { userId: string; status: string }[][],
  threshold = 3,
): string[] {
  const out: string[] = [];
  const ids = new Set(history.flat().map((h) => h.userId));
  for (const id of ids) {
    let run = 0;
    for (const meeting of history) {
      const s = meeting.find((h) => h.userId === id)?.status;
      if (s === "absent") run += 1;
      else break;
    }
    if (run >= threshold) out.push(id);
  }
  return out;
}
