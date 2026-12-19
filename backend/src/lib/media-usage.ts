// A11 TRN008 — where a file is still in use, so it is never deleted from under a lesson, an assignment or evidence.
// The old delete checked lesson media and lesson blocks only: a file attached to a lesson (LessonAttachment), used as
// a student's submission, as marker feedback, or as practical evidence could be deleted and the link went dead.

export type AssetUsage = {
  lessons: string[]; // titles of lessons using it as media or inside a block
  attachments: number; // lesson attachments (downloads)
  submissions: number; // student submissions and their saved versions
  feedback: number; // marker feedback files
  evidence: number; // competency evidence
};

export const EMPTY_USAGE: AssetUsage = {
  lessons: [],
  attachments: 0,
  submissions: 0,
  feedback: 0,
  evidence: 0,
};

export function isInUse(u: AssetUsage): boolean {
  return u.lessons.length + u.attachments + u.submissions + u.feedback + u.evidence > 0;
}

/** Plain-language reason a delete is refused, or null when the file is free. Student work is named first. */
export function usageMessage(u: AssetUsage): string | null {
  if (!isInUse(u)) return null;
  const parts: string[] = [];
  if (u.submissions)
    parts.push(`${u.submissions} student submission${u.submissions === 1 ? "" : "s"}`);
  if (u.evidence)
    parts.push(`${u.evidence} piece${u.evidence === 1 ? "" : "s"} of competency evidence`);
  if (u.feedback) parts.push(`${u.feedback} feedback note${u.feedback === 1 ? "" : "s"}`);
  if (u.attachments)
    parts.push(`${u.attachments} lesson attachment${u.attachments === 1 ? "" : "s"}`);
  if (u.lessons.length)
    parts.push(
      `lesson${u.lessons.length === 1 ? "" : "s"} ${u.lessons.slice(0, 5).join(", ")}${u.lessons.length > 5 ? ` and ${u.lessons.length - 5} more` : ""}`,
    );
  return `Still used by ${parts.join("; ")}. Remove it from there first.`;
}

/** Student work and evidence are records: nobody (admins included) deletes the file under them. */
export function isRecordUsage(u: AssetUsage): boolean {
  return u.submissions + u.evidence > 0;
}
