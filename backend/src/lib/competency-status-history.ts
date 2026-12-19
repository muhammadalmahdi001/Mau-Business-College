// A31 CMP019 — one place that records a change of competency level. Accepts a prisma client or a transaction client.
import { statusEvent } from "./curriculum-map-rules.js";
type Writer = { competencyStatusEvent: { create: (a: any) => Promise<unknown> } };
export async function logCompetencyStatus(
  db: Writer,
  p: {
    studentId: string;
    competencyId: string;
    from: string | null | undefined;
    to: string;
    by: string | null;
    reason?: string | null;
  },
) {
  const e = statusEvent(p.from, p.to, p.by, p.reason ?? null);
  if (!e) return;
  try {
    await db.competencyStatusEvent.create({
      data: {
        studentId: p.studentId,
        competencyId: p.competencyId,
        fromLevel: e.level,
        toLevel: e.to,
        byUserId: e.by,
        reason: e.reason,
      },
    });
  } catch {
    /* history is best effort inside a sign-off */
  }
}
