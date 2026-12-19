// A41 WEL009 — support confidentiality controls. Each support record (barrier report, difficulty report, private message thread, counselling request) can carry a level: standard (support and teaching staff), restricted (counsellor, registrar, principals) or sensitive (counsellor and principal only). The student and any named handler always see their own record. Reading a restricted or sensitive record is audited. Every support service calls `guard`.
import { prisma } from "./prisma.js";
import { LEVELS, LEVEL_ROLES, canSeeSupport, confidentialityProblem } from "./a41-wel-rules.js";
import { audit, fail, mustBeRole, type Actor } from "./a41-kit.js";
const SET = ["COUNSELLOR", "SUPER_ADMIN", "PRINCIPAL"];
export const levelOf = async (kind: string, id: string) =>
  (
    await prisma.supportConfidentiality.findUnique({
      where: { subjectKind_subjectId: { subjectKind: kind, subjectId: id } },
    })
  )?.level ?? null;
/** Throws 403 unless the actor may read; records the access when the level is above standard. */
export async function guard(
  actor: Actor,
  kind: string,
  id: string,
  ownerUserId: string,
  handlerIds: string[] = [],
) {
  const level = await levelOf(kind, id);
  if (!canSeeSupport({ actor, ownerUserId, level, handlerIds }))
    return fail(403, "This record is confidential.");
  if (level && level !== "standard" && actor.id !== ownerUserId)
    await audit(actor.id, "SUPPORT_CONFIDENTIAL_VIEWED", kind, id, { level });
  return level;
}
export async function setLevel(
  actor: Actor,
  kind: string,
  id: string,
  level: string,
  reason: string,
) {
  mustBeRole(actor, SET);
  const bad = confidentialityProblem(level, reason);
  if (bad) return fail(400, bad);
  const prev = await levelOf(kind, id);
  await prisma.supportConfidentiality.upsert({
    where: { subjectKind_subjectId: { subjectKind: kind, subjectId: id } },
    create: { subjectKind: kind, subjectId: id, level, reason: reason.trim(), setById: actor.id },
    update: { level, reason: reason.trim(), setById: actor.id },
  });
  await audit(actor.id, "SUPPORT_CONFIDENTIALITY_SET", kind, id, { from: prev, to: level });
  return { kind, id, level };
}
export async function clear(actor: Actor, kind: string, id: string) {
  mustBeRole(actor, SET);
  const r = await prisma.supportConfidentiality.deleteMany({
    where: { subjectKind: kind, subjectId: id },
  });
  if (r.count) await audit(actor.id, "SUPPORT_CONFIDENTIALITY_CLEARED", kind, id, {});
  return { cleared: r.count > 0 };
}
export const describe = () =>
  LEVELS.map((l) => ({
    level: l,
    whoCanSee: LEVEL_ROLES[l],
    plus: "the student and any named handler",
  }));
export async function listLevels(actor: Actor) {
  mustBeRole(actor, SET);
  return prisma.supportConfidentiality.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { subjectKind: true, subjectId: true, level: true, createdAt: true },
  });
}
