// A45 INT019 — repeat-incident reporting where authorised: when a decision upholds a case, the learner's upheld cases in the policy window are counted; reaching a tier (second offence, committee referral, disciplinary panel) raises one flag per case and notifies the officers the policy names, who must acknowledge it.
import { prisma } from "./prisma.js";
import { repeatTier, tierRecipientRoles, REPEAT_WINDOW_DAYS } from "./a45-int-rules.js";
import {
  fail,
  audit,
  notify,
  idsWithRoles,
  mustCaseStaff,
  mustViewInt,
  type Actor,
} from "./a45-int-kit.js";

/** Called after a case is upheld. Never throws, so a notification problem cannot undo a decision. */
export async function evaluate(caseId: string, now = new Date()) {
  try {
    const c = await prisma.integrityCase.findUnique({
      where: { id: caseId },
      select: { studentId: true, status: true },
    });
    if (!c || c.status !== "upheld") return null;
    if (await prisma.a45IntRepeatFlag.findFirst({ where: { caseId } })) return null;
    const upheld = await prisma.integrityCase.findMany({
      where: { studentId: c.studentId, status: "upheld" },
      select: { decidedAt: true, createdAt: true },
      take: 50,
    });
    const { count, tier } = repeatTier(
      upheld.map((u) => u.decidedAt ?? u.createdAt),
      now,
      REPEAT_WINDOW_DAYS,
    );
    if (!tier) return null;
    const recipients = await idsWithRoles(tierRecipientRoles(tier));
    const flag = await prisma.a45IntRepeatFlag.create({
      data: { studentId: c.studentId, caseId, tier, count, reportedToId: recipients[0] ?? null },
    });
    await Promise.all(
      recipients.map((r) =>
        notify(
          r,
          "Repeat academic-integrity incident",
          `A learner now has ${count} upheld integrity cases (${tier.replace(/_/g, " ")}). Please review and acknowledge.`,
        ).catch(() => undefined),
      ),
    );
    await prisma.integrityCaseEvent
      .create({
        data: { caseId, actorId: recipients[0] ?? "system", action: "repeat_reported", note: tier },
      })
      .catch(() => undefined);
    return flag;
  } catch {
    return null;
  }
}
export async function open(actor: Actor) {
  mustViewInt(actor);
  return prisma.a45IntRepeatFlag.findMany({
    where: { acknowledgedAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function acknowledge(actor: Actor, flagId: string) {
  mustCaseStaff(actor);
  const f = await prisma.a45IntRepeatFlag.findUnique({ where: { id: flagId } });
  if (!f) return fail(404, "Flag not found.");
  if (f.acknowledgedAt) return f;
  const u = await prisma.a45IntRepeatFlag.update({
    where: { id: flagId },
    data: { acknowledgedAt: new Date() },
  });
  await audit(actor.id, "int.repeat.ack", "A45IntRepeatFlag", flagId, { tier: f.tier });
  return u;
}
export async function forStudent(actor: Actor, studentId: string) {
  mustCaseStaff(actor);
  return prisma.a45IntRepeatFlag.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function summary(actor: Actor) {
  mustViewInt(actor);
  const rows = await prisma.a45IntRepeatFlag.groupBy({ by: ["tier"], _count: { _all: true } });
  return rows.map((r) => ({ tier: r.tier, flags: r._count._all }));
}
