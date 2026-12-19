// A44 EXTN014 — configurable learning policies: late penalty, attempt limits, pass mark, attendance, edit window and more, each with a checked range; a value can be set globally, per programme or per course, and the most specific one wins.
import { prisma } from "./prisma.js";
import { POLICY_DEFS, policyProblems, resolvePolicy } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeRole, mustTeachCourse, type Actor } from "./a44-kit.js";

const GLOBAL_WRITE = ["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"] as const;
export const definitions = () => Object.entries(POLICY_DEFS).map(([key, d]) => ({ key, ...d }));
export async function set(
  actor: Actor,
  key: string,
  value: unknown,
  scope: "global" | "programme" | "course" = "global",
  scopeId = "",
) {
  const p = policyProblems(key, value);
  if (p.length) fail(400, p[0]);
  if (scope === "course") await mustTeachCourse(actor, scopeId);
  else
    mustBeRole(
      actor,
      GLOBAL_WRITE,
      "Only academic administrators change programme or global policies.",
    );
  if (scope !== "global" && !scopeId) fail(400, "Name the course or programme.");
  if (scope === "global") scopeId = "";
  const row = await prisma.a44PolicyValue.upsert({
    where: { key_scope_scopeId: { key, scope, scopeId } },
    update: { value: j(value), updatedById: actor.id, updatedAt: new Date() },
    create: { key, scope, scopeId, value: j(value), updatedById: actor.id },
  });
  await audit(actor.id, "extn.policy.set", "A44PolicyValue", row.id, {
    key,
    scope,
    scopeId,
    value,
  });
  return row;
}
export async function effective(
  key: string,
  ctx: { courseId?: string; programmeId?: string } = {},
) {
  if (!POLICY_DEFS[key]) return fail(404, "Unknown policy.");
  const rows = await prisma.a44PolicyValue.findMany({ where: { key } });
  return { key, ...resolvePolicy(key, rows, ctx) };
}
export async function all(ctx: { courseId?: string; programmeId?: string } = {}) {
  const rows = await prisma.a44PolicyValue.findMany({ take: 2000 });
  return Object.keys(POLICY_DEFS).map((key) => ({
    key,
    about: POLICY_DEFS[key].about,
    ...resolvePolicy(
      key,
      rows.filter((r) => r.key === key),
      ctx,
    ),
  }));
}
export async function clear(
  actor: Actor,
  key: string,
  scope: "global" | "programme" | "course",
  scopeId = "",
) {
  if (scope === "course") await mustTeachCourse(actor, scopeId);
  else mustBeRole(actor, GLOBAL_WRITE, "Not allowed.");
  const r = await prisma.a44PolicyValue.deleteMany({
    where: { key, scope, scopeId: scope === "global" ? "" : scopeId },
  });
  await audit(actor.id, "extn.policy.clear", "A44PolicyValue", key, { scope, scopeId });
  return { cleared: r.count };
}
