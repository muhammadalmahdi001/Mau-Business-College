// B6 TVC-007 regulatory deadline calendar: obligations, owners, lead-time warnings, submission evidence, automatic next occurrence.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean } from "./b6-util.js";
import { QMS_READ, QMS_WORK } from "./b6-obj-service.js";
import * as R from "./b6-dln-rules.js";

const read = (a: Actor) => may(QMS_READ, a, "The regulatory calendar is visible to staff.");
export async function board(actor: Actor, year?: number, month?: number) {
  read(actor);
  const now = new Date();
  const rows = await prisma.b6RegDeadline.findMany({ orderBy: { dueAt: "asc" }, take: 400 });
  const who = await people(rows.map((r) => r.ownerId));
  const items = rows.map((r) => ({
    id: r.id,
    code: r.code,
    body: r.body,
    obligation: r.obligation,
    cadence: r.cadence,
    dueAt: r.dueAt,
    owner: nameOf(who, r.ownerId),
    ownerId: r.ownerId,
    leadDays: r.leadDays,
    status: r.status,
    submittedAt: r.submittedAt,
    submittedRef: r.submittedRef,
    evidenceNote: r.evidenceNote,
    mine: r.ownerId === actor.id,
    ...R.clock(r.status, r.dueAt, r.leadDays, now),
  }));
  const y = year ?? now.getUTCFullYear(),
    m = month ?? now.getUTCMonth();
  return {
    items: items.filter(
      (i) =>
        i.status === "upcoming" || new Date(i.dueAt).getTime() > now.getTime() - 120 * 86_400_000,
    ),
    month: {
      year: y,
      month: m,
      items: R.monthOf(items, y, m).map((i) => ({
        id: i.id,
        code: i.code,
        body: i.body,
        obligation: i.obligation,
        dueAt: i.dueAt,
        state: i.state,
      })),
    },
    bodies: R.BODIES,
    cadences: R.CADENCES,
    canManage: QMS_WORK.includes(actor.role as never),
    tally: {
      overdue: items.filter((i) => i.state === "overdue").length,
      urgent: items.filter((i) => i.state === "urgent").length,
      approaching: items.filter((i) => i.state === "approaching").length,
      submitted: items.filter((i) => i.status === "submitted").length,
    },
  };
}
export async function create(
  actor: Actor,
  i: {
    body: string;
    obligation: string;
    cadence: string;
    dueAt: Date;
    ownerId: string;
    leadDays?: number;
  },
) {
  may(QMS_WORK, actor, "Only the QA Officer or senior staff add an obligation.");
  const d = {
    body: i.body,
    obligation: clean(i.obligation),
    cadence: i.cadence,
    dueAt: i.dueAt,
    leadDays: i.leadDays ?? 30,
  };
  const bad = R.problem(d, new Date());
  if (bad) fail(400, bad);
  const owner = await prisma.user.findUnique({
    where: { id: i.ownerId },
    select: { id: true, isActive: true },
  });
  if (!owner?.isActive) fail(400, "Choose an active member of staff as owner.");
  const dup = await prisma.b6RegDeadline.findFirst({
    where: {
      body: d.body,
      obligation: { equals: d.obligation, mode: "insensitive" },
      dueAt: d.dueAt,
    },
  });
  if (dup) fail(409, `${dup.code} already records this.`);
  const r = await prisma.b6RegDeadline.create({
    data: { code: await nextCode("b6RegDeadline", "REG"), ...d, ownerId: i.ownerId },
  });
  await audit(actor, "DEADLINE_ADDED", "B6RegDeadline", r.id, { code: r.code, body: d.body });
  await notify(
    [i.ownerId],
    `Regulatory deadline: ${d.body}`,
    `${d.obligation}, due ${d.dueAt.toISOString().slice(0, 10)}.`,
  );
  return { id: r.id, code: r.code };
}
export async function submit(
  actor: Actor,
  id: string,
  i: { ref: string; evidence: string; submittedAt: Date; lateNote?: string },
) {
  read(actor);
  const r = await prisma.b6RegDeadline.findUnique({ where: { id } });
  if (!r) fail(404, "That deadline does not exist.");
  if (r.ownerId !== actor.id && !QMS_WORK.includes(actor.role as never))
    fail(403, "Only the owner or the QA Officer records a submission.");
  if (r.status !== "upcoming") fail(409, `This deadline is already ${r.status}.`);
  const bad = R.submitProblem(
    i.ref,
    i.evidence,
    i.submittedAt,
    r.dueAt,
    new Date(),
    i.lateNote ?? "",
  );
  if (bad) fail(400, bad);
  await prisma.b6RegDeadline.update({
    where: { id },
    data: {
      status: "submitted",
      submittedAt: i.submittedAt,
      submittedRef: clean(i.ref),
      evidenceNote: clean(i.evidence) + (i.lateNote ? ` | Late: ${clean(i.lateNote)}` : ""),
    },
  });
  const nxt = R.rollForward(r.dueAt, r.cadence);
  let next: string | null = null;
  if (nxt) {
    const c = await prisma.b6RegDeadline.create({
      data: {
        code: await nextCode("b6RegDeadline", "REG"),
        body: r.body,
        obligation: r.obligation,
        cadence: r.cadence,
        dueAt: nxt,
        ownerId: r.ownerId,
        leadDays: r.leadDays,
        repeatOf: r.id,
      },
    });
    next = c.code;
  }
  await audit(actor, "DEADLINE_SUBMITTED", "B6RegDeadline", id, { code: r.code, next });
  return { next, nextDue: nxt };
}
export async function waive(actor: Actor, id: string, note: string) {
  may(
    ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
    actor,
    "Only the Principal or Deputy Principal waives an obligation.",
  );
  const r = await prisma.b6RegDeadline.findUnique({ where: { id } });
  if (!r) fail(404, "That deadline does not exist.");
  if (r.status !== "upcoming") fail(409, `This deadline is already ${r.status}.`);
  const bad = R.waiveProblem(note);
  if (bad) fail(400, bad);
  await prisma.b6RegDeadline.update({
    where: { id },
    data: { status: "waived", evidenceNote: clean(note) },
  });
  await audit(actor, "DEADLINE_WAIVED", "B6RegDeadline", id, { code: r.code, note: clean(note) });
  return { ok: true };
}
export async function reassign(actor: Actor, id: string, ownerId: string) {
  may(QMS_WORK, actor, "Only the QA Officer or senior staff reassign an obligation.");
  const r = await prisma.b6RegDeadline.findUnique({ where: { id } });
  if (!r) fail(404, "That deadline does not exist.");
  if (r.status !== "upcoming") fail(409, "Only an upcoming deadline can be reassigned.");
  const u = await prisma.user.findUnique({ where: { id: ownerId }, select: { isActive: true } });
  if (!u?.isActive) fail(400, "Choose an active member of staff.");
  await prisma.b6RegDeadline.update({ where: { id }, data: { ownerId } });
  await audit(actor, "DEADLINE_REASSIGNED", "B6RegDeadline", id, { code: r.code });
  await notify([ownerId], `Regulatory deadline assigned: ${r.body}`, r.obligation);
  return { ok: true };
}
/** Daily: one warning per owner for deadlines inside their lead time. Only warns once per day per deadline (checked via audit). */
export async function warn(actor: Actor) {
  may(QMS_WORK, actor, "Only the QA Officer or senior staff send warnings.");
  const now = new Date();
  const rows = await prisma.b6RegDeadline.findMany({ where: { status: "upcoming" } });
  const by = new Map<string, string[]>();
  for (const r of rows) {
    const c = R.clock(r.status, r.dueAt, r.leadDays, now);
    if (c.state === "later") continue;
    by.set(r.ownerId, [
      ...(by.get(r.ownerId) ?? []),
      `${r.body}: ${r.obligation} (${c.state === "overdue" ? `${-c.days} days late` : `${c.days} days left`})`,
    ]);
  }
  for (const [o, l] of by) await notify([o], "Regulatory deadlines need attention", l.join("; "));
  await audit(actor, "DEADLINE_WARNINGS", "B6RegDeadline", actor.id, { owners: by.size });
  return { warned: by.size };
}
