// A10 — database side of peer-allocation.ts. One loader, used by the review screen, the review check and the file check.
import { prisma } from "./prisma.js";
import { allocatePeerReviews, peerWindowOpen, type PeerAuthor } from "./peer-allocation.js";

export async function loadPeerAllocation(assignmentId: string) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      courseId: true,
      title: true,
      status: true,
      dueAt: true,
      cutoffAt: true,
      lateMode: true,
      peerReviewsPerStudent: true,
    },
  });
  if (!assignment || assignment.status !== "PUBLISHED") return null;
  const subs = await prisma.submission.findMany({
    where: { assignmentId, isDraft: false },
    select: { id: true, studentUserId: true, groupId: true, textAnswer: true, fileAssetIds: true },
    orderBy: { id: "asc" },
    take: 2000,
  });
  const authors: PeerAuthor[] = subs.map((s) => ({
    userId: s.studentUserId,
    groupId: s.groupId,
    submissionId: s.id,
  }));
  // every member of a group submission is a reviewer too, not only whoever pressed "hand in"
  const groupIds = [...new Set(subs.flatMap((s) => (s.groupId ? [s.groupId] : [])))];
  if (groupIds.length) {
    const members = await prisma.assignmentGroupMember.findMany({
      where: { groupId: { in: groupIds } },
      select: { groupId: true, studentUserId: true },
    });
    const bySub = new Map(subs.filter((s) => s.groupId).map((s) => [s.groupId!, s.id]));
    for (const m of members)
      if (!authors.some((a) => a.userId === m.studentUserId))
        authors.push({
          userId: m.studentUserId,
          groupId: m.groupId,
          submissionId: bySub.get(m.groupId)!,
        });
  }
  const allocation = allocatePeerReviews(authors, assignment.peerReviewsPerStudent, assignment.id);
  return {
    assignment,
    subs,
    authors,
    allocation,
    windowOpen: peerWindowOpen(assignment),
    enabled: assignment.peerReviewsPerStudent > 0,
  };
}

/** May this user open this stored file because they were given the submission it belongs to to review? */
export async function canPeerOpenFile(userId: string, assetId: string): Promise<boolean> {
  const rows = await prisma.submission.findMany({
    where: {
      fileAssetIds: { has: assetId },
      isDraft: false,
      assignmentId: { not: null },
      assignment: { peerReviewsPerStudent: { gt: 0 } },
    },
    select: { id: true, assignmentId: true },
    take: 20,
  });
  for (const r of rows) {
    const a = await loadPeerAllocation(r.assignmentId!);
    if (a && a.windowOpen && (a.allocation.get(userId) ?? []).includes(r.id)) return true;
  }
  return false;
}
