// B6 IAM-032 compromised-account response: containment really locks the account and ends sessions; review reads the audit log; restore requires every step.
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean, DAY } from "./b6-util.js";
import * as R from "./b6-cmp-rules.js";

export const CMP_WORK = ["ICT_ADMIN", "SUPER_ADMIN"] as const;
export const CMP_READ = [
  ...CMP_WORK,
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "AUDITOR",
] as const;
const read = (a: Actor) =>
  may(CMP_READ, a, "The account-security desk is for ICT staff, senior staff and auditors.");
const work = (a: Actor) => may(CMP_WORK, a, "Only ICT staff handle a compromised account.");

export async function board(actor: Actor) {
  read(actor);
  const rows = await prisma.b6CompromiseCase.findMany({
    orderBy: [{ status: "asc" }, { openedAt: "desc" }],
    take: 100,
  });
  const who = await people(
    [
      ...rows.map((r) => r.userId),
      ...rows.map((r) => r.openedById),
      ...rows.map((r) => r.closedById ?? ""),
    ].filter(Boolean),
  );
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, role: true, isActive: true },
  });
  const um = new Map(users.map((u) => [u.id, u]));
  return {
    reasons: R.REASONS,
    canWork: CMP_WORK.includes(actor.role as never),
    steps: R.STEPS.map((s) => ({ id: s.id, label: s.label, auto: s.auto })),
    items: rows.map((c) => {
      const u = um.get(c.userId);
      const role = u?.role ?? "STUDENT";
      const done = c.steps as R.Done[];
      const pr = R.progress(role, done);
      return {
        id: c.id,
        code: c.code,
        person: nameOf(who, c.userId),
        email: who.get(c.userId)?.email ?? "",
        role,
        accountActive: u?.isActive ?? false,
        reason: R.REASONS.find((r) => r.id === c.reason)?.label ?? c.reason,
        suspectedBy: c.suspectedBy,
        status: c.status,
        openedBy: nameOf(who, c.openedById),
        openedAt: c.openedAt,
        closedAt: c.closedAt,
        lessons: c.lessons,
        progress: pr,
        steps: R.stepsFor(role).map((s) => ({
          id: s.id,
          label: s.label,
          auto: s.auto,
          done: done.find((d) => d.id === s.id) ?? null,
          blocked: !done.some((d) => d.id === s.id) && !!R.stepProblem(s.id, role, done),
        })),
      };
    }),
  };
}
export async function open(
  actor: Actor,
  i: { email: string; reason: string; suspectedBy: string },
) {
  work(actor);
  if (!R.REASONS.some((r) => r.id === i.reason)) fail(400, "Choose why the account is suspected.");
  if (clean(i.suspectedBy).length < 3) fail(400, "Say who noticed the problem.");
  const u = await prisma.user.findUnique({
    where: { email: i.email.trim().toLowerCase() },
    select: { id: true, role: true },
  });
  if (!u) fail(404, "No account has that email address.");
  if (u.id === actor.id)
    fail(403, "You cannot open a case on your own account. Ask another administrator.");
  const ex = await prisma.b6CompromiseCase.findFirst({
    where: { userId: u.id, status: { in: ["open", "contained"] } },
  });
  if (ex) fail(409, `${ex.code} is already open for this account.`);
  const c = await prisma.b6CompromiseCase.create({
    data: {
      code: await nextCode("b6CompromiseCase", "ACC"),
      userId: u.id,
      reason: i.reason,
      suspectedBy: clean(i.suspectedBy),
      openedById: actor.id,
    },
  });
  await audit(actor, "COMPROMISE_CASE_OPENED", "B6CompromiseCase", c.id, {
    code: c.code,
    role: u.role,
    reason: i.reason,
  });
  return { id: c.id, code: c.code };
}
const stamp = (id: string, by: string, note: string): R.Done => ({
  id,
  doneAt: new Date().toISOString(),
  doneById: by,
  note,
});
export async function doStep(actor: Actor, caseId: string, stepId: string, note: string) {
  work(actor);
  const c = await prisma.b6CompromiseCase.findUnique({ where: { id: caseId } });
  if (!c) fail(404, "That case does not exist.");
  if (c.status === "closed") fail(409, "This case is closed.");
  const u = await prisma.user.findUnique({
    where: { id: c.userId },
    select: { id: true, role: true, email: true },
  });
  if (!u) fail(404, "The account no longer exists.");
  const done = c.steps as R.Done[];
  const bad = R.stepProblem(stepId, u.role, done);
  if (bad) fail(409, bad);
  const step = R.STEPS.find((s) => s.id === stepId)!;
  let result: Record<string, unknown> = {};
  const now = new Date();
  if (!step.auto && clean(note).length < 10)
    fail(400, "Record what you did or found (10 characters or more).");
  let temp: string | null = null;
  switch (stepId) {
    case "contain":
      await prisma.user.update({
        where: { id: u.id },
        data: { isActive: false, sessionsValidFrom: now },
      });
      result = { locked: true };
      break;
    case "review_activity": {
      const rows = await prisma.auditLog.findMany({
        where: { userId: u.id, createdAt: { gte: new Date(now.getTime() - 14 * DAY) } },
        select: { action: true },
        take: 2000,
      });
      const sensitive = rows.filter((r) => R.SENSITIVE_RE.test(r.action)).length;
      result = { actions: rows.length, sensitive, top: R.summariseActions(rows) };
      note = `${rows.length} actions in 14 days, ${sensitive} sensitive.`;
      break;
    }
    case "rotate":
      temp = `${randomBytes(9).toString("base64url")}!a9`;
      await prisma.user.update({
        where: { id: u.id },
        data: {
          passwordHash: await bcrypt.hash(temp, 12),
          mustChangePassword: true,
          sessionsValidFrom: now,
        },
      });
      result = { passwordReset: true };
      note = "Password replaced; change required at next sign-in.";
      break;
    case "restore":
      await prisma.user.update({ where: { id: u.id }, data: { isActive: true } });
      result = { reopened: true };
      note = "Account re-opened.";
      break;
    default:
      break;
  }
  const next = [...done, stamp(stepId, actor.id, clean(note))];
  const status = stepId === "restore" ? "recovered" : stepId === "contain" ? "contained" : c.status;
  await prisma.b6CompromiseCase.update({
    where: { id: caseId },
    data: { steps: next as never, status },
  });
  await audit(actor, `COMPROMISE_STEP_${stepId.toUpperCase()}`, "B6CompromiseCase", caseId, {
    code: c.code,
  });
  return {
    ...result,
    ...(temp
      ? {
          temporaryPassword: temp,
          note: "Give this to the person in person or by phone. It is shown once.",
        }
      : {}),
  };
}
export async function close(actor: Actor, caseId: string, lessons: string) {
  work(actor);
  const c = await prisma.b6CompromiseCase.findUnique({ where: { id: caseId } });
  if (!c) fail(404, "That case does not exist.");
  if (c.status === "closed") fail(409, "This case is already closed.");
  const u = await prisma.user.findUnique({ where: { id: c.userId }, select: { role: true } });
  const bad = R.closeProblem(u?.role ?? "STUDENT", c.steps as R.Done[], lessons);
  if (bad) fail(409, bad);
  await prisma.b6CompromiseCase.update({
    where: { id: caseId },
    data: { status: "closed", closedAt: new Date(), closedById: actor.id, lessons: clean(lessons) },
  });
  await audit(actor, "COMPROMISE_CASE_CLOSED", "B6CompromiseCase", caseId, { code: c.code });
  const sr = await prisma.user.findMany({
    where: { role: { in: ["PRINCIPAL", "QA_OFFICER"] as never[] }, isActive: true },
    select: { id: true },
  });
  await notify(
    sr.map((x) => x.id),
    `Account case closed: ${c.code}`,
    "The response steps are complete. See the account-security desk.",
  );
  return { ok: true };
}
