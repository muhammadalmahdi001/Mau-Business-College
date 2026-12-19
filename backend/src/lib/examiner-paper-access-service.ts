// A35 EXT005 — restricted assessment-paper access: papers open only through the live-appointment gate (examiner-service.requireGrant), only for published papers, at most 20 openings per paper per day, and every copy carries a watermark naming the examiner and the time so a leaked copy can be traced. Marking guides are included; student data never is.
import { prisma } from "./prisma.js";
import { readPaper } from "./examiner-service.js";
import { fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const MAX_OPENINGS_PER_DAY = 20;
export const watermark = (examinerId: string, at: Date) =>
  `Confidential — examiner ${examinerId.slice(-6).toUpperCase()} — ${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
export async function openPaperRestricted(actor: Actor, assessmentId: string) {
  const gate = await (
    await import("./examiner-access-restriction-service.js")
  ).enforceIfRestricted(actor.id, null, "papers"); // A38 PRV027
  if (!gate.allowed)
    fail(
      403,
      "Your access to papers has not been granted or has expired. Ask the examination office.",
    );
  const since = new Date(Date.now() - 86_400_000);
  const n = await prisma.examinerAccessLog.count({
    where: {
      examinerUserId: actor.id,
      scope: "paper",
      action: "open",
      allowed: true,
      createdAt: { gte: since },
      detail: { path: ["assessmentId"], equals: assessmentId },
    },
  });
  if (n >= MAX_OPENINGS_PER_DAY)
    fail(
      429,
      `You have opened this paper ${MAX_OPENINGS_PER_DAY} times today. Try again tomorrow, or ask the examination office.`,
    );
  const paper = await readPaper(actor, assessmentId); // gate + audit inside
  await prisma.examinerAccessLog.create({
    data: {
      examinerUserId: actor.id,
      scope: "paper",
      action: "open",
      allowed: true,
      courseId: null,
      detail: { assessmentId } as object,
    },
  });
  const at = new Date();
  return {
    ...paper,
    watermark: watermark(actor.id, at),
    openedAt: at,
    openingsToday: n + 1,
    openingsLeft: MAX_OPENINGS_PER_DAY - n - 1,
  };
}
