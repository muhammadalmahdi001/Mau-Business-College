// B6 TVC-029 ODeL technology-service incident log with response clocks, learner impact, assessment impact and monthly availability.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may, nextCode, clean, DAY } from "./b6-util.js";
import * as R from "./b6-ode-rules.js";

export const ODE_WORK = ["ICT_ADMIN", "QA_OFFICER", "SUPER_ADMIN"] as const;
export const ODE_READ = [
  ...ODE_WORK,
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "AUDITOR",
  "TRAINER",
] as const;
const read = (a: Actor) =>
  may(ODE_READ, a, "The ODeL incident log is for ICT, quality and senior staff.");
const work = (a: Actor) => may(ODE_WORK, a, "Only ICT or quality staff record incidents.");

export async function board(actor: Actor) {
  read(actor);
  const now = new Date();
  const rows = await prisma.b6OdelIncident.findMany({ orderBy: { startedAt: "desc" }, take: 300 });
  const who = await people(rows.map((r) => r.reportedById));
  const items = rows.map((r) => {
    const s = R.sla(r.severity, r.startedAt, r.resolvedAt, now);
    return {
      id: r.id,
      code: r.code,
      service: r.service,
      serviceLabel: R.SERVICES.find((x) => x.id === r.service)?.label ?? r.service,
      severity: r.severity,
      startedAt: r.startedAt,
      resolvedAt: r.resolvedAt,
      impact: r.impact,
      learnersAffected: r.learnersAffected,
      assessmentAffected: r.assessmentAffected,
      rootCause: r.rootCause,
      mitigation: r.mitigation,
      status: r.status,
      state: R.stateOf(r.status, r.severity, r.startedAt, r.resolvedAt, now),
      reportedBy: nameOf(who, r.reportedById),
      hours: s.hours,
      limitHours: s.limit,
      breached: s.breached,
      hoursLeft: s.left,
    };
  });
  const to = now,
    from = new Date(now.getTime() - 30 * DAY);
  const avail = R.SERVICES.map((s) => ({
    service: s.id,
    label: s.label,
    pct: R.availability(rows, from, to, s.id, now),
    incidents: rows.filter((r) => r.service === s.id && r.startedAt >= from).length,
  }));
  return {
    items,
    availability: avail,
    target: R.TARGET_AVAILABILITY,
    services: R.SERVICES,
    severities: R.SEVERITIES,
    canWork: ODE_WORK.includes(actor.role as never),
    tally: {
      open: items.filter((i) => i.status !== "resolved").length,
      breached: items.filter((i) => i.status !== "resolved" && i.breached).length,
      learners30: rows
        .filter((r) => r.startedAt >= from)
        .reduce((a, r) => a + r.learnersAffected, 0),
      assessments30: rows.filter((r) => r.startedAt >= from && r.assessmentAffected).length,
    },
  };
}
export async function open(
  actor: Actor,
  i: {
    service: string;
    severity: string;
    startedAt: Date;
    impact: string;
    learnersAffected: number;
    assessmentAffected: boolean;
  },
) {
  work(actor);
  const d = { ...i, impact: clean(i.impact) };
  const bad = R.openProblem(d, new Date());
  if (bad) fail(400, bad);
  const dup = await prisma.b6OdelIncident.findFirst({
    where: { service: i.service, status: { not: "resolved" } },
  });
  if (dup) fail(409, `${dup.code} is already open for this service. Update it instead.`);
  const r = await prisma.b6OdelIncident.create({
    data: {
      code: await nextCode("b6OdelIncident", "ODL"),
      service: i.service,
      severity: i.severity,
      startedAt: i.startedAt,
      impact: d.impact,
      learnersAffected: i.learnersAffected,
      assessmentAffected: i.assessmentAffected,
      reportedById: actor.id,
    },
  });
  await audit(actor, "ODEL_INCIDENT_OPENED", "B6OdelIncident", r.id, {
    code: r.code,
    service: i.service,
    severity: i.severity,
  });
  const roles = [
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    ...(i.assessmentAffected ? ["EXAMINATION_OFFICER"] : []),
    ...(i.severity === "critical" ? ["QA_OFFICER"] : []),
  ];
  const to = await prisma.user.findMany({
    where: { role: { in: roles as never[] }, isActive: true },
    select: { id: true },
  });
  await notify(
    to.map((u) => u.id),
    `${i.severity === "critical" ? "Critical" : "Service"} incident: ${R.SERVICES.find((s) => s.id === i.service)?.label}`,
    `${d.impact} Learners affected: ${i.learnersAffected}.${i.assessmentAffected ? " An assessment is affected." : ""}`,
  );
  return { id: r.id, code: r.code };
}
export async function update(
  actor: Actor,
  id: string,
  i: { severity?: string; learnersAffected?: number; assessmentAffected?: boolean; note: string },
) {
  work(actor);
  const r = await prisma.b6OdelIncident.findUnique({ where: { id } });
  if (!r) fail(404, "That incident does not exist.");
  if (r.status === "resolved") fail(409, "A resolved incident cannot be changed.");
  if (clean(i.note).length < 10) fail(400, "Say what changed (10 characters or more).");
  if (i.severity && !R.SEVERITIES.some((s) => s.id === i.severity)) fail(400, "Choose a severity.");
  if (
    i.learnersAffected !== undefined &&
    (!Number.isInteger(i.learnersAffected) || i.learnersAffected < r.learnersAffected)
  )
    fail(400, "The number of learners affected can only go up while the incident is open.");
  await prisma.b6OdelIncident.update({
    where: { id },
    data: {
      ...(i.severity ? { severity: i.severity } : {}),
      ...(i.learnersAffected !== undefined ? { learnersAffected: i.learnersAffected } : {}),
      ...(i.assessmentAffected !== undefined
        ? { assessmentAffected: i.assessmentAffected || r.assessmentAffected }
        : {}),
    },
  });
  await audit(actor, "ODEL_INCIDENT_UPDATED", "B6OdelIncident", id, {
    code: r.code,
    severity: i.severity,
    note: clean(i.note),
  });
  if (i.severity && i.severity !== r.severity) {
    const to = await prisma.user.findMany({
      where: { role: { in: ["PRINCIPAL", "DEPUTY_PRINCIPAL"] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      to.map((u) => u.id),
      `Incident ${r.code} is now ${i.severity}`,
      clean(i.note),
    );
  }
  return { ok: true };
}
export async function mitigate(actor: Actor, id: string, note: string) {
  work(actor);
  const r = await prisma.b6OdelIncident.findUnique({ where: { id } });
  if (!r) fail(404, "That incident does not exist.");
  if (r.status !== "open") fail(409, `This incident is ${r.status}.`);
  const bad = R.mitigateProblem(note);
  if (bad) fail(400, bad);
  await prisma.b6OdelIncident.update({
    where: { id },
    data: { status: "mitigated", mitigation: clean(note) },
  });
  await audit(actor, "ODEL_INCIDENT_MITIGATED", "B6OdelIncident", id, { code: r.code });
  return { ok: true };
}
export async function resolve(
  actor: Actor,
  id: string,
  i: { resolvedAt: Date; rootCause: string; mitigation: string; assessmentNote?: string },
) {
  work(actor);
  const r = await prisma.b6OdelIncident.findUnique({ where: { id } });
  if (!r) fail(404, "That incident does not exist.");
  const bad = R.resolveProblem({
    status: r.status,
    severity: r.severity,
    startedAt: r.startedAt,
    resolvedAt: i.resolvedAt,
    rootCause: i.rootCause,
    mitigation: i.mitigation || r.mitigation || "",
    assessmentAffected: r.assessmentAffected,
    assessmentNote: i.assessmentNote ?? "",
  });
  if (bad) fail(400, bad);
  const s = R.sla(r.severity, r.startedAt, i.resolvedAt, new Date());
  await prisma.b6OdelIncident.update({
    where: { id },
    data: {
      status: "resolved",
      resolvedAt: i.resolvedAt,
      rootCause: clean(i.rootCause) || null,
      mitigation:
        clean(i.mitigation || r.mitigation || "") +
        (i.assessmentNote ? ` | Learners: ${clean(i.assessmentNote)}` : ""),
    },
  });
  await audit(actor, "ODEL_INCIDENT_RESOLVED", "B6OdelIncident", id, {
    code: r.code,
    hours: s.hours,
    breached: s.breached,
  });
  if (s.breached) {
    const q = await prisma.user.findMany({
      where: { role: { in: ["QA_OFFICER", "PRINCIPAL"] as never[] }, isActive: true },
      select: { id: true },
    });
    await notify(
      q.map((u) => u.id),
      `Incident ${r.code} exceeded its target`,
      `Took ${s.hours} hours against a ${s.limit}-hour target.`,
    );
  }
  return { hours: s.hours, breached: s.breached };
}
/** Text for the TVETS 05:2023 ODeL evidence file: every incident in the window with its clock and impact. */
export async function evidence(actor: Actor, from: Date, to: Date) {
  read(actor);
  if (to.getTime() <= from.getTime()) fail(400, "The end date must be after the start date.");
  if (to.getTime() - from.getTime() > 400 * DAY) fail(400, "Choose a period of 400 days or less.");
  const rows = await prisma.b6OdelIncident.findMany({
    where: { startedAt: { gte: from, lte: to } },
    orderBy: { startedAt: "asc" },
  });
  const now = new Date();
  await audit(actor, "ODEL_EVIDENCE_EXPORTED", "B6OdelIncident", actor.id, {
    from: from.toISOString(),
    to: to.toISOString(),
    n: rows.length,
  });
  const head = `ODeL technology-service incidents, ${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}`;
  const avail = R.SERVICES.map(
    (s) => `${s.label}: ${R.availability(rows, from, to, s.id, now)}% available`,
  );
  const lines = rows.map((r) => {
    const s = R.sla(r.severity, r.startedAt, r.resolvedAt, now);
    return `${r.code} | ${r.service} | ${r.severity} | ${r.startedAt.toISOString()} | ${r.resolvedAt?.toISOString() ?? "open"} | ${s.hours}h of ${s.limit}h | learners ${r.learnersAffected} | assessment ${r.assessmentAffected ? "yes" : "no"} | cause: ${r.rootCause ?? "-"} | fix: ${r.mitigation ?? "-"}`;
  });
  return [head, "", ...avail, "", `Incidents: ${rows.length}`, ...lines, ""].join("\n");
}
