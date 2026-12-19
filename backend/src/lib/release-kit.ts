// A41 REL — shared helpers for the release services: roles, loading a release, state moves that are audited into the hash-chained deployment log.
import { prisma } from "./prisma.js";
import { releaseMoveProblem } from "./a41-rel-rules.js";
import { fail, mustBeRole, type Actor } from "./a41-kit.js";
import { append } from "./deployment-audit-record-service.js";
export const RELEASE_ROLES = ["SUPER_ADMIN", "ICT_ADMIN"];
export const READ_ROLES = [
  ...RELEASE_ROLES,
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "AUDITOR",
  "REGISTRAR",
];
export const releaseOf = async (id: string) =>
  (await prisma.releaseRecord.findUnique({ where: { id } })) ?? fail(404, "Release not found.");
export const mustManage = (a: Actor) =>
  mustBeRole(a, RELEASE_ROLES, "Only ICT administrators manage releases.");
export const mustRead = (a: Actor) => mustBeRole(a, READ_ROLES);
export async function move(
  actor: Actor,
  releaseId: string,
  to: string,
  detail: Record<string, unknown> = {},
) {
  const r = await releaseOf(releaseId),
    bad = releaseMoveProblem(r.status, to);
  if (bad) return fail(409, bad);
  const u = await prisma.releaseRecord.update({
    where: { id: releaseId },
    data: { status: to, ...(to === "deployed" ? { deployedAt: new Date() } : {}) },
  });
  await append(actor.id, `RELEASE_${to.toUpperCase()}`, {
    releaseId,
    detail: { from: r.status, ...detail },
  });
  return u;
}
