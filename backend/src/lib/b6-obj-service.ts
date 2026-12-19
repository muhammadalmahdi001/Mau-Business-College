// B6 QMS-002 quality objectives: owners record measured readings, the system works out progress against the calendar, QA approves and closes.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean } from "./b6-util.js";
import * as R from "./b6-obj-rules.js";

export const QMS_WORK = ["QA_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const QMS_READ = [
  ...QMS_WORK,
  "AUDITOR",
  "REGISTRAR",
  "DEPARTMENT_HEAD",
  "TRAINER",
  "ICT_ADMIN",
  "ADMISSIONS_OFFICER",
  "LIBRARIAN",
  "EXAMINATION_OFFICER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "HR_OFFICER",
  "FINANCE_OFFICER",
] as const;
const read = (a: Actor) => may(QMS_READ, a, "Quality objectives are visible to staff.");
const manages = (a: Actor) => QMS_WORK.includes(a.role as never);

export async function board(actor: Actor, area?: string) {
  read(actor);
  const now = new Date();
  const [objs, reads] = await Promise.all([
    prisma.b6QualityObjective.findMany({
      where: area ? { area } : {},
      orderBy: [{ status: "asc" }, { endsAt: "asc" }],
      take: 200,
    }),
    prisma.b6ObjectiveReading.findMany({ orderBy: { asAt: "asc" }, take: 3000 }),
  ]);
  const who = await people(
    [...objs.map((o) => o.ownerId), ...objs.map((o) => o.approvedById ?? "")].filter(Boolean),
  );
  const items = objs.map((o) => {
    const rs = reads.filter((r) => r.objectiveId === o.id);
    const last = rs[rs.length - 1] ?? null;
    const p = R.progress(
      o.baseline,
      o.target,
      o.direction,
      rs.map((r) => ({ value: r.value, asAt: r.asAt })),
    );
    const el = R.elapsed(o.startsAt, o.endsAt, now);
    const reached = !!last && R.met(o.target, o.direction, last.value);
    const next = R.nextReview(last?.asAt ?? null, o.startsAt, o.reviewEvery);
    return {
      id: o.id,
      code: o.code,
      title: o.title,
      area: o.area,
      areaLabel: R.AREAS.find((a) => a.id === o.area)?.label ?? o.area,
      statement: o.statement,
      measure: o.measure,
      unit: o.unit,
      baseline: o.baseline,
      target: o.target,
      direction: o.direction,
      reviewEvery: o.reviewEvery,
      status: o.status,
      owner: nameOf(who, o.ownerId),
      ownerId: o.ownerId,
      approved: !!o.approvedById,
      approvedBy: o.approvedById ? nameOf(who, o.approvedById) : null,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      latest: last ? { value: last.value, asAt: last.asAt, source: last.source } : null,
      progress: p,
      elapsed: Math.round(el),
      reached,
      rag: R.rag(p, el, o.status === "achieved"),
      trend: R.trend(rs.map((r) => ({ value: r.value, asAt: r.asAt }))),
      nextReview: next,
      review: o.status === "active" ? R.reviewState(next, now) : "closed",
      series: rs.slice(-12).map((r) => ({ at: r.asAt, value: r.value })),
      mine: o.ownerId === actor.id,
    };
  });
  return {
    items,
    areas: R.AREAS,
    cadences: R.CADENCES,
    units: R.UNITS,
    canManage: manages(actor),
    tally: {
      active: items.filter((i) => i.status === "active").length,
      red: items.filter((i) => i.status === "active" && i.rag === "red").length,
      reviewsDue: items.filter((i) => i.review === "overdue").length,
      unapproved: items.filter((i) => i.status === "active" && !i.approved).length,
      achieved: items.filter((i) => i.status === "achieved").length,
    },
  };
}
export async function owners(actor: Actor) {
  read(actor);
  const u = await prisma.user.findMany({
    where: { isActive: true, role: { in: [...QMS_READ] as never[] } },
    select: { id: true, role: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .map((x) => ({ id: x.id, label: nameOf(who, x.id), role: x.role }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
export async function create(actor: Actor, i: R.Draft & { ownerId: string }) {
  may(QMS_WORK, actor, "Only the QA Officer or senior staff set objectives.");
  const d = {
    ...i,
    title: clean(i.title),
    statement: clean(i.statement),
    measure: clean(i.measure),
  };
  const bad = R.problem(d, new Date());
  if (bad) fail(400, bad);
  const owner = await prisma.user.findUnique({
    where: { id: i.ownerId },
    select: { id: true, isActive: true, role: true },
  });
  if (!owner || !owner.isActive) fail(400, "Choose an active member of staff as owner.");
  const dup = await prisma.b6QualityObjective.findFirst({
    where: { title: { equals: d.title, mode: "insensitive" }, status: "active" },
  });
  if (dup) fail(409, `${dup.code} already has that title.`);
  const o = await prisma.b6QualityObjective.create({
    data: {
      code: await nextCode("b6QualityObjective", "QO"),
      title: d.title,
      area: d.area,
      statement: d.statement,
      measure: d.measure,
      unit: d.unit,
      baseline: d.baseline,
      target: d.target,
      direction: d.direction,
      ownerId: i.ownerId,
      reviewEvery: d.reviewEvery,
      startsAt: d.startsAt,
      endsAt: d.endsAt,
    },
  });
  await audit(actor, "OBJECTIVE_CREATED", "B6QualityObjective", o.id, {
    code: o.code,
    area: o.area,
  });
  if (i.ownerId !== actor.id)
    await notify(
      [i.ownerId],
      `You own quality objective ${o.code}`,
      `${o.title}. Record a reading ${d.reviewEvery === "monthly" ? "every month" : d.reviewEvery === "quarterly" ? "every quarter" : "every year"}.`,
    );
  return { id: o.id, code: o.code };
}
export async function approve(actor: Actor, id: string) {
  const o = await prisma.b6QualityObjective.findUnique({ where: { id } });
  if (!o) fail(404, "That objective does not exist.");
  const bad = R.approvalProblem(o.ownerId, actor.id, actor.role);
  if (bad) fail(403, bad);
  if (o.approvedById) fail(409, "Already approved.");
  if (o.status !== "active") fail(409, `This objective is ${o.status}.`);
  await prisma.b6QualityObjective.update({ where: { id }, data: { approvedById: actor.id } });
  await audit(actor, "OBJECTIVE_APPROVED", "B6QualityObjective", id, { code: o.code });
  await notify([o.ownerId], `Objective approved: ${o.code}`, o.title);
  return { ok: true };
}
export async function reading(
  actor: Actor,
  id: string,
  i: { value: number; asAt: Date; source: string; note?: string | null },
) {
  read(actor);
  const o = await prisma.b6QualityObjective.findUnique({ where: { id } });
  if (!o) fail(404, "That objective does not exist.");
  if (o.ownerId !== actor.id && !manages(actor))
    fail(403, "Only the owner or the QA Officer records readings.");
  if (o.status !== "active") fail(409, `This objective is ${o.status}.`);
  if (!o.approvedById)
    fail(409, "Wait for the objective to be approved before recording readings.");
  const ex = await prisma.b6ObjectiveReading.findMany({
    where: { objectiveId: id },
    select: { asAt: true },
  });
  const bad = R.readingProblem(
    i,
    { startsAt: o.startsAt, unit: o.unit },
    ex.map((e) => e.asAt),
    new Date(),
  );
  if (bad) fail(400, bad);
  const r = await prisma.b6ObjectiveReading.create({
    data: {
      objectiveId: id,
      value: i.value,
      asAt: i.asAt,
      source: clean(i.source),
      note: i.note ? clean(i.note) : null,
      recordedById: actor.id,
    },
  });
  await audit(actor, "OBJECTIVE_READING", "B6ObjectiveReading", r.id, {
    code: o.code,
    value: i.value,
  });
  const reached = R.met(o.target, o.direction, i.value);
  if (reached) {
    const q = await prisma.user.findMany({
      where: { role: { in: ["QA_OFFICER"] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      [o.ownerId, ...q.map((x) => x.id)],
      `Target reached: ${o.code}`,
      `${o.title}. Confirm it as achieved.`,
    );
  }
  return { id: r.id, reached };
}
export async function close(
  actor: Actor,
  id: string,
  outcome: "achieved" | "dropped",
  note: string,
) {
  may(QMS_WORK, actor, "Only the QA Officer or senior staff close an objective.");
  const o = await prisma.b6QualityObjective.findUnique({ where: { id } });
  if (!o) fail(404, "That objective does not exist.");
  const last = await prisma.b6ObjectiveReading.findFirst({
    where: { objectiveId: id },
    orderBy: { asAt: "desc" },
  });
  const bad = R.closeProblem(
    o.status,
    outcome,
    note,
    !!last && R.met(o.target, o.direction, last.value),
  );
  if (bad) fail(409, bad);
  await prisma.b6QualityObjective.update({ where: { id }, data: { status: outcome } });
  await audit(actor, `OBJECTIVE_${outcome.toUpperCase()}`, "B6QualityObjective", id, {
    code: o.code,
    note: clean(note),
  });
  await notify([o.ownerId], `Objective ${outcome}: ${o.code}`, clean(note));
  return { status: outcome };
}
export async function remindOverdue(actor: Actor) {
  may(QMS_WORK, actor, "Only the QA Officer or senior staff send reminders.");
  const now = new Date();
  const objs = await prisma.b6QualityObjective.findMany({
    where: { status: "active", approvedById: { not: null } },
  });
  let n = 0;
  for (const o of objs) {
    const last = await prisma.b6ObjectiveReading.findFirst({
      where: { objectiveId: o.id },
      orderBy: { asAt: "desc" },
    });
    if (
      R.reviewState(R.nextReview(last?.asAt ?? null, o.startsAt, o.reviewEvery), now) === "overdue"
    ) {
      await notify([o.ownerId], `Reading overdue: ${o.code}`, `${o.title} has no recent reading.`);
      n++;
    }
  }
  await audit(actor, "OBJECTIVE_REMINDERS", "B6QualityObjective", actor.id, { n });
  return { reminded: n };
}
