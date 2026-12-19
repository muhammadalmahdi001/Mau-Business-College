// B6 ICT-017 patch tracker: what is out of date, how long each fix may wait by severity, who decided to accept a risk. Can import `npm audit --json`.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { ICT_READ, ICT_WORK } from "./b6-tls-service.js";
import { may, clean } from "./b6-util.js";
import * as R from "./b6-pat-rules.js";

const read = (a: Actor) =>
  may(ICT_READ, a, "The patch tracker is for ICT staff, senior staff and auditors.");
const work = (a: Actor) => may(ICT_WORK, a, "Only ICT staff change the patch tracker.");

export async function board(actor: Actor, status?: string) {
  read(actor);
  const now = new Date();
  const all = await prisma.b6Patch.findMany({ orderBy: [{ dueAt: "asc" }], take: 500 });
  const rows =
    status === "open"
      ? all.filter((p) => R.isOpen(p.status))
      : status
        ? all.filter((p) => p.status === status)
        : all;
  const who = await people(
    all.flatMap((p) => [p.ownerId ?? "", p.decidedById ?? ""]).filter(Boolean),
  );
  return {
    options: {
      severities: R.SEVERITIES,
      kinds: R.KINDS,
      statuses: R.STATUSES,
      maxAcceptDays: R.MAX_ACCEPT_DAYS,
    },
    canWork: ICT_WORK.includes(actor.role as never),
    bySeverity: R.tallyBy(all, now),
    items: rows.map((p) => ({
      id: p.id,
      component: p.component,
      kind: p.kind,
      installed: p.installed,
      fixedIn: p.fixedIn,
      severity: p.severity,
      advisory: p.advisory,
      found: p.found,
      dueAt: p.dueAt,
      status: p.status,
      owner: p.ownerId ? nameOf(who, p.ownerId) : null,
      note: p.note,
      appliedAt: p.appliedAt,
      decidedBy: p.decidedById ? nameOf(who, p.decidedById) : null,
      ...R.clock(p.status, p.dueAt, now),
    })),
  };
}
export async function add(actor: Actor, i: R.NewPatch & { ownerId?: string | null }) {
  work(actor);
  const bad = R.problem(i);
  if (bad) fail(400, bad);
  const dup = await prisma.b6Patch.findFirst({
    where: {
      component: i.component.trim(),
      installed: i.installed.trim(),
      status: { in: ["open", "scheduled"] },
    },
  });
  if (dup) fail(409, "That component and version is already being tracked.");
  const now = new Date();
  const p = await prisma.b6Patch.create({
    data: {
      component: i.component.trim(),
      kind: i.kind,
      installed: i.installed.trim(),
      fixedIn: i.fixedIn?.trim() || null,
      severity: i.severity,
      advisory: i.advisory?.trim() || null,
      found: now,
      dueAt: R.dueFor(now, i.severity),
      ownerId: i.ownerId ?? actor.id,
    },
  });
  await audit(actor, "PATCH_TRACKED", "B6Patch", p.id, {
    component: p.component,
    severity: p.severity,
  });
  if (i.severity === "critical") {
    const to = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", ...ICT_WORK] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      to.map((u) => u.id),
      `Critical patch: ${p.component}`,
      `Fix within ${R.slaDays("critical")} days.`,
    );
  }
  return { id: p.id, dueAt: p.dueAt };
}
export async function importAudit(actor: Actor, text: string) {
  work(actor);
  if (text.length > 2_000_000) fail(413, "That file is too large.");
  const found = R.parseNpmAudit(text);
  if (!found.length) fail(400, "No findings were read. Paste the output of `npm audit --json`.");
  let added = 0,
    skipped = 0;
  const now = new Date();
  for (const f of found) {
    const dup = await prisma.b6Patch.findFirst({
      where: {
        component: f.component,
        installed: f.installed,
        status: { in: ["open", "scheduled", "accepted_risk"] },
      },
    });
    if (dup) {
      skipped++;
      continue;
    }
    await prisma.b6Patch.create({
      data: {
        component: f.component,
        kind: "npm",
        installed: f.installed,
        fixedIn: f.fixedIn,
        severity: f.severity,
        advisory: f.advisory,
        found: now,
        dueAt: R.dueFor(now, f.severity),
        ownerId: actor.id,
      },
    });
    added++;
  }
  await audit(actor, "PATCH_AUDIT_IMPORTED", "B6Patch", actor.id, { added, skipped });
  return { added, skipped, read: found.length };
}
export async function decide(
  actor: Actor,
  id: string,
  status: string,
  note: string,
  until?: Date | null,
) {
  work(actor);
  const p = await prisma.b6Patch.findUnique({ where: { id } });
  if (!p) fail(404, "That patch does not exist.");
  if (!R.isOpen(p.status)) fail(409, `This item is already ${p.status.replace("_", " ")}.`);
  const bad = R.decisionProblem(status, note, p.severity, actor.role);
  if (bad) fail(bad.includes("Principal") ? 403 : 400, bad);
  const now = new Date();
  let dueAt = p.dueAt;
  if (status === "accepted_risk") {
    if (!until) fail(400, "Say until when the risk is accepted.");
    const d = Math.ceil((until.getTime() - now.getTime()) / 86_400_000);
    if (d < 1 || d > R.MAX_ACCEPT_DAYS)
      fail(400, `Accept a risk for 1 to ${R.MAX_ACCEPT_DAYS} days only, then look at it again.`);
    dueAt = until;
  }
  await prisma.b6Patch.update({
    where: { id },
    data: {
      status,
      note: clean(note),
      decidedById: actor.id,
      dueAt,
      ...(status === "applied" ? { appliedAt: now } : {}),
    },
  });
  await audit(actor, `PATCH_${status.toUpperCase()}`, "B6Patch", id, {
    component: p.component,
    severity: p.severity,
    note: clean(note),
  });
  return { status };
}
/** Sends one reminder per owner for overdue or due-soon items. */
export async function remind(actor: Actor) {
  work(actor);
  const now = new Date();
  const open = await prisma.b6Patch.findMany({
    where: {
      status: { in: ["open", "scheduled"] },
      dueAt: { lt: new Date(now.getTime() + 3 * 86_400_000) },
    },
  });
  const by = new Map<string, typeof open>();
  for (const p of open)
    by.set(p.ownerId ?? actor.id, [...(by.get(p.ownerId ?? actor.id) ?? []), p]);
  for (const [o, ps] of by)
    await notify(
      [o],
      "Patches due",
      ps
        .map((p) => `${p.component} (${p.severity}, ${p.dueAt < now ? "overdue" : "due soon"})`)
        .join("; "),
    );
  await audit(actor, "PATCH_REMINDERS", "B6Patch", actor.id, { items: open.length });
  return { reminded: by.size, items: open.length };
}
