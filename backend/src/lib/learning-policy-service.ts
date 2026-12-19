// A38 LMS027 — configurable institution-wide learning policies. Each policy (quiz attempts, pass mark, late penalty, minimum attendance, progressive reading, reassessment attempts, appeal window,
// page sizes) has a validated range and a default; admins and the registrar change them and every change is logged (LMS030). Other services read a value with `policy(key)`.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cached, invalidateTag } from "./response-cache-service.js";
import { POLICY_SPEC, policyProblem, policyValue } from "./a38-lms-rules.js";
import { record } from "./setting-change-service.js";
const CHANGE = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"],
  READ = [
    ...CHANGE,
    "AUDITOR",
    "QA_OFFICER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "TRAINER",
  ];
const all = () =>
  cached(
    "policies",
    20_000,
    async () =>
      Object.fromEntries(
        (await prisma.learningPolicy.findMany({ take: 100 })).map((r) => [r.key, r.value]),
      ),
    ["policies"],
  );
export async function policy<T = number | boolean>(key: string): Promise<T> {
  return policyValue(await all(), key) as T;
}
export async function list(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const v = await all();
  return Object.entries(POLICY_SPEC).map(([key, s]) => ({
    key,
    label: s.label,
    type: s.type,
    default: s.default,
    value: policyValue(v, key),
    customised: key in v,
  }));
}
export async function set(
  actor: { id: string; role: string },
  key: string,
  value: unknown,
  note?: string,
) {
  if (!CHANGE.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = policyProblem(key, value);
  if (bad) return fail(400, bad);
  const prev = await prisma.learningPolicy.findUnique({ where: { key } });
  await prisma.learningPolicy.upsert({
    where: { key },
    create: { key, value: value as never, note: note ?? null, updatedById: actor.id },
    update: { value: value as never, note: note ?? null, updatedById: actor.id },
  });
  invalidateTag("policies");
  await record(actor.id, `policy.${key}`, value, note);
  await audit(actor.id, "LEARNING_POLICY_SET", "LearningPolicy", key, {
    from: prev?.value ?? null,
    to: value,
  });
  return { key, value };
}
export async function reset(actor: { id: string; role: string }, key: string) {
  if (!CHANGE.includes(actor.role)) return fail(403, "Not allowed.");
  if (!POLICY_SPEC[key]) return fail(404, "Unknown policy.");
  await prisma.learningPolicy.deleteMany({ where: { key } });
  invalidateTag("policies");
  await record(actor.id, `policy.${key}`, null, "reset to default");
  await audit(actor.id, "LEARNING_POLICY_RESET", "LearningPolicy", key);
  return { key, value: POLICY_SPEC[key].default };
}
