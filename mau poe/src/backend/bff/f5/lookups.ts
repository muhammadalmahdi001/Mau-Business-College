import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc, StaffDoc } from "../../runtime/domain";
import { personasFor } from "../personas";
import type { Ctx } from "../dash-kit";
import { F4B, type AppealDoc, type PlacementDoc, type RplDoc } from "../f4b/store";
import { F5, X, type Opt, type RecDoc, type SampleIds } from "./kit";

/* ------------------------------------------------------------------------------------------------
 * The lists that fill the drop-downs of feature forms. A learner only ever sees their own portfolio and evidence;
 * staff see what the store holds. Options carry a `scope` so a form can narrow them (criteria of the chosen unit,
 * evidence of the chosen portfolio) without another request.
 * ---------------------------------------------------------------------------------------------- */

const short = (s: string, n = 56): string => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export function visiblePortfolios(c: Ctx): PortfolioDoc[] {
  const all = c.app.store.list<PortfolioDoc>(C.portfolio).map((r) => r.doc);
  const isLearner = personasFor(c.actor)[0] === "learner";
  return isLearner ? all.filter((p) => p.learnerId === c.actor.id) : all;
}

export function lookupsFor(c: Ctx, x: X = new X(c)): Record<string, Opt[]> {
  const portfolios = visiblePortfolios(c);
  const pids = new Set(portfolios.map((p) => p.id));
  const evidence = c.app.store
    .list<any>(C.evidence, (e) => pids.has(e.portfolioId))
    .map((r) => r.doc);
  const staff = c.app.store.list<StaffDoc>(C.staff).map((r) => r.doc);
  const staffWith = (...roles: string[]): Opt[] =>
    staff
      .filter((s) => s.active !== false && s.roles.some((r) => roles.includes(r)))
      .map((s) => ({ value: s.id, label: s.name }));
  const units = x.units();
  const unitCode = new Map(units.map((u) => [u.id, u.code]));
  const people = c.app.store.list<any>(C.person).map((r) => r.doc);
  const recOpts = (kind: string, label: (d: Record<string, any>, r: RecDoc) => string): Opt[] =>
    x.recs(kind).map((r) => ({ value: r.key, label: label(r.doc, r) }));
  return {
    portfolio: portfolios.map((p) => ({
      value: p.id,
      label: `${x.nameOf(p.learnerId)} · ${p.id}`,
    })),
    learner: people
      .filter(
        (p) =>
          p.kind === "student" && (personasFor(c.actor)[0] !== "learner" || p.id === c.actor.id),
      )
      .map((p) => ({ value: p.id, label: p.name })),
    evidence: evidence.map((e) => ({
      value: e.id,
      label: `${short(e.title ?? e.id)} (${e.id})`,
      scope: e.portfolioId,
    })),
    unit: units.map((u) => ({ value: u.id, label: `${u.code} ${u.title}` })),
    criterion: x.criteria().map((k) => ({
      value: k.id,
      label: `${unitCode.get(k.unitId) ?? ""} ${k.code ?? k.id} ${short(k.text, 44)}`.trim(),
      scope: k.unitId,
    })),
    task: x
      .tasks()
      .map((t) => ({ value: t.id, label: `${short(t.title)} (${t.id})`, scope: t.unitId })),
    assessor: staffWith("internal_assessor", "rpl_assessor", "external_assessor"),
    verifier: staffWith("internal_verifier", "external_verifier"),
    trainer: staffWith("trainer"),
    staff: staff.map((s) => ({ value: s.id, label: s.name })),
    decision: c.app.store
      .list<any>(C.decision, (d) => pids.has(d.portfolioId))
      .map((r) => ({
        value: r.doc.id,
        label: `${r.doc.outcome} · ${r.doc.portfolioId} · ${String(r.doc.decidedAt).slice(0, 10)}`,
        scope: r.doc.portfolioId,
      })),
    appeal: c.app.store
      .list<AppealDoc>(F4B.appeal)
      .filter((r) => r.doc.learnerId === c.actor.id || personasFor(c.actor)[0] !== "learner")
      .map((r) => ({ value: r.doc.id, label: `${r.doc.id} · ${r.doc.status}` })),
    placement: c.app.store
      .list<PlacementDoc>(F4B.placement)
      .filter((r) => r.doc.learnerId === c.actor.id || personasFor(c.actor)[0] !== "learner")
      .map((r) => ({ value: r.doc.id, label: `${x.nameOf(r.doc.learnerId)} · ${r.doc.employer}` })),
    rpl: c.app.store
      .list<RplDoc>(F4B.rpl)
      .filter((r) => r.doc.learnerId === c.actor.id || personasFor(c.actor)[0] !== "learner")
      .map((r) => ({ value: r.doc.id, label: `${x.nameOf(r.doc.learnerId)} · ${r.doc.status}` })),
    tool: recOpts("tool", (d) => `${d.title} (v${d.version}, ${d.status})`),
    plan: recOpts("plan", (d) => `${d.title}`),
    "registry:qualification": recOpts("reg.qualification", (d) => `${d.code} ${d.title}`),
    "registry:programme": recOpts("reg.programme", (d) => `${d.code} ${d.title}`),
    export: c.app.store
      .list<any>(C.exportJobs, (j) => pids.has(j.portfolioId) && j.status === "done" && j.blobKey)
      .map((r) => ({
        value: r.doc.blobKey,
        label: `${r.doc.portfolioId} · ${String(r.doc.completedAt ?? r.doc.requestedAt).slice(0, 10)}`,
      })),
    meeting: recOpts("meeting", (d) => `${d.title} · ${d.on}`),
  };
}

/** Ids of the demo records, used by the feature tests and by "try with sample data" in the interface. */
export function sampleIds(c: Ctx): SampleIds {
  const x = new X(c);
  const first = <T>(xs: T[], what: string): T => {
    if (!xs.length) throw new Error(`no demo ${what}`);
    return xs[0];
  };
  const portfolio = first(
    c.app.store.list<PortfolioDoc>(C.portfolio).map((r) => r.doc),
    "portfolio",
  );
  const evidence = first(x.evidenceOf(portfolio.id), "evidence");
  const units = x.units();
  const learners = c.app.store.list<any>(C.person, (p) => p.kind === "student").map((r) => r.doc);
  const idOf = (role: string, fallback: string): string =>
    c.app.store
      .list<StaffDoc>(C.staff, (s) => s.roles.includes(role as never))
      .map((r) => r.doc.id)[0] ?? fallback;
  const base = x.now.getTime();
  return {
    portfolio: portfolio.id,
    learner: portfolio.learnerId,
    learner2: learners.find((l) => l.id !== portfolio.learnerId)?.id ?? portfolio.learnerId,
    evidence: evidence.id,
    unit: units[0].id,
    unit2: (units[1] ?? units[0]).id,
    criteria: x.criteria(units[0].id).map((k) => k.id),
    assessor: idOf("internal_assessor", "A1"),
    assessor2:
      c.app.store
        .list<StaffDoc>(C.staff, (s) => s.roles.includes("internal_assessor" as never))
        .map((r) => r.doc.id)[1] ?? "A2",
    verifier: idOf("internal_verifier", "V1"),
    trainer: idOf("trainer", "T1"),
    coordinator: "C1",
    today: x.today,
    inDays: (n: number) => new Date(base + n * 86_400_000).toISOString().slice(0, 10),
  };
}

export const RECORD_KINDS = F5.rec;
