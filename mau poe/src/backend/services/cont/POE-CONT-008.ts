import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc } from "../../runtime/domain";
import type { TaskDoc } from "../asmt/POE-ASMT-007";
import type { Progress } from "./POE-CONT-007";
/** Outstanding knowledge requirements: knowledge criteria with no final "competent" decision and no assessed knowledge task, grouped by unit, each with the knowledge tasks (written test, oral questions) that would close it and whether the learner has already attempted it. */
export default defineService<
  { portfolioId: string },
  {
    units: Array<{
      unitId: string;
      outstanding: Array<{
        criterionId: string;
        text: string;
        tasks: Array<{ taskId: string; title: string; status: string; dueOn: string | null }>;
        noTaskDefined: boolean;
      }>;
    }>;
    outstandingCount: number;
    knowledgeTotal: number;
  }
>(
  {
    code: "POE-CONT-008",
    name: "Track outstanding knowledge requirements",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    const crit = rt.store
      .list<{
        id: string;
        unitId: string;
        text: string;
        knowledge?: boolean;
      }>(C2.criteria, (c) => c.knowledge === true && p.unitIds.includes(c.unitId))
      .map((x) => x.doc);
    const tasks = rt.store
      .list<TaskDoc>(C2.tasks, (t) => t.kind === "knowledge" && !t.retired)
      .map((x) => x.doc);
    const prog = new Map(
      rt.store
        .list<Progress>(C2.taskProgress, (x) => x.portfolioId === p.id)
        .map((x) => [x.doc.taskId, x.doc]),
    );
    const decided = new Set(
      rt.store
        .list<DecisionDoc>(
          C.decision,
          (d) => d.portfolioId === p.id && d.status === "final" && /^competent$/i.test(d.outcome),
        )
        .map((x) => x.doc.criterionId),
    );
    const by = new Map<
      string,
      Array<{
        criterionId: string;
        text: string;
        tasks: Array<{ taskId: string; title: string; status: string; dueOn: string | null }>;
        noTaskDefined: boolean;
      }>
    >();
    let n = 0;
    for (const c of crit) {
      const ts = tasks.filter((t) => t.criterionIds.includes(c.id));
      const closed = decided.has(c.id) || ts.some((t) => prog.get(t.id)?.status === "assessed");
      if (closed) continue;
      n++;
      const row = {
        criterionId: c.id,
        text: c.text,
        tasks: ts.map((t) => ({
          taskId: t.id,
          title: t.title,
          status: prog.get(t.id)?.status ?? "not_started",
          dueOn: t.dueOn ?? null,
        })),
        noTaskDefined: ts.length === 0,
      };
      (by.get(c.unitId) ?? by.set(c.unitId, []).get(c.unitId)!).push(row);
    }
    return {
      units: [...by]
        .map(([unitId, outstanding]) => ({ unitId, outstanding }))
        .sort((a, b) => a.unitId.localeCompare(b.unitId)),
      outstandingCount: n,
      knowledgeTotal: crit.length,
    };
  },
);
