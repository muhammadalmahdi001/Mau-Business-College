import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export interface AccessGrant {
  id: string;
  actorId: string;
  role: string;
  portfolioIds: string[];
  grantedBy: string;
  grantedAt: string;
  expiresAt: string;
  reason: string;
  revoked?: boolean;
  revokedAt?: string;
  revokedBy?: string;
  scopeProgrammeId?: string;
}
type In =
  | {
      op: "grant";
      actorId: string;
      role: "external_verifier" | "external_assessor" | "auditor";
      portfolioIds: string[];
      days: number;
      reason: string;
    }
  | { op: "revoke"; grantId: string; reason: string }
  | { op: "list"; actorId?: string; activeOnly?: boolean }
  | { op: "my" };
/** External reviewers (verifiers, regulators, auditors) get access ONLY to named portfolios, for a bounded number of days, with a stated reason; nothing broader. Grants are stored where POE-SEC-012 reads them, expire automatically, can be revoked, and are audited. Maximum 90 days and 200 portfolios per grant. */
export default defineService<In, any>(
  {
    code: "POE-SEC-007",
    name: "Support external reviewer access with explicit scope",
    roles: [
      "programme_coordinator",
      "qa_officer",
      "institution_admin",
      "external_verifier",
      "external_assessor",
      "auditor",
    ],
    covers: [],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    const nowIso = now.toISOString();
    const admin = ctx.actor.roles.some((r) =>
      ["programme_coordinator", "qa_officer", "institution_admin"].includes(r),
    );
    if (i.op === "my")
      return {
        grants: rt.store
          .list<AccessGrant>(
            "access.grants",
            (g) => g.actorId === ctx.actor.id && !g.revoked && g.expiresAt > nowIso,
          )
          .map((x) => x.doc),
      };
    ensure(admin, "only coordinators, QA officers and administrators manage external access");
    if (i.op === "list")
      return {
        grants: rt.store
          .list<AccessGrant>(
            "access.grants",
            (g) =>
              (!i.actorId || g.actorId === i.actorId) &&
              (!i.activeOnly || (!g.revoked && g.expiresAt > nowIso)),
          )
          .map((x) => x.doc)
          .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt)),
      };
    if (i.op === "revoke") {
      const g = rt.store.get<AccessGrant>("access.grants", i.grantId);
      if (!g) throw notFound("grant not found");
      if (g.revoked) throw conflict("already revoked");
      ensure(i.reason.trim().length >= 5, "give a reason");
      rt.store.put("access.grants", g.id, {
        ...g,
        revoked: true,
        revokedAt: nowIso,
        revokedBy: ctx.actor.id,
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "access.revoked",
        entity: "access_grant",
        entityId: g.id,
        data: { reason: i.reason },
      });
      rt.bus.publish("access.revoked", { grantId: g.id, userId: g.actorId });
      return { revoked: true };
    }
    ensure(i.days >= 1 && i.days <= 90, "access lasts 1-90 days");
    ensure(i.portfolioIds.length >= 1 && i.portfolioIds.length <= 200, "name 1-200 portfolios");
    ensure(i.reason.trim().length >= 10, "state why access is needed");
    ensure(i.actorId !== ctx.actor.id, "you cannot grant access to yourself");
    const ps = i.portfolioIds.map((id) => rt.store.get<PortfolioDoc>(C.portfolio, id));
    const missing = i.portfolioIds.filter((_, k) => !ps[k]);
    if (missing.length) throw notFound(`portfolios not found: ${missing.slice(0, 5).join(", ")}`);
    if (ps.some((p) => p!.learnerId === i.actorId))
      throw forbidden("a reviewer cannot be given access to their own portfolio");
    const id = `AG-${String(rt.store.nextSeq("access.seq")).padStart(6, "0")}`;
    const g: AccessGrant = {
      id,
      actorId: i.actorId,
      role: i.role,
      portfolioIds: [...new Set(i.portfolioIds)],
      grantedBy: ctx.actor.id,
      grantedAt: nowIso,
      expiresAt: new Date(now.getTime() + i.days * 86400000).toISOString(),
      reason: i.reason.trim(),
    };
    rt.store.put("access.grants", id, g);
    rt.audit({
      actor: ctx.actor.id,
      action: "access.granted",
      entity: "access_grant",
      entityId: id,
      data: { to: i.actorId, role: i.role, portfolios: g.portfolioIds.length, days: i.days },
    });
    rt.bus.publish("access.granted", { grantId: id, userId: i.actorId, expiresAt: g.expiresAt });
    return { grant: g };
  },
);
