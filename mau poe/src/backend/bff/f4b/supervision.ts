import { conflict, forbidden } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PersonDoc } from "../../runtime/domain";
import { clock, daysBetween, isoDay, pct, type Ctx } from "../dash-kit";
import { F4B, need, type LogDoc, type PlacementDoc, type WorkTaskDoc } from "./store";
import { workplaceFacts } from "./workplace";

/* ------------------------------------------------------------------------------------------------
 * Workplace supervision: what a supervisor (or the trainer who looks after the placement) must sign,
 * confirm and report. A supervisor confirms what they saw; competence is never judged here (POE-WORK-008).
 * ---------------------------------------------------------------------------------------------- */

const isSupervisor = (c: Ctx) =>
  c.actor.roles.some((r) =>
    ["attachment_supervisor", "employer_rep", "trainer", "programme_coordinator"].includes(r),
  );
const mayAct = (c: Ctx, p: PlacementDoc) =>
  p.supervisorId === c.actor.id || c.actor.roles.includes("programme_coordinator");

const placementsFor = (c: Ctx): PlacementDoc[] =>
  c.app.store
    .list<PlacementDoc>(F4B.placement)
    .map((x) => x.doc)
    .filter((p) => mayAct(c, p));

export async function supervisionOverview(c: Ctx) {
  if (!isSupervisor(c)) throw forbidden("this screen is for workplace supervisors");
  const today = isoDay(clock(c));
  const rows = [];
  for (const p of placementsFor(c)) {
    const f = await workplaceFacts(c, p.learnerId);
    if (!f) continue;
    const person = c.app.store.get<PersonDoc>(C.person, p.learnerId);
    const unsigned = f.logs.filter((l) => !l.signedOn);
    const waitingTasks = f.tasks.filter((t) => !t.confirmedOn);
    rows.push({
      learnerId: p.learnerId,
      name: person?.name ?? p.learnerId,
      employer: p.employer,
      end: p.end,
      daysLeft: Math.max(0, daysBetween(today, p.end)),
      hours: {
        signed: f.completion.signedHours,
        required: p.requiredHours,
        pct: pct(f.completion.signedHours, p.requiredHours),
      },
      unsignedLogs: unsigned.length,
      oldestUnsigned: unsigned[0]?.date ?? null,
      overdueSigns: f.logbook.unsignedOlderThanLimit.length,
      waitingTasks: waitingTasks.length,
      finalReport: !!p.finalReportOn,
      blockers: f.completion.blockers.length,
      completable: f.completion.completable,
    });
  }
  rows.sort((a, b) => b.overdueSigns - a.overdueSigns || b.unsignedLogs - a.unsignedLogs);
  return {
    learners: rows,
    totals: {
      learners: rows.length,
      unsignedLogs: rows.reduce((n, r) => n + r.unsignedLogs, 0),
      overdueSigns: rows.reduce((n, r) => n + r.overdueSigns, 0),
      waitingTasks: rows.reduce((n, r) => n + r.waitingTasks, 0),
      readyToComplete: rows.filter((r) => r.completable).length,
    },
  };
}

export async function supervisionLearner(c: Ctx, learnerId: string) {
  if (!isSupervisor(c)) throw forbidden("this screen is for workplace supervisors");
  const p = need(c.app.store.get<PlacementDoc>(F4B.placement, learnerId), "That placement");
  if (!mayAct(c, p)) throw forbidden("that placement is supervised by someone else");
  const f = need(await workplaceFacts(c, learnerId), "That placement");
  const person = c.app.store.get<PersonDoc>(C.person, learnerId);
  return {
    name: person?.name ?? learnerId,
    placement: { employer: p.employer, start: p.start, end: p.end, requiredHours: p.requiredHours },
    logs: [...f.logs]
      .reverse()
      .slice(0, 40)
      .map((l) => ({
        id: l.id,
        date: l.date,
        hours: l.hours,
        taskCodes: l.taskCodes,
        note: l.note,
        signedOn: l.signedOn ?? null,
        disputed: l.disputed ?? null,
      })),
    tasks: [...f.tasks].reverse().map((t) => ({
      id: t.id,
      code: t.code,
      completedOn: t.completedOn,
      confirmedOn: t.confirmedOn ?? null,
      evidenceCount: t.evidenceIds.length,
    })),
    completion: {
      blockers: f.completion.blockers,
      signedHours: f.completion.signedHours,
      completable: f.completion.completable,
    },
    weeks: f.logbook.weeks,
  };
}

function logFor(c: Ctx, id: string): { log: LogDoc; p: PlacementDoc } {
  const log = need(c.app.store.get<LogDoc>(F4B.log, id), "That entry");
  const p = need(c.app.store.get<PlacementDoc>(F4B.placement, log.learnerId), "That placement");
  if (!mayAct(c, p)) throw forbidden("that placement is supervised by someone else");
  return { log, p };
}

export function signLog(c: Ctx, id: string) {
  const { log } = logFor(c, id);
  if (log.learnerId === c.actor.id) throw forbidden("you cannot sign your own entry");
  if (log.signedOn) throw conflict("This entry is already signed");
  const on = isoDay(clock(c));
  if (on < log.date) throw conflict("An entry cannot be signed before the day it describes");
  c.app.store.put(F4B.log, id, { ...log, signedOn: on, signedBy: c.actor.id, disputed: undefined });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.log.sign",
    entity: "worklog",
    entityId: id,
  });
  return { signedOn: on };
}

export function disputeLog(c: Ctx, id: string, body: any) {
  const { log } = logFor(c, id);
  const why = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (why.length < 10) throw conflict("Say what looks wrong, in at least 10 characters");
  if (log.signedOn) throw conflict("This entry is already signed");
  c.app.store.put(F4B.log, id, { ...log, disputed: why });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.log.dispute",
    entity: "worklog",
    entityId: id,
  });
  return { ok: true };
}

export function confirmTask(c: Ctx, id: string) {
  const t = need(c.app.store.get<WorkTaskDoc>(F4B.task, id), "That task");
  const p = need(c.app.store.get<PlacementDoc>(F4B.placement, t.learnerId), "That placement");
  if (!mayAct(c, p)) throw forbidden("that placement is supervised by someone else");
  if (t.confirmedOn) throw conflict("This task is already confirmed");
  c.app.store.put(F4B.task, id, { ...t, confirmedOn: isoDay(clock(c)), confirmedBy: c.actor.id });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.task.confirm",
    entity: "worktask",
    entityId: id,
  });
  return { ok: true };
}

export function recordFinalReport(c: Ctx, learnerId: string) {
  const p = need(c.app.store.get<PlacementDoc>(F4B.placement, learnerId), "That placement");
  if (!mayAct(c, p)) throw forbidden("that placement is supervised by someone else");
  c.app.store.put(F4B.placement, learnerId, { ...p, finalReportOn: isoDay(clock(c)) });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "workplace.final_report",
    entity: "placement",
    entityId: learnerId,
  });
  return { ok: true };
}
