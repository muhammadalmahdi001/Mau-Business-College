// A40 DASH009 — learning-support dashboard: accommodation requests to decide, counselling requests waiting, learners with intervention notes this term, accessibility compliance items open. Counselling content is never shown — only counts and ages.
import { prisma } from "./prisma.js";
import { block, gate, safe, type Actor } from "./role-dashboard-kit.js";
export async function summary(actor: Actor, now = new Date()) {
  gate("learning-support", actor);
  const term = new Date(now.getTime() - 120 * 86_400_000);
  const [acc, couns, notes, a11y] = await Promise.all([
    safe(
      prisma.accommodationRequest.findMany({
        where: { status: "submitted" },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      [],
    ),
    safe(
      prisma.counsellingRequest.findMany({
        where: { status: "requested" },
        orderBy: { createdAt: "asc" },
        select: { id: true, createdAt: true },
        take: 30,
      } as never),
      [] as { id: string; createdAt: Date }[],
    ),
    safe(
      prisma.interventionNote.findMany({
        where: { createdAt: { gte: term } },
        select: { studentId: true },
        take: 2000,
      }),
      [],
    ),
    safe(prisma.accessibilityComplianceItem.count({ where: { status: "open" } }), 0),
  ]);
  return {
    role: "learning-support",
    generatedAt: now,
    blocks: [
      block(
        "Accommodation requests to decide",
        acc.length,
        acc.map((a) => ({ id: a.id, title: "Accommodation request", at: a.createdAt })),
        now,
      ),
      block(
        "Counselling requests waiting",
        couns.length,
        couns.map((c) => ({ id: c.id, title: "Counselling request", at: c.createdAt })),
        now,
      ),
      block(
        "Learners with intervention notes (120 days)",
        new Set(notes.map((n) => n.studentId)).size,
      ),
      block("Accessibility compliance items open", a11y),
    ],
  };
}
