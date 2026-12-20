import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
export interface Contributor {
  name: string;
  role: string;
  sharePct: number;
  statement: string;
  learnerId?: string;
}
/** Individual vs collaborative production. Individual: the learner confirms sole authorship. Collaborative: every contributor is named with a role, a percentage share (must total 100) and a statement of their own part (>= 15 words); the submitting learner must be one of the contributors; a collaborative item cannot be the ONLY evidence for a criterion that requires individual evidence (reported by QUAL-001). Stored on the evidence record. */
export default defineService<
  {
    evidenceId: string;
    individual: boolean;
    contributors?: Contributor[];
    confirmSoleAuthorship?: boolean;
  },
  { individual: boolean; contributors: Contributor[]; problems: string[] }
>(
  {
    code: "POE-QUAL-013",
    name: "Record whether evidence was produced individually or collaboratively",
    roles: ["student", "trainer", "internal_assessor"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc>(C.evidence, i.evidenceId);
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)!;
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your evidence");
    const problems: string[] = [];
    const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
    if (i.individual) {
      if (!i.confirmSoleAuthorship) problems.push("confirm that you produced this yourself");
    } else {
      const cs = i.contributors ?? [];
      if (cs.length < 2) problems.push("collaborative work needs at least two named contributors");
      const tot = cs.reduce((n, c) => n + c.sharePct, 0);
      if (Math.abs(tot - 100) > 0.01) problems.push(`shares add up to ${tot}%, not 100%`);
      const names = new Set<string>();
      for (const c of cs) {
        if (!c.name.trim() || !c.role.trim())
          problems.push("every contributor needs a name and a role");
        if (names.has(c.name.trim().toLowerCase())) problems.push(`${c.name} is listed twice`);
        names.add(c.name.trim().toLowerCase());
        if (c.sharePct <= 0 || c.sharePct > 100)
          problems.push(`${c.name}: share must be between 0 and 100`);
        if (words(c.statement) < 15)
          problems.push(`${c.name}: describe their own part in at least 15 words`);
      }
      if (!cs.some((c) => c.learnerId === p.learnerId))
        problems.push(
          "the learner submitting this must be listed as a contributor (set their learnerId)",
        );
    }
    ensure(!problems.length, problems.join("; "));
    const contributors = i.individual
      ? []
      : i.contributors!.map((c) => ({
          ...c,
          name: c.name.trim(),
          role: c.role.trim(),
          statement: c.statement.trim(),
        }));
    rt.store.put(C.evidence, e.id, {
      ...e,
      individual: i.individual,
      contributors,
      contributionStatement: i.individual
        ? undefined
        : contributors.find((c) => c.learnerId === p.learnerId)?.statement,
    } as never);
    rt.audit({
      actor: ctx.actor.id,
      action: "evidence.authorship_recorded",
      entity: "evidence",
      entityId: e.id,
      data: { individual: i.individual, contributors: contributors.length },
    });
    return { individual: i.individual, contributors, problems: [] };
  },
);
