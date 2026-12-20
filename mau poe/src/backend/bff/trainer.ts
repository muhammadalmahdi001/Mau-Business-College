import { conflict, ensure, forbidden } from "../core/service";
import { C } from "../runtime/collections";
import {
  DAY_MS,
  queueNotification,
  type PersonDoc,
  type PortfolioDoc,
  type StaffDoc,
} from "../runtime/domain";
import * as L from "./learner";
import * as R from "./review";
import {
  BEHIND_PCT,
  BEHIND_WINDOW_DAYS,
  INACTIVE_DAYS,
  measure,
  pct,
  PROGRAMMES,
  type ProgrammeDoc,
} from "./coordinator";

/* ------------------------------------------------------------------------------------------------
 * Trainer workspace: the learners a trainer coaches, who needs a hand today, and a way to send a
 * reminder. Numbers come from the same evidence and criteria rules as every other screen.
 * ---------------------------------------------------------------------------------------------- */

export type Ctx = L.Ctx;
export const isTrainer = (c: Ctx) => c.actor.roles.includes("trainer");
const need = (c: Ctx) => {
  if (!isTrainer(c)) throw forbidden("trainers only");
};
const LIVE = new Set(["active", "submitted", "under_review", "returned", "verified"]);
const nowMs = (c: Ctx) => c.app.rt.clock().getTime();

function cohort(c: Ctx): PortfolioDoc[] {
  const mine = c.app.store
    .list<PortfolioDoc>(C.portfolio, (p) => LIVE.has(p.state) && p.trainerId === c.actor.id)
    .map((x) => x.doc);
  if (mine.length) return mine;
  const s = c.app.store.get<StaffDoc>(C.staff, c.actor.id);
  const ids = s?.programmes ?? [];
  return c.app.store
    .list<PortfolioDoc>(C.portfolio, (p) => LIVE.has(p.state) && ids.includes(p.programmeId))
    .map((x) => x.doc);
}

interface Item {
  p: PortfolioDoc;
  name: string;
  reg: string | null;
  covered: number;
  total: number;
  waiting: number;
  returned: number;
  idleDays: number | null;
  needs: Array<"returned" | "inactive" | "behind">;
  coveredPercent: number;
}
function items(c: Ctx): Item[] {
  const t = nowMs(c);
  return cohort(c).map((p) => {
    const m = measure(c, p, t);
    const f = L.loadFacts(c, p);
    const returned = f.evidence.filter((e) => e.status === "returned").length;
    const needs: Item["needs"] = [];
    if (returned && (p.state === "active" || p.state === "returned")) needs.push("returned");
    if (m.idleDays !== null && m.idleDays >= INACTIVE_DAYS && p.state === "active")
      needs.push("inactive");
    if (
      p.dueAt &&
      p.state === "active" &&
      Date.parse(p.dueAt) - t < BEHIND_WINDOW_DAYS * DAY_MS &&
      pct(m.covered, m.total) < BEHIND_PCT
    )
      needs.push("behind");
    const person = c.app.store.get<PersonDoc>(C.person, p.learnerId);
    return {
      p,
      name: m.name,
      reg: person?.registrationNo ?? p.registrationNo ?? null,
      covered: m.covered,
      total: m.total,
      waiting: m.waiting,
      returned,
      idleDays: m.idleDays,
      needs,
      coveredPercent: pct(m.covered, m.total),
    };
  });
}

export function trainerOverview(c: Ctx) {
  need(c);
  const rows = items(c);
  const t = nowMs(c);
  const total = rows.reduce((s, r) => s + r.total, 0);
  const covered = rows.reduce((s, r) => s + r.covered, 0);
  const progId = rows[0]?.p.programmeId;
  const prog = progId ? c.app.store.get<ProgrammeDoc>(PROGRAMMES, progId) : null;
  const unitAgg = new Map<
    string,
    {
      id: string;
      code: string | null;
      title: string;
      total: number;
      covered: number;
      waiting: number;
    }
  >();
  for (const r of rows) {
    const f = L.loadFacts(c, r.p);
    const by = L.evidenceByCriterion(f);
    for (const k of f.criteria) {
      const u = f.units.find((x) => x.id === k.unitId);
      const a = unitAgg.get(k.unitId) ?? {
        id: k.unitId,
        code: u?.code ?? null,
        title: u?.title ?? k.unitId,
        total: 0,
        covered: 0,
        waiting: 0,
      };
      const s = L.criterionState(by.get(k.id));
      a.total++;
      if (s === "covered") a.covered++;
      else if (s === "waiting") a.waiting++;
      unitAgg.set(k.unitId, a);
    }
  }
  const attention = rows
    .filter((r) => r.needs.length)
    .map((r) => ({
      portfolioId: r.p.id,
      learnerId: r.p.learnerId,
      name: r.name,
      kind: r.needs[0],
      params:
        r.needs[0] === "returned"
          ? { count: r.returned }
          : r.needs[0] === "inactive"
            ? { days: r.idleDays }
            : { percent: r.coveredPercent, target: r.p.dueAt },
    }));
  const acts = c.app.store
    .list<any>(C.correctiveAction, (a) => a.ownerId === c.actor.id && a.status === "open")
    .map((x) => x.doc);
  const odue = acts.filter((a) => Date.parse(a.dueAt) < t).length;
  return {
    programme: prog ? { name: prog.name, cohort: prog.cohort ?? null } : null,
    updatedAt: c.app.rt.clock().toISOString(),
    counts: { learners: rows.length },
    kpis: {
      coveredPercent: pct(covered, total),
      covered,
      total,
      waitingForReview: rows.filter((r) => r.p.state === "under_review").length,
      needsHelp: attention.length,
      actionsOpen: acts.length,
      actionsOverdue: odue,
    },
    units: [...unitAgg.values()]
      .map((u) => ({
        id: u.id,
        code: u.code,
        title: u.title,
        coveredPercent: pct(u.covered, u.total),
        waitingPercent: pct(u.waiting, u.total),
      }))
      .sort((a, b) => (a.code ?? a.id).localeCompare(b.code ?? b.id, undefined, { numeric: true })),
    attention: attention.slice(0, 8),
    stages: {
      active: rows.filter((r) => r.p.state === "active").length,
      review: rows.filter((r) => r.p.state === "under_review").length,
      returned: rows.filter((r) => r.p.state === "returned").length,
      verified: rows.filter((r) => r.p.state === "verified").length,
    },
  };
}

export function trainerLearners(c: Ctx, query: URLSearchParams) {
  need(c);
  const q = (query.get("q") ?? "").trim().toLowerCase();
  const filter = query.get("filter") ?? "all";
  const all = items(c);
  const nudged = (pid: string) =>
    c.app.store
      .list<any>(
        "notify.outbox",
        (o) => o.template === "nudge.learner" && o.vars?.portfolioId === pid,
      )
      .map((x) => x.doc.createdAt as string)
      .sort()
      .pop() ?? null;
  let rows = all.map((r) => ({
    portfolioId: r.p.id,
    learner: { id: r.p.learnerId, name: r.name, registrationNo: r.reg },
    state: r.p.state,
    coveredPercent: r.coveredPercent,
    covered: r.covered,
    total: r.total,
    waiting: r.waiting,
    returned: r.returned,
    idleDays: r.idleDays,
    needs: r.needs,
    lastReminderAt: nudged(r.p.id),
  }));
  const counts = {
    all: rows.length,
    needs: rows.filter((r) => r.needs.length).length,
    returned: rows.filter((r) => r.needs.includes("returned")).length,
    inactive: rows.filter((r) => r.needs.includes("inactive")).length,
  };
  if (filter === "needs") rows = rows.filter((r) => r.needs.length);
  else if (filter === "returned") rows = rows.filter((r) => r.needs.includes("returned"));
  else if (filter === "inactive") rows = rows.filter((r) => r.needs.includes("inactive"));
  if (q)
    rows = rows.filter((r) =>
      `${r.learner.name} ${r.learner.registrationNo ?? ""}`.toLowerCase().includes(q),
    );
  return {
    counts,
    rows: rows.sort(
      (a, b) => b.needs.length - a.needs.length || a.learner.name.localeCompare(b.learner.name),
    ),
  };
}

/** One learner, for the side panel: unit progress, evidence with its status, and feedback so far. */
export function trainerLearner(c: Ctx, pid: string) {
  need(c);
  const p = cohort(c).find((x) => x.id === pid);
  if (!p) throw forbidden("this learner is not in your group");
  const m = R.reviewPortfolio(c, pid, { bypass: true });
  return {
    portfolio: m.portfolio,
    summary: m.summary,
    units: m.units.map((u) => ({
      id: u.id,
      code: u.code,
      title: u.title,
      criteria: u.criteria.map((k) => ({ id: k.id, code: k.code, text: k.text, state: k.state })),
    })),
    evidence: m.evidence.map((e) => ({
      id: e.id,
      title: e.title,
      kind: e.kind,
      status: e.status,
      collectedAt: e.collectedAt,
      criteria: e.criteria.map((k) => k.code),
    })),
    feedback: m.feedback,
  };
}

export function remind(c: Ctx, pid: string, b: { message?: string }) {
  need(c);
  const p = cohort(c).find((x) => x.id === pid);
  if (!p) throw forbidden("this learner is not in your group");
  const message = String(b.message ?? "").trim();
  ensure(message.length >= 10, "write a short message (10+ characters)");
  ensure(message.length <= 300, "keep the message under 300 characters");
  const day = c.app.rt.clock().toISOString().slice(0, 10);
  const r = queueNotification(
    c.app.store,
    {
      to: p.learnerId,
      channel: "inapp",
      template: "nudge.learner",
      vars: { portfolioId: p.id, message, from: L.nameOf(c, c.actor.id) ?? c.actor.id },
      dedupeKey: `trainer-nudge:${p.id}:${day}`,
    },
    c.app.rt.clock().toISOString(),
  );
  if (!r.queued) throw conflict("you already sent this learner a reminder today");
  c.app.rt.audit({
    actor: c.actor.id,
    action: "trainer.reminder",
    entity: "portfolio",
    entityId: p.id,
    data: {},
  });
  return { sent: true };
}
