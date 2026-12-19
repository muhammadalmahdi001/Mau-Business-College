// A38 PRV029 — privacy training acknowledgements. Modules are versioned and required of named roles within a number of days of joining (or of a new version). Each person acknowledges the current
// version; a new version makes everyone's old acknowledgement stale. Compliance shows who is overdue; reminders go to them.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { trainingProblem, trainingStatus, type Mod } from "./a38-prv-rules.js";
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "REGISTRAR", "HR_OFFICER"];
const toMod = (m: {
  code: string;
  version: number;
  requiredRoles: unknown;
  dueDays: number;
  active: boolean;
}): Mod => ({
  code: m.code,
  version: m.version,
  requiredRoles: m.requiredRoles as string[],
  dueDays: m.dueDays,
  active: m.active,
});
export async function define(
  actor: { id: string; role: string },
  m: {
    code: string;
    title: string;
    requiredRoles: string[];
    dueDays: number;
    newVersion?: boolean;
    active?: boolean;
  },
) {
  if (!ADMIN.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = trainingProblem(m.code, m.title, m.requiredRoles, m.dueDays);
  if (bad) return fail(400, bad);
  const prev = await prisma.privacyTrainingModule.findUnique({ where: { code: m.code } });
  const data = {
    title: m.title.trim(),
    requiredRoles: m.requiredRoles as never,
    dueDays: m.dueDays,
    active: m.active ?? true,
  };
  const row = await prisma.privacyTrainingModule.upsert({
    where: { code: m.code },
    create: { code: m.code, ...data },
    update: { ...data, version: m.newVersion && prev ? prev.version + 1 : (prev?.version ?? 1) },
  });
  await audit(actor.id, "PRIVACY_TRAINING_DEFINED", "PrivacyTrainingModule", row.id, {
    version: row.version,
  });
  return row;
}
export async function mine(user: { id: string; role: string }, now = new Date()) {
  const [mods, acks, u] = await Promise.all([
    prisma.privacyTrainingModule.findMany({ where: { active: true }, take: 50 }),
    prisma.privacyTrainingAck.findMany({ where: { userId: user.id }, take: 200 }),
    prisma.user.findUnique({ where: { id: user.id }, select: { createdAt: true } }),
  ]);
  const titles = Object.fromEntries(mods.map((m) => [m.code, m.title]));
  return trainingStatus(mods.map(toMod), acks, user.role, u?.createdAt ?? now, now).map((s) => ({
    ...s,
    title: titles[s.code],
  }));
}
export async function acknowledge(user: { id: string; role: string }, code: string) {
  const m = await prisma.privacyTrainingModule.findUnique({ where: { code } });
  if (!m || !m.active) return fail(404, "No such module.");
  if (!(m.requiredRoles as string[]).some((r) => r === "*" || r === user.role))
    return fail(403, "This module is not required of your role.");
  await prisma.privacyTrainingAck.upsert({
    where: { userId_moduleCode_version: { userId: user.id, moduleCode: code, version: m.version } },
    create: { userId: user.id, moduleCode: code, version: m.version },
    update: {},
  });
  await audit(user.id, "PRIVACY_TRAINING_ACK", "PrivacyTrainingModule", code, {
    version: m.version,
  });
  return { code, version: m.version, acknowledged: true };
}
export async function compliance(actor: { role: string }, now = new Date()) {
  if (!ADMIN.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const [mods, acks, users] = await Promise.all([
    prisma.privacyTrainingModule.findMany({ where: { active: true }, take: 50 }),
    prisma.privacyTrainingAck.findMany({ take: 50_000 }),
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "OBSERVER"] as never },
      },
      select: { id: true, role: true, createdAt: true, email: true },
      take: 5000,
    }),
  ]);
  const byUser = new Map<string, typeof acks>();
  for (const a of acks) byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), a]);
  const mm = mods.map(toMod);
  let required = 0,
    done = 0;
  const overdue: { userId: string; email: string; modules: string[] }[] = [];
  for (const u of users) {
    const st = trainingStatus(mm, byUser.get(u.id) ?? [], u.role, u.createdAt, now);
    required += st.length;
    done += st.filter((s) => s.done).length;
    const od = st.filter((s) => s.overdue).map((s) => s.code);
    if (od.length) overdue.push({ userId: u.id, email: u.email, modules: od });
  }
  return {
    staff: users.length,
    requiredAcknowledgements: required,
    completed: done,
    completionPercent: required ? Math.round((done / required) * 100) : 100,
    overdue: overdue.slice(0, 200),
    overdueCount: overdue.length,
  };
}
export async function remind(actor: { id: string; role: string }, now = new Date()) {
  const c = await compliance(actor, now);
  for (const o of (c as { overdue: { userId: string; modules: string[] }[] }).overdue)
    await notify(o.userId, "Privacy training overdue", `Please complete: ${o.modules.join(", ")}.`);
  await audit(actor.id, "PRIVACY_TRAINING_REMINDED", "PrivacyTrainingModule", "all", {
    count: (c as { overdueCount: number }).overdueCount,
  });
  return { reminded: (c as { overdueCount: number }).overdueCount };
}
