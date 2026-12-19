// A40 DASH006 — examination officer dashboard: sittings in the next 14 days, results waiting approval, amendment requests, open incidents, open examiner discrepancies, appeals waiting.
import { prisma } from "./prisma.js";
import { block, gate, safe, type Actor } from "./role-dashboard-kit.js";
export async function summary(actor: Actor, now = new Date()) {
  gate("examination-officer", actor);
  const soon = new Date(now.getTime() + 14 * 86_400_000);
  const [sittings, results, amend, incidents, discrepancies, appeals] = await Promise.all([
    safe(
      prisma.assessment.findMany({
        where: {
          isDraft: false,
          OR: [{ opensAt: { gte: now, lte: soon } }, { scheduledAt: { gte: now, lte: soon } }],
        },
        select: { id: true, title: true, opensAt: true, scheduledAt: true },
        take: 30,
      }),
      [],
    ),
    safe(
      prisma.assessment.findMany({
        where: { resultsSubmittedForApprovalAt: { not: null }, resultsApprovedAt: null },
        select: { id: true, title: true, resultsSubmittedForApprovalAt: true },
        take: 30,
      }),
      [],
    ),
    safe(
      prisma.resultsAmendmentRequest.findMany({
        where: { status: "pending" },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      [],
    ),
    safe(
      prisma.examIncident.findMany({
        where: { status: { in: ["open", "investigating"] } },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      [],
    ),
    safe(prisma.examinerDiscrepancy.count({ where: { status: "open" } }), 0),
    safe(
      prisma.appeal.findMany({
        where: {
          status: { in: ["submitted", "under_review"] },
          OR: [
            { assessmentId: { not: null } },
            { assignmentId: { not: null } },
            { type: { in: ["examination", "grade"] } },
          ],
        },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      [],
    ),
  ]);
  return {
    role: "examination-officer",
    generatedAt: now,
    blocks: [
      block(
        "Sittings in 14 days",
        sittings.length,
        sittings.map((a) => ({
          id: a.id,
          title: a.title,
          at: (a.opensAt ?? a.scheduledAt) as Date,
        })),
        now,
      ),
      block(
        "Results waiting approval",
        results.length,
        results.map((a) => ({
          id: a.id,
          title: a.title,
          at: a.resultsSubmittedForApprovalAt as Date,
        })),
        now,
      ),
      block(
        "Mark amendments pending",
        amend.length,
        amend.map((a) => ({ id: a.id, title: a.reason.slice(0, 60), at: a.createdAt })),
        now,
      ),
      block(
        "Open exam incidents",
        incidents.length,
        incidents.map((a) => ({ id: a.id, title: a.description.slice(0, 60), at: a.createdAt })),
        now,
      ),
      block("Examiner discrepancies open", discrepancies),
      block(
        "Result appeals waiting",
        appeals.length,
        appeals.map((a) => ({
          id: a.id,
          title: `${a.type}: ${a.reason.slice(0, 50)}`,
          at: a.createdAt,
        })),
        now,
      ),
    ],
  };
}
