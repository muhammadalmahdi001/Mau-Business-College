import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    verifierId: string;
    period: { from: string; to: string };
    statements: {
      impartial: boolean;
      noConflicts: boolean;
      confidentiality: boolean;
      competentForUnits: boolean;
    };
    conflicts?: Array<{ learnerId: string; nature: string }>;
  },
  {
    record: {
      verifierId: string;
      period: { from: string; to: string };
      signedAt: string;
      conflicts: Array<{ learnerId: string; nature: string }>;
      reassignLearners: string[];
    };
  }
>(
  {
    code: "POE-VER-020",
    name: "Record verifier declarations",
    roles: ["internal_verifier", "external_verifier"],
  },
  (i, ctx) => {
    if (ctx.actor.id !== i.verifierId)
      throw forbidden("declaration must be signed by the verifier");
    const s = i.statements;
    ensure(
      s.impartial && s.confidentiality && s.competentForUnits,
      "all declaration statements must be affirmed",
    );
    const c = i.conflicts ?? [];
    if (!s.noConflicts)
      ensure(
        c.length > 0 && c.every((x) => x.nature.trim().length >= 10),
        "declare each conflict with details",
      );
    else ensure(c.length === 0, 'conflicts listed but "no conflicts" affirmed');
    return {
      record: {
        verifierId: i.verifierId,
        period: i.period,
        signedAt: ctx.now().toISOString(),
        conflicts: c,
        reassignLearners: c.map((x) => x.learnerId),
      },
    };
  },
);
