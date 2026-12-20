import { conflict, forbidden, invalid } from "../../core/service";
import {
  addDays,
  clampInt,
  daysBetween,
  isoDay,
  lastWeeks,
  pct,
  requireRole,
  round1,
  sum,
  weekStart,
  clock,
  type Ctx,
} from "../dash-kit";
import {
  F4B,
  TASK_TYPES,
  calc,
  dateOf,
  need,
  nextId,
  num,
  str,
  svc,
  type LogDoc,
  type PlacementDoc,
  type WorkTaskDoc,
} from "./store";

/* ------------------------------------------------------------------------------------------------
 * Learner workplace screens: the placement, the logbook, the tasks done at work and completion.
 * Rules come from POE-WORK-003 (period), 006 (logbook), 011 (tasks) and 018 (completion).
 * ---------------------------------------------------------------------------------------------- */

const mine = <T extends { learnerId: string }>(c: Ctx, collection: string): T[] =>
  c.app.store.list<T>(collection, (d) => d.learnerId === c.actor.id).map((x) => x.doc);

export const placementOf = (c: Ctx, learnerId = c.actor.id): PlacementDoc | null =>
  c.app.store.get<PlacementDoc>(F4B.placement, learnerId) ?? null;

export const logsOf = (c: Ctx, learnerId = c.actor.id): LogDoc[] =>
  c.app.store
    .list<LogDoc>(F4B.log, (d) => d.learnerId === learnerId)
    .map((x) => x.doc)
    .sort((a, b) => a.date.localeCompare(b.date));

export const tasksOf = (c: Ctx, learnerId = c.actor.id): WorkTaskDoc[] =>
  c.app.store
    .list<WorkTaskDoc>(F4B.task, (d) => d.learnerId === learnerId)
    .map((x) => x.doc)
    .sort((a, b) => a.completedOn.localeCompare(b.completedOn));

/** Everything the screens derive from one placement. Used by the learner views and by the supervisor and coordinator views. */
export async function workplaceFacts(c: Ctx, learnerId: string) {
  const placement = placementOf(c, learnerId);
  if (!placement) return null;
  const today = isoDay(clock(c));
  const logs = logsOf(c, learnerId);
  const tasks = tasksOf(c, learnerId);
  const logbook = await calc(c, "POE-WORK-006", {
    entries: logs.map((l) => ({
      date: l.date,
      hours: l.hours,
      taskCodes: l.taskCodes,
      supervisorSignedOn: l.signedOn,
    })),
    asOf: today,
    maxHoursPerDay: placement.maxHoursPerDay,
    maxHoursPerWeek: placement.maxHoursPerWeek,
    signWithinDays: 7,
  });
  const completion = await calc(c, "POE-WORK-018", {
    placement: {
      start: placement.start,
      end: placement.end,
      requiredHours: placement.requiredHours,
      requiredTaskTypes: placement.requiredTaskTypes,
    },
    logs: logs.map((l) => ({
      date: l.date,
      hours: l.hours,
      supervisorSigned: !!l.signedOn,
      taskTypes: l.taskCodes,
    })),
    supervisorFinalReportReceived: !!placement.finalReportOn,
    learnerReflectionSubmitted: !!placement.reflectionOn,
    visits: placement.visits.length,
    minVisits: placement.minVisits,
  });
  const required = placement.requiredTaskTypes.map((code) => ({
    code,
    label: code,
    minTimes: 2,
    criterionIds: [] as string[],
  }));
  const taskStatus = await calc(c, "POE-WORK-011", {
    required,
    completed: tasks.map((t) => ({
      code: t.code,
      completedOn: t.completedOn,
      supervisorConfirmed: !!t.confirmedOn,
      evidenceIds: t.evidenceIds,
    })),
  });
  return { placement, today, logs, tasks, logbook, completion, taskStatus };
}

const phase = (p: PlacementDoc, today: string): "planned" | "active" | "ended" =>
  today < p.start ? "planned" : today > p.end ? "ended" : "active";

export async function overview(c: Ctx) {
  requireRole(c, "student");
  const f = await workplaceFacts(c, c.actor.id);
  if (!f) return { placement: null, taskTypes: TASK_TYPES };
  const { placement: p, today, logs, logbook, completion, taskStatus } = f;
  const total = Math.max(1, daysBetween(p.start, p.end) + 1);
  const elapsed = Math.min(total, Math.max(0, daysBetween(p.start, today) + 1));
  const weeks = lastWeeks(today, 8).map((w) => {
    const row = logbook.weeks.find((x: any) => x.weekStart === w);
    return { weekStart: w, hours: row?.hours ?? 0, entries: row?.entries ?? 0 };
  });
  const unsigned = logs.filter((l) => !l.signedOn);
  return {
    placement: {
      employer: p.employer,
      supervisorName: p.supervisorName,
      start: p.start,
      end: p.end,
      phase: phase(p, today),
      dayNumber: elapsed,
      totalDays: total,
      daysLeft: Math.max(0, daysBetween(today, p.end)),
    },
    hours: {
      required: p.requiredHours,
      logged: logbook.totalHours,
      signed: completion.signedHours,
      pctSigned: pct(completion.signedHours, p.requiredHours),
      pctLogged: pct(logbook.totalHours, p.requiredHours),
      signedSharePct: logbook.signedSharePct,
    },
    weeks,
    unsigned: {
      count: unsigned.length,
      oldest: unsigned[0]?.date ?? null,
      overdue: logbook.unsignedOlderThanLimit.length,
    },
    tasks: taskStatus.perTask,
    taskPct: taskStatus.completePct,
    completion: {
      completable: completion.completable,
      blockers: completion.blockers,
      missingTaskTypes: completion.missingTaskTypes,
      attendancePct: completion.attendancePct,
      visits: { done: p.visits.length, needed: p.minVisits },
      finalReport: !!p.finalReportOn,
      reflection: !!p.reflectionOn,
    },
    problems: logbook.problems.slice(0, 8),
    taskTypes: TASK_TYPES,
  };
}

export async function recordPlacement(c: Ctx, body: any) {
  requireRole(c, "student");
  if (placementOf(c))
    throw conflict("your placement is already recorded; ask your trainer to change it");
  const employer = str(body?.employer, "The employer name", 2, 120);
  const supervisorName = str(body?.supervisorName, "The supervisor name", 3, 120);
  const start = dateOf(body?.start, "The start date");
  const end = dateOf(body?.end, "The end date");
  const requiredHours = num(body?.requiredHours ?? 400, "Hours required", 40, 2000);
  const period = await svc(c, "POE-WORK-003", {
    start,
    end,
    employerId: employer.toLowerCase().replace(/\W+/g, "-"),
    supervisorId: supervisorName.toLowerCase().replace(/\W+/g, "-"),
    minDays: 14,
  });
  if (!period.ok) throw invalid(`The placement dates do not work: ${period.problems.join(", ")}`);
  const doc: PlacementDoc = {
    id: c.actor.id,
    learnerId: c.actor.id,
    employer,
    employerId: employer.toLowerCase().replace(/\W+/g, "-"),
    supervisorName,
    supervisorId:
      typeof body?.supervisorId === "string" && body.supervisorId
        ? body.supervisorId
        : supervisorName.toLowerCase().replace(/\W+/g, "-"),
    start,
    end,
    requiredHours,
    requiredTaskTypes: [...TASK_TYPES].slice(0, 4),
    maxHoursPerDay: 10,
    maxHoursPerWeek: 48,
    visits: [],
    minVisits: 2,
    createdAt: clock(c).toISOString(),
  };
  c.app.store.put(F4B.placement, c.actor.id, doc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.placement.record",
    entity: "placement",
    entityId: c.actor.id,
  });
  return { ok: true, days: period.days, weeks: period.weeks };
}

export async function logbook(c: Ctx, query: URLSearchParams) {
  requireRole(c, "student");
  const f = await workplaceFacts(c, c.actor.id);
  if (!f) return { placement: null, entries: [], weeks: [], total: 0 };
  const status = query.get("status");
  const limit = clampInt(query.get("limit"), 30, 5, 100);
  let rows = [...f.logs].reverse();
  if (status === "unsigned") rows = rows.filter((l) => !l.signedOn);
  if (status === "signed") rows = rows.filter((l) => !!l.signedOn);
  if (status === "disputed") rows = rows.filter((l) => !!l.disputed);
  const total = rows.length;
  return {
    placement: {
      start: f.placement.start,
      end: f.placement.end,
      maxHoursPerDay: f.placement.maxHoursPerDay,
    },
    counts: {
      all: f.logs.length,
      unsigned: f.logs.filter((l) => !l.signedOn).length,
      signed: f.logs.filter((l) => !!l.signedOn).length,
      disputed: f.logs.filter((l) => !!l.disputed).length,
    },
    entries: rows.slice(0, limit).map((l) => ({
      id: l.id,
      date: l.date,
      hours: l.hours,
      taskCodes: l.taskCodes,
      note: l.note,
      signedOn: l.signedOn ?? null,
      disputed: l.disputed ?? null,
    })),
    total,
    weeks: f.logbook.weeks,
    totalHours: f.logbook.totalHours,
    signedSharePct: f.logbook.signedSharePct,
    unsignedOlderThanLimit: f.logbook.unsignedOlderThanLimit,
    problems: f.logbook.problems,
    taskTypes: f.placement.requiredTaskTypes,
  };
}

export async function addLog(c: Ctx, body: any) {
  requireRole(c, "student");
  const p = need(placementOf(c), "Your placement");
  const date = dateOf(body?.date, "The date");
  const hours = num(body?.hours, "Hours", 0.5, p.maxHoursPerDay);
  const taskCodes: string[] = Array.isArray(body?.taskCodes) ? body.taskCodes.map(String) : [];
  const note = str(body?.note ?? "Worked at the placement", "A short note", 3, 500);
  if (date < p.start || date > p.end)
    throw invalid(`The date must fall inside your placement, ${p.start} to ${p.end}`);
  const existing = logsOf(c);
  if (existing.some((l) => l.date === date))
    throw conflict("You already have an entry for that day. Open it to change it.");
  const check = await svc(c, "POE-WORK-006", {
    entries: [...existing, { date, hours, taskCodes, supervisorSignedOn: undefined }].map(
      (l: any) => ({
        date: l.date,
        hours: l.hours,
        taskCodes: l.taskCodes,
        supervisorSignedOn: l.signedOn ?? l.supervisorSignedOn,
      }),
    ),
    asOf: isoDay(clock(c)),
    maxHoursPerDay: p.maxHoursPerDay,
    maxHoursPerWeek: p.maxHoursPerWeek,
    signWithinDays: 7,
  });
  const mineProblems = check.problems.filter(
    (x: string) => x.startsWith(date) || x.includes(weekStart(date)),
  );
  if (mineProblems.length) throw invalid(`That entry cannot be saved: ${mineProblems.join("; ")}`);
  const id = nextId(c, "LG");
  const doc: LogDoc = {
    id,
    learnerId: c.actor.id,
    date,
    hours,
    taskCodes,
    note,
    createdAt: clock(c).toISOString(),
  };
  c.app.store.put(F4B.log, id, doc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.log.add",
    entity: "worklog",
    entityId: id,
  });
  return { id, date, hours };
}

export function removeLog(c: Ctx, id: string) {
  requireRole(c, "student");
  const l = need(c.app.store.get<LogDoc>(F4B.log, id), "That entry");
  if (l.learnerId !== c.actor.id) throw forbidden("that entry belongs to someone else");
  if (l.signedOn)
    throw conflict("A signed entry cannot be removed. Ask your supervisor if it is wrong.");
  c.app.store.delete(F4B.log, id);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.log.remove",
    entity: "worklog",
    entityId: id,
  });
  return { ok: true };
}

export async function tasks(c: Ctx) {
  requireRole(c, "student");
  const f = await workplaceFacts(c, c.actor.id);
  if (!f) return { placement: null, perTask: [], done: [] };
  const byCode = new Map(f.taskStatus.perTask.map((t: any) => [t.code, t]));
  return {
    placement: { employer: f.placement.employer },
    perTask: f.placement.requiredTaskTypes.map((code) => {
      const t: any = byCode.get(code);
      const all = f.tasks.filter((x) => x.code === code);
      return {
        code,
        counted: t?.counted ?? 0,
        needed: t?.needed ?? 0,
        status: t?.status ?? "not_done",
        waiting: all.filter((x) => !x.confirmedOn).length,
      };
    }),
    done: [...f.tasks].reverse().map((t) => ({
      id: t.id,
      code: t.code,
      completedOn: t.completedOn,
      confirmedOn: t.confirmedOn ?? null,
      evidenceCount: t.evidenceIds.length,
    })),
    completePct: f.taskStatus.completePct,
    unrecognised: f.taskStatus.unrecognisedTasks,
  };
}

export async function addTask(c: Ctx, body: any) {
  requireRole(c, "student");
  const p = need(placementOf(c), "Your placement");
  const code = str(body?.code, "The task", 2, 60);
  if (!p.requiredTaskTypes.includes(code))
    throw invalid("That task is not one of the tasks your placement asks for");
  const completedOn = dateOf(body?.completedOn, "The date");
  if (completedOn < p.start || completedOn > isoDay(clock(c)))
    throw invalid("The date must be after your placement started and not in the future");
  const evidenceIds: string[] = Array.isArray(body?.evidenceIds)
    ? body.evidenceIds.map(String)
    : [];
  for (const id of evidenceIds) {
    const e = c.app.store.get<{ learnerId: string }>("poe.evidence", id);
    if (!e || e.learnerId !== c.actor.id)
      throw invalid("One of the pieces of evidence you chose is not yours");
  }
  const id = nextId(c, "WT");
  c.app.store.put(F4B.task, id, {
    id,
    learnerId: c.actor.id,
    code,
    completedOn,
    evidenceIds,
  } satisfies WorkTaskDoc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.task.add",
    entity: "worktask",
    entityId: id,
  });
  return { id };
}

export async function submitReflection(c: Ctx, body: any) {
  requireRole(c, "student");
  const p = need(placementOf(c), "Your placement");
  const text = str(body?.text, "Your reflection", 80, 4000);
  c.app.store.put(F4B.placement, p.id, { ...p, reflectionOn: isoDay(clock(c)) });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.reflection.submit",
    entity: "placement",
    entityId: p.id,
    data: { chars: text.length },
  });
  return { ok: true };
}

export async function completion(c: Ctx) {
  requireRole(c, "student");
  const f = await workplaceFacts(c, c.actor.id);
  if (!f) return { placement: null };
  const { placement: p, completion: k } = f;
  const steps = [
    {
      id: "hours",
      done: k.signedHours >= p.requiredHours,
      have: k.signedHours,
      need: p.requiredHours,
    },
    {
      id: "tasks",
      done: k.missingTaskTypes.length === 0,
      have: p.requiredTaskTypes.length - k.missingTaskTypes.length,
      need: p.requiredTaskTypes.length,
    },
    { id: "final_report", done: !!p.finalReportOn, have: p.finalReportOn ? 1 : 0, need: 1 },
    { id: "reflection", done: !!p.reflectionOn, have: p.reflectionOn ? 1 : 0, need: 1 },
    {
      id: "visits",
      done: p.visits.length >= p.minVisits,
      have: p.visits.length,
      need: p.minVisits,
    },
  ];
  return {
    placement: { employer: p.employer, end: p.end },
    completable: k.completable,
    steps,
    doneCount: steps.filter((s) => s.done).length,
    total: steps.length,
    blockers: k.blockers,
    attendancePct: k.attendancePct,
    hoursAchieved: k.hoursAchieved,
    signedHours: k.signedHours,
    extra: round1(sum(f.logs.map((l) => l.hours))),
  };
}

/** Dates the learner calendar can show: the end of the placement and unsigned entries that have waited too long. */
export function workplaceDates(c: Ctx) {
  requireRole(c, "student");
  const p = placementOf(c);
  if (!p) return { dates: [] };
  const today = isoDay(clock(c));
  const dates: Array<{ on: string; kind: string; params: Record<string, unknown> }> = [
    { on: p.end, kind: "placement_end", params: { employer: p.employer } },
  ];
  for (const l of logsOf(c))
    if (!l.signedOn && daysBetween(l.date, today) > 7)
      dates.push({ on: addDays(l.date, 7), kind: "log_unsigned", params: { date: l.date } });
  return { dates };
}
