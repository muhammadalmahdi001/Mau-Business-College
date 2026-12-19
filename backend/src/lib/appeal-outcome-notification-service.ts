// A40 APL013 — appeal outcome notifications. When an appeal is decided the appellant gets one clear message with the outcome, the reason, any corrected mark and what they can do next; the assigned case is closed; it is sent once only (a second call finds the audit record and does nothing). Confidential appeals carry no decision text in the notification.
import { prisma } from "./prisma.js";
import { audit, notify } from "./a35-kit.js";
import { outcomeMessage } from "./a40-apl-rules.js";
import { close } from "./appeal-case-assignment-service.js";
export async function notifyOutcome(appealId: string, now = new Date()) {
  const a = await prisma.appeal.findUnique({
    where: { id: appealId },
    include: { student: { select: { userId: true } } },
  });
  if (!a || a.status !== "decided") return { sent: false, reason: "Not decided yet." };
  if (
    await prisma.auditLog.findFirst({
      where: { action: "APPEAL_OUTCOME_NOTIFIED", entityId: appealId },
    })
  )
    return { sent: false, reason: "Already notified." };
  const conf = await prisma.appealConfidentiality.findUnique({ where: { appealId } }),
    amended = a.amendmentRequestId
      ? await prisma.resultsAmendmentRequest.findUnique({
          where: { id: a.amendmentRequestId },
          select: { proposedScore: true },
        })
      : null;
  const m = outcomeMessage(
    a.outcome,
    conf ? "The decision is confidential; open the appeal to read it." : a.decision,
    a.id,
    amended ? Number(amended.proposedScore) : null,
  );
  await notify(a.student.userId, m.title, m.body);
  await close(appealId, now);
  await audit(a.decidedById, "APPEAL_OUTCOME_NOTIFIED", "Appeal", appealId, { outcome: a.outcome });
  return { sent: true, title: m.title };
}
