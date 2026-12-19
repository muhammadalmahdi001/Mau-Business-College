// A10 (STU033 / STU032) — practical evidence for a competency. Two faults: a student could only paste a link (no photo,
// video or document of the practical work), and EVERY trainer saw and could decide EVERY student's pending evidence, whoever
// they taught. Files are the student's own uploads; reviewers are limited to students on units they teach.
export const MAX_EVIDENCE_FILES = 5;
export const MAX_EVIDENCE_FILE_MB = 25;

export type EvidenceVerdict =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 409; message: string };

/** Each id must be a file this student uploaded, not already used on another submission, and at most MAX_EVIDENCE_FILES. */
export function evidenceFilesVerdict(
  ids: string[],
  userId: string,
  assets: Map<string, { ownerUserId: string }>,
  alreadyUsed: ReadonlySet<string>,
): EvidenceVerdict {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_EVIDENCE_FILES)
    return {
      ok: false,
      status: 400,
      message: `Attach at most ${MAX_EVIDENCE_FILES} files to one submission.`,
    };
  for (const id of unique) {
    const a = assets.get(id);
    if (!a || a.ownerUserId !== userId)
      return {
        ok: false,
        status: 403,
        message: "One of the attached files is not yours or no longer exists.",
      };
    if (alreadyUsed.has(id))
      return {
        ok: false,
        status: 409,
        message: "One of the attached files was already used on another submission.",
      };
  }
  return { ok: true };
}

/** Roles that review evidence for any student; a trainer needs to teach a unit the student is enrolled in. */
export const REVIEW_ANY_STUDENT = new Set(["EXAMINATION_OFFICER", "SUPER_ADMIN"]);
export const mayReviewStudent = (
  role: string,
  studentUnitIds: Iterable<string>,
  taughtUnitIds: ReadonlySet<string>,
): boolean => {
  if (REVIEW_ANY_STUDENT.has(role)) return true;
  if (role !== "TRAINER") return false;
  for (const u of studentUnitIds) if (taughtUnitIds.has(u)) return true;
  return false;
};
