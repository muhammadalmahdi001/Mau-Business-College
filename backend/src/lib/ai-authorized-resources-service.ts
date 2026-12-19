// A45 AI092 — AI access to authorized institutional resources only: for each kind of resource (course content, library, handbook, student records, grades, attendance, finance…) and each role an administrator can allow or deny AI use; sensitive kinds are closed unless a rule opens them, and retrieved items are filtered before they reach the model.
import { prisma } from "./prisma.js";
import {
  resourceDecision,
  resourceFilter,
  RESOURCE_KINDS,
  OPEN_BY_DEFAULT,
  SENSITIVE_KINDS,
} from "./a45-ai-rules.js";
import { fail, audit, mustAdminAi, mustViewAi, type Actor } from "./a45-ai-kit.js";

const rulesOf = () =>
  prisma.a45AiResourceRule
    .findMany({ take: 1000 })
    .then((r) => r.map((x) => ({ kind: x.kind, role: x.role, allowed: x.allowed })));
export async function setRule(
  actor: Actor,
  kind: string,
  role: string,
  allowed: boolean,
  note?: string | null,
) {
  mustAdminAi(actor);
  if (!(RESOURCE_KINDS as readonly string[]).includes(kind))
    fail(400, `Kind must be one of ${RESOURCE_KINDS.join(", ")}.`);
  if (!role.trim()) fail(400, "Name the role.");
  if (allowed && SENSITIVE_KINDS.includes(kind) && (!note || note.trim().length < 10))
    fail(
      400,
      "Opening a sensitive resource to AI needs a written reason of at least 10 characters.",
    );
  const row = await prisma.a45AiResourceRule.upsert({
    where: { kind_role: { kind, role } },
    create: { kind, role, allowed, note: note ?? null, updatedById: actor.id },
    update: { allowed, note: note ?? null, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "ai.resource.rule", "A45AiResourceRule", row.id, { kind, role, allowed });
  return row;
}
export async function removeRule(actor: Actor, kind: string, role: string) {
  mustAdminAi(actor);
  const r = await prisma.a45AiResourceRule.deleteMany({ where: { kind, role } });
  if (!r.count) return fail(404, "No such rule.");
  await audit(actor.id, "ai.resource.rule.remove", "A45AiResourceRule", `${kind}/${role}`, {});
  return { removed: true };
}
export async function decide(role: string, kind: string) {
  return resourceDecision(await rulesOf().catch(() => []), kind, role);
}
export async function filter(role: string, items: { kind: string; id: string }[]) {
  return resourceFilter(await rulesOf().catch(() => []), role, items);
}
export async function matrix(actor: Actor) {
  mustViewAi(actor);
  const rules = await rulesOf();
  const roles = [
    ...new Set([...rules.map((r) => r.role), "STUDENT", "TRAINER", "REGISTRAR"]),
  ].sort();
  return {
    kinds: RESOURCE_KINDS,
    openByDefault: OPEN_BY_DEFAULT,
    roles,
    cells: roles.flatMap((role) =>
      RESOURCE_KINDS.map((kind) => ({ role, kind, ...resourceDecision(rules, kind, role) })),
    ),
  };
}
export async function mine(actor: Actor) {
  const rules = await rulesOf();
  return RESOURCE_KINDS.map((kind) => ({ kind, ...resourceDecision(rules, kind, actor.role) }));
}
