import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import { grantsFor, type FileMeta } from "../sec/POE-SEC-012";
import sec009 from "../sec/POE-SEC-009";
/** File metadata and permissions live in the database. `get` returns a file's metadata only if the caller may view its portfolio (SEC-009 with real grants) and adds a `access` section: who can read it and why. `forPortfolio` lists files the caller may see. Never returns blob keys to non-admins. */
type In = { op: "get"; fileId: string } | { op: "forPortfolio"; portfolioId: string };
export default defineService<In, any>(
  { code: "POE-STO-003", name: "Keep file metadata and permissions in the database", roles: "any" },
  (i, ctx) => {
    const rt = needRt(ctx);
    const admin = ctx.actor.roles.some((r) => ["system_admin", "institution_admin"].includes(r));
    const now = ctx.now().toISOString();
    const view = (m: FileMeta, p: PortfolioDoc) => ({
      id: m.id,
      name: m.name,
      mime: m.mime,
      sizeBytes: m.sizeBytes,
      evidenceId: m.evidenceId,
      uploadedBy: m.uploadedBy,
      uploadedAt: m.uploadedAt,
      status: m.status,
      scan: m.scan,
      confidential: !!m.confidential,
      ...(admin ? { blobKey: m.blobKey } : {}),
      access: { owner: p.learnerId, assessor: p.assessorId ?? null, trainer: p.trainerId ?? null },
    });
    const can = (p: PortfolioDoc) => {
      try {
        sec009.execute(
          {
            portfolio: { id: p.id, learnerId: p.learnerId, programmeId: p.programmeId },
            action: "view",
            grants: grantsFor(rt, p, ctx.actor.id, now),
            programmeCoordinatorOf: [],
          },
          ctx,
        );
        return true;
      } catch {
        return admin;
      }
    };
    if (i.op === "get") {
      const m = rt.store.get<FileMeta>(C.fileMeta, i.fileId);
      if (!m) throw notFound("file not found");
      const p = rt.store.get<PortfolioDoc>(C.portfolio, m.portfolioId);
      if (!p) throw notFound("portfolio not found");
      if (!can(p)) throw forbidden("access denied");
      if (m.confidential && !admin) throw forbidden("confidential file");
      return { file: view(m, p) };
    }
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (!can(p)) throw forbidden("access denied");
    return {
      files: rt.store
        .list<FileMeta>(
          C.fileMeta,
          (f) =>
            f.portfolioId === p.id &&
            (!f.confidential || admin) &&
            (f.status === "available" || admin),
        )
        .map((x) => view(x.doc, p)),
    };
  },
);
