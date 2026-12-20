import { defineService, conflict, ensure } from "../../core/service";
export interface Hold {
  id: string;
  scope: { portfolioIds?: string[]; learnerIds?: string[] };
  reason: string;
  placedBy: string;
  placedAt: string;
  releasedBy?: string;
  releasedAt?: string;
}
type In =
  | { op: "place"; holds: Hold[]; id: string; scope: Hold["scope"]; reason: string }
  | { op: "release"; holds: Hold[]; id: string; reason: string }
  | { op: "check"; holds: Hold[]; portfolioId: string; learnerId: string };
export default defineService<In, { holds?: Hold[]; held?: boolean; byHolds?: string[] }>(
  {
    code: "POE-AUD-017",
    name: "Support documented legal holds",
    roles: ["institution_admin", "qa_officer", "registrar", "auditor"],
  },
  (i, ctx) => {
    if (i.op === "check") {
      const by = i.holds
        .filter(
          (h) =>
            !h.releasedAt &&
            (h.scope.portfolioIds?.includes(i.portfolioId) ||
              h.scope.learnerIds?.includes(i.learnerId)),
        )
        .map((h) => h.id);
      return { held: by.length > 0, byHolds: by };
    }
    ensure(i.reason.trim().length >= 15, "documented reason required");
    if (i.op === "place") {
      ensure(!i.holds.some((h) => h.id === i.id), "hold id already used");
      ensure(
        !!(i.scope.portfolioIds?.length || i.scope.learnerIds?.length),
        "hold must name portfolios or learners",
      );
      return {
        holds: [
          ...i.holds,
          {
            id: i.id,
            scope: i.scope,
            reason: i.reason,
            placedBy: ctx.actor.id,
            placedAt: ctx.now().toISOString(),
          },
        ],
      };
    }
    const h = i.holds.find((x) => x.id === i.id);
    ensure(!!h, "hold not found");
    if (h!.releasedAt) throw conflict("hold already released");
    ensure(
      h!.placedBy !== ctx.actor.id,
      "a hold must be released by a different officer than the one who placed it",
    );
    return {
      holds: i.holds.map((x) =>
        x.id === i.id ? { ...x, releasedBy: ctx.actor.id, releasedAt: ctx.now().toISOString() } : x,
      ),
    };
  },
);
