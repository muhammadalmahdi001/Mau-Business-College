// A44 EXTN005 — extension security review: scores the manifest (dangerous permissions, outside network access, secrets, missing author), writes the verdict (approve, review, reject) and notes to the extension, and moves it to "reviewed".
import { prisma } from "./prisma.js";
import { securityReview, manifestHash, mayMove, type Manifest } from "./a44-extn-rules.js";
import {
  fail,
  audit,
  notify,
  j,
  mustBeDev,
  QA_ROLES,
  mustBeRole,
  activeUsersWithRole,
  type Actor,
} from "./a44-kit.js";
import { record } from "./extension-audit-history-service.js";

export async function run(actor: Actor, key: string) {
  mustBeRole(actor, [...QA_ROLES, "ICT_ADMIN"], "Security reviews are for QA and administrators.");
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  if (!mayMove(e.status, "reviewed") && e.status !== "reviewed")
    fail(409, `A ${e.status} extension can't be reviewed.`);
  const r = securityReview(e.manifest as unknown as Manifest);
  await prisma.a44Extension.update({
    where: { key },
    data: {
      status: "reviewed",
      reviewVerdict: r.verdict,
      reviewNotes: j(r.notes),
      reviewedById: actor.id,
    },
  });
  await record(key, "review", actor.id, {
    verdict: r.verdict,
    score: r.score,
    hash: manifestHash(e.manifest as unknown as Manifest),
  });
  if (r.verdict !== "approve")
    for (const u of await activeUsersWithRole("SUPER_ADMIN", 3))
      await notify(
        u,
        `Extension ${key} needs a decision`,
        `Security review: ${r.verdict} (${r.score}/100).`,
      );
  await audit(actor.id, "extn.review", "A44Extension", e.id, { verdict: r.verdict });
  return { key, ...r };
}
export async function latest(actor: Actor, key: string) {
  mustBeDev(actor);
  const e = await prisma.a44Extension.findUnique({ where: { key } });
  if (!e) return fail(404, "Extension not found.");
  return {
    key,
    status: e.status,
    verdict: e.reviewVerdict,
    notes: e.reviewNotes,
    reviewedById: e.reviewedById,
  };
}
export async function queue(actor: Actor) {
  mustBeDev(actor);
  return (
    await prisma.a44Extension.findMany({
      where: { status: "registered" },
      orderBy: { createdAt: "asc" },
      take: 100,
    })
  ).map((e) => ({
    key: e.key,
    name: e.name,
    version: e.version,
    requested: (e.manifest as unknown as Manifest).permissions,
  }));
}
