// A10 (STU036 / ASN033) — peer review that works end to end. A7 closed the hole that let anyone review anything, but left
// no way to be *given* work to review and no screen to do it on. Allocation is computed, not stored: for one assignment the
// handed-in authors are put in a repeatable order (a hash of the assignment id and user id) and each reviewer takes the next
// `perStudent` authors round the ring, skipping themselves and their own group. The same inputs always give the same
// allocation, so the screen, the review check and the file-access check can never disagree, and it needs no table.

export type PeerAuthor = { userId: string; groupId: string | null; submissionId: string };

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export const MAX_PEER_REVIEWS = 5;

/** reviewer user id -> submission ids they are asked to review. Only authors take part, one submission per group counts once. */
export function allocatePeerReviews(
  authors: PeerAuthor[],
  perStudent: number,
  salt: string,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const k = Math.max(0, Math.min(MAX_PEER_REVIEWS, Math.floor(perStudent)));
  if (k === 0) return out;
  // one entry per submission (a group submission is reviewed once, not once per member)
  const seen = new Set<string>();
  const subs = authors.filter((a) =>
    seen.has(a.submissionId) ? false : (seen.add(a.submissionId), true),
  );
  const ring = [...subs].sort(
    (a, b) =>
      hash(salt + a.submissionId) - hash(salt + b.submissionId) ||
      a.submissionId.localeCompare(b.submissionId),
  );
  const n = ring.length;
  for (const reviewer of authors) {
    const mine: string[] = [];
    const start = ring.findIndex((r) => r.submissionId === reviewer.submissionId);
    for (let step = 1; step <= n && mine.length < k; step++) {
      const cand = ring[(Math.max(0, start) + step) % n];
      if (cand.userId === reviewer.userId) continue;
      if (reviewer.groupId && cand.groupId === reviewer.groupId) continue;
      if (cand.submissionId === reviewer.submissionId) continue;
      if (!mine.includes(cand.submissionId)) mine.push(cand.submissionId);
    }
    out.set(reviewer.userId, mine);
  }
  return out;
}

/** Peer review opens once the work is in: at the hard cutoff if there is one, otherwise at the deadline. */
export function peerWindowOpen(
  a: { dueAt: Date; cutoffAt?: Date | null; lateMode?: string },
  now: Date = new Date(),
): boolean {
  const closeOfSubmissions =
    a.lateMode && a.lateMode !== "NONE" && a.cutoffAt ? a.cutoffAt : a.dueAt;
  return now.getTime() >= closeOfSubmissions.getTime();
}

export type PeerVerdict = { ok: true } | { ok: false; status: 403 | 409; message: string };
/** May this student review this submission now? Staff are not bound by the allocation. */
export function peerAllocationVerdict(o: {
  enabled: boolean;
  windowOpen: boolean;
  isStaff: boolean;
  allocated: ReadonlySet<string>;
  submissionId: string;
}): PeerVerdict {
  if (o.isStaff) return { ok: true };
  if (!o.enabled)
    return {
      ok: false,
      status: 403,
      message: "Peer review is not switched on for this assignment.",
    };
  if (!o.windowOpen)
    return { ok: false, status: 409, message: "Peer review opens once the deadline has passed." };
  if (!o.allocated.has(o.submissionId))
    return {
      ok: false,
      status: 403,
      message: "That submission is not one of the pieces of work you were given to review.",
    };
  return { ok: true };
}

/** What an author may see of reviews on their work: the words and score, never who wrote them. */
export function anonymiseReviews<
  T extends { id: string; score: number | null; comment: string; createdAt: Date },
>(rows: T[]) {
  return rows.map((r, i) => ({
    id: r.id,
    label: `Reviewer ${rows.length - i}`,
    score: r.score,
    comment: r.comment,
    createdAt: r.createdAt,
  }));
}

/** What a reviewer sees of the work they were given: no name, no student number, only the work. */
export function anonymousWork(
  sub: { id: string; textAnswer: string | null; fileAssetIds: string[] },
  index: number,
) {
  return {
    submissionId: sub.id,
    label: `Submission ${index + 1}`,
    textAnswer: sub.textAnswer,
    fileAssetIds: sub.fileAssetIds,
  };
}
