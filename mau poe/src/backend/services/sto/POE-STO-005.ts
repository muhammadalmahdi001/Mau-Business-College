import { defineService, ensure, needRt, PoeError } from "../../core/service";
import { C } from "../../runtime/collections";
import { evaluateLimits } from "../../runtime/limits";
import type { PortfolioDoc } from "../../runtime/domain";
export interface Quotas {
  perPortfolioBytes: number;
  perLearnerBytes: number;
  perProgrammeBytes?: number;
  institutionBytes: number;
  maxFileBytes: number;
  warnAtPct: number;
}
const DEFAULT: Quotas = {
  perPortfolioBytes: 2 * 1024 ** 3,
  perLearnerBytes: 5 * 1024 ** 3,
  institutionBytes: 500 * 1024 ** 3,
  maxFileBytes: 512 * 1024 ** 2,
  warnAtPct: 80,
};
type In =
  | { op: "get" }
  | { op: "set"; quotas: Partial<Quotas> }
  | { op: "check"; portfolioId: string; incomingBytes: number };
/** Configurable quotas at portfolio, learner, programme and institution level, enforced BEFORE bytes are stored: `check` sums real usage from file metadata and says which limit would be hit. Warns at a configurable percentage. A quota can never be set below current usage without saying so. */
export default defineService<In, any>(
  {
    code: "POE-STO-005",
    name: "Support configurable storage quotas",
    roles: [
      "student",
      "trainer",
      "attachment_supervisor",
      "system_admin",
      "institution_admin",
      "programme_coordinator",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const q = { ...DEFAULT, ...(rt.store.get<Partial<Quotas>>(C.config, "quotas") ?? {}) };
    if (i.op === "get") return { quotas: q };
    if (i.op === "set") {
      ensure(
        ctx.actor.roles.some((r) => ["system_admin", "institution_admin"].includes(r)),
        "only administrators change quotas",
      );
      const n = { ...q, ...i.quotas };
      for (const [k, v] of Object.entries(n))
        ensure(typeof v === "number" && v > 0, `${k} must be a positive number`);
      ensure(n.warnAtPct < 100, "warning level must be below 100%");
      ensure(
        n.maxFileBytes <= n.perPortfolioBytes,
        "max file size cannot exceed the portfolio quota",
      );
      const used = rt.blobs.list().reduce((s, b) => s + b.sizeBytes, 0);
      rt.store.put(C.config, "quotas", n);
      rt.audit({
        actor: ctx.actor.id,
        action: "config.quotas_changed",
        entity: "config",
        entityId: "quotas",
      });
      return {
        quotas: n,
        institutionUsedBytes: used,
        belowCurrentUsage: n.institutionBytes < used,
      };
    }
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    ensure(!!p, "portfolio not found");
    const { levels: result, hit } = evaluateLimits(rt, p!, i.incomingBytes);
    return {
      allowed: !hit,
      blockedBy: hit?.level ?? null,
      message: hit
        ? hit.level === "file"
          ? `this file is larger than the ${Math.round(q.maxFileBytes / 1048576)} MB limit`
          : `the ${hit.level} storage limit would be exceeded`
        : null,
      levels: result,
      warnings: result.filter((r) => r.warn && !r.exceeded).map((r) => r.level),
    };
  },
);
