// A33 ASN051 — submission export: a CSV of an assignment's hand-ins (scores, late flags, marker, times). Blind marking is respected; cells that start with = + - @ are neutralised against spreadsheet formula injection.
import { prisma } from "./prisma.js";
import { toCsv } from "./a33-assignment-rules.js";
import { audit, teachingAssignment } from "./a33-kit.js";
import { namesForUsers } from "./user-names.js";

export async function exportSubmissionsCsv(
  assignmentId: string,
  actor: { id: string; role: string },
) {
  const a = await teachingAssignment(actor, assignmentId);
  const mode = await prisma.assignmentMarkingMode.findUnique({ where: { assignmentId } });
  const hide = mode?.blind === true && !mode.revealedAt;
  const subs = await prisma.submission.findMany({
    where: { assignmentId, isDraft: false },
    orderBy: { submittedAt: "asc" },
    take: 20_000,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: subs.map((s) => s.studentUserId) } },
    select: { id: true, email: true },
  });
  const names = await namesForUsers(subs.map((s) => s.studentUserId));
  const codes = new Map(
    (await prisma.assignmentBlindCode.findMany({ where: { assignmentId } })).map((c) => [
      c.studentUserId,
      c.code,
    ]),
  );
  const u = new Map(users.map((x) => [x.id, x]));
  const header = hide
    ? [
        "Candidate",
        "Submitted",
        "Late",
        "Late minutes",
        "Raw score",
        "Final score",
        "Out of",
        "Marked at",
      ]
    : [
        "Student",
        "Email",
        "Submitted",
        "Late",
        "Late minutes",
        "Raw score",
        "Final score",
        "Out of",
        "Marked at",
        "Marked by",
      ];
  const rows = subs.map((s) =>
    hide
      ? [
          codes.get(s.studentUserId) ?? "unassigned",
          s.submittedAt,
          s.isLate ? "yes" : "no",
          s.lateMinutes ?? "",
          s.rawScore ?? "",
          s.score ?? "",
          a.totalMarks,
          s.gradedAt ?? "",
        ]
      : [
          names.get(s.studentUserId)?.name ?? s.studentUserId,
          u.get(s.studentUserId)?.email ?? "",
          s.submittedAt,
          s.isLate ? "yes" : "no",
          s.lateMinutes ?? "",
          s.rawScore ?? "",
          s.score ?? "",
          a.totalMarks,
          s.gradedAt ?? "",
          s.gradedById ?? "",
        ],
  );
  await audit(actor.id, "ASSIGNMENT_EXPORTED", "Assignment", assignmentId, {
    rows: rows.length,
    blind: hide,
  });
  return { filename: `assignment-${assignmentId}.csv`, csv: toCsv(header, rows) };
}
