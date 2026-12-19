// B6 IAM-030 inactive-account sweep: propose a list, a second person approves, execution disables accounts and ends their sessions. Nothing is deleted.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode } from "./b6-util.js";
import * as R from "./b6-ina-rules.js";

export const SWEEP_WORK = ["ICT_ADMIN", "SUPER_ADMIN"] as const;
export const SWEEP_APPROVE = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
export const SWEEP_READ = [...SWEEP_WORK, ...SWEEP_APPROVE, "AUDITOR", "QA_OFFICER"] as const;
const read = (a: Actor) =>
  may(SWEEP_READ, a, "The inactive-account desk is for ICT staff, senior staff and auditors.");

/** Users that must not be disabled right now, with the reason. */
async function holds(ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  const [cases, comp] = await Promise.all([
    prisma.b6CompromiseCase.findMany({
      where: { userId: { in: ids }, status: { in: ["open", "contained"] } },
      select: { userId: true },
    }),
    prisma.b6DataCorrection.findMany({
      where: { userId: { in: ids }, status: { in: ["submitted", "in_review"] } },
      select: { userId: true },
    }),
  ]);
  for (const c of cases) m.set(c.userId, "An account-compromise case is open.");
  for (const c of comp)
    if (!m.has(c.userId))
      m.set(
        c.userId,
        "A data-correction request is waiting; the person must be able to see the answer.",
      );
  return m;
}
export async function preview(actor: Actor, days: number) {
  read(actor);
  const bad = R.thresholdProblem(days);
  if (bad) fail(400, bad);
  const now = new Date();
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
  const idle = users.filter((u) => R.idleDays(u, now) >= days);
  const h = await holds(idle.map((u) => u.id));
  const p = R.pick(users as R.U[], days, now, h);
  const active = new Map<string, number>();
  for (const u of users) active.set(u.role, (active.get(u.role) ?? 0) + 1);
  const keep = R.lastOfRole(p.candidates, active);
  const candidates = p.candidates.filter((c) => !keep.has(c.userId));
  const held = [
    ...p.held,
    ...p.candidates
      .filter((c) => keep.has(c.userId))
      .map((c) => ({ id: c.userId, email: c.email, reason: "Last active account for this role." })),
  ];
  const byRole: Record<string, number> = {};
  for (const c of candidates) byRole[c.role] = (byRole[c.role] ?? 0) + 1;
  return { days, candidates, held, protectedCount: p.protectedCount, byRole, active: users.length };
}
export async function propose(actor: Actor, days: number) {
  may(SWEEP_WORK, actor, "Only ICT staff propose a sweep.");
  const open = await prisma.b6InactiveSweep.findFirst({
    where: { status: { in: ["proposed", "approved"] } },
  });
  if (open) fail(409, `Sweep ${open.code} is still open. Run or cancel it first.`);
  const p = await preview(actor, days);
  if (!p.candidates.length) fail(409, "No accounts are inactive for that long.");
  const row = await prisma.b6InactiveSweep.create({
    data: {
      code: await nextCode("b6InactiveSweep", "SWP"),
      thresholdDays: days,
      candidates: p.candidates as never,
      skipped: p.held as never,
      createdById: actor.id,
    },
  });
  await audit(actor, "INACTIVE_SWEEP_PROPOSED", "B6InactiveSweep", row.id, {
    code: row.code,
    count: p.candidates.length,
    days,
  });
  const to = await prisma.user.findMany({
    where: { role: { in: [...R_APPROVERS()] as never[] }, isActive: true, id: { not: actor.id } },
    select: { id: true },
  });
  await notify(
    to.map((u) => u.id),
    `Inactive accounts to approve (${p.candidates.length})`,
    `${row.code} lists accounts unused for ${days}+ days. Review before approving.`,
  );
  return { id: row.id, code: row.code, count: p.candidates.length };
}
const R_APPROVERS = () => SWEEP_APPROVE;
export async function list(actor: Actor) {
  read(actor);
  const rows = await prisma.b6InactiveSweep.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
  const who = await people(
    rows.flatMap((r) => [r.createdById, r.decidedById ?? ""]).filter(Boolean),
  );
  return {
    items: rows.map((r) => ({
      id: r.id,
      code: r.code,
      thresholdDays: r.thresholdDays,
      status: r.status,
      createdAt: r.createdAt,
      createdBy: nameOf(who, r.createdById),
      decidedBy: r.decidedById ? nameOf(who, r.decidedById) : null,
      decidedAt: r.decidedAt,
      executedAt: r.executedAt,
      disabledCount: r.disabledCount,
      candidates: r.candidates as {
        userId: string;
        email: string;
        role: string;
        lastSeen: string;
        daysIdle: number;
        neverSignedIn: boolean;
      }[],
      skipped: r.skipped as { email: string; reason: string }[],
    })),
    thresholds: R.THRESHOLDS,
    canWork: SWEEP_WORK.includes(actor.role as never),
    canApprove: SWEEP_APPROVE.includes(actor.role as never),
  };
}
export async function decide(actor: Actor, id: string, approve: boolean) {
  may(SWEEP_APPROVE, actor, "Only the Principal or Deputy Principal approves a sweep.");
  const s = await prisma.b6InactiveSweep.findUnique({ where: { id } });
  if (!s) fail(404, "That sweep does not exist.");
  const bad = R.decideProblem(s.status, s.createdById, actor.id);
  if (bad) fail(bad.startsWith("Someone") ? 403 : 409, bad);
  await prisma.b6InactiveSweep.update({
    where: { id },
    data: {
      status: approve ? "approved" : "cancelled",
      decidedById: actor.id,
      decidedAt: new Date(),
    },
  });
  await audit(
    actor,
    approve ? "INACTIVE_SWEEP_APPROVED" : "INACTIVE_SWEEP_CANCELLED",
    "B6InactiveSweep",
    id,
    { code: s.code },
  );
  return { ok: true };
}
export async function cancel(actor: Actor, id: string) {
  may(SWEEP_WORK, actor, "Only ICT staff cancel a sweep.");
  const s = await prisma.b6InactiveSweep.findUnique({ where: { id } });
  if (!s) fail(404, "That sweep does not exist.");
  if (!["proposed", "approved"].includes(s.status)) fail(409, `This sweep is already ${s.status}.`);
  await prisma.b6InactiveSweep.update({ where: { id }, data: { status: "cancelled" } });
  await audit(actor, "INACTIVE_SWEEP_CANCELLED", "B6InactiveSweep", id, { code: s.code });
  return { ok: true };
}
/** Disables each approved account only if it is STILL idle and not on hold; anyone who signed in since is skipped. */
export async function execute(actor: Actor, id: string) {
  may(SWEEP_WORK, actor, "Only ICT staff run a sweep.");
  const s = await prisma.b6InactiveSweep.findUnique({ where: { id } });
  if (!s) fail(404, "That sweep does not exist.");
  const bad = R.executeProblem(s.status, s.createdAt, new Date());
  if (bad) fail(409, bad);
  const list = s.candidates as { userId: string; email: string; role: string }[];
  const now = new Date();
  const skipped: { email: string; reason: string }[] = [];
  let n = 0;
  const h = await holds(list.map((c) => c.userId));
  for (const c of list) {
    const u = await prisma.user.findUnique({
      where: { id: c.userId },
      select: { id: true, isActive: true, lastLoginAt: true, createdAt: true, role: true },
    });
    if (!u || !u.isActive) {
      skipped.push({ email: c.email, reason: "Already disabled." });
      continue;
    }
    if (R.idleDays(u, now) < R.thresholdFor(u.role, s.thresholdDays)) {
      skipped.push({ email: c.email, reason: "Signed in since the list was made." });
      continue;
    }
    if (h.has(u.id)) {
      skipped.push({ email: c.email, reason: h.get(u.id)! });
      continue;
    }
    await prisma.user.update({
      where: { id: u.id },
      data: { isActive: false, sessionsValidFrom: now },
    });
    n++;
    await audit(actor, "INACTIVE_ACCOUNT_DISABLED", "User", u.id, { sweep: s.code, role: u.role });
  }
  await prisma.b6InactiveSweep.update({
    where: { id },
    data: {
      status: "executed",
      executedAt: now,
      disabledCount: n,
      skipped: [...(s.skipped as object[]), ...skipped] as never,
    },
  });
  return { disabled: n, skipped };
}
