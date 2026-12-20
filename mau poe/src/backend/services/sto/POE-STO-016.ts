import { conflict, defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/**
 * Executes an APPROVED disposal (two approvers recorded by POE-SEC-025). Re-checks everything at execution time (state still archived/withdrawn,
 * no legal hold now, retention date reached), then for each evidence file releases the blob reference, writes a tombstone that keeps what the
 * regulator may still need (id, title, kind, sha256, size, dates, "disposed on X under D-…") and removes the content. Decisions and audit stay.
 * Idempotent: a half-finished disposal can be re-run.
 */
export default defineService<
  { disposalId: string },
  {
    disposalId: string;
    portfolioId: string;
    evidenceTombstoned: number;
    blobsReleased: number;
    blobsRemoved: number;
    alreadyDone?: boolean;
  }
>(
  {
    code: "POE-STO-016",
    name: "Support approved disposal workflows",
    roles: ["system_admin", "registrar", "institution_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const d = rt.store.get<{
      id: string;
      portfolioId: string;
      status: string;
      approvals: Array<{ by: string }>;
      retainUntil?: string;
    }>(C.disposal, i.disposalId);
    if (!d) throw notFound("disposal not found");
    if (d.status === "executed")
      return {
        disposalId: d.id,
        portfolioId: d.portfolioId,
        evidenceTombstoned: 0,
        blobsReleased: 0,
        blobsRemoved: 0,
        alreadyDone: true,
      };
    if (d.status !== "approved")
      throw conflict(`disposal is ${d.status}; it needs two approvals first`);
    ensure(new Set(d.approvals.map((a) => a.by)).size >= 2, "two different approvers are required");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, d.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const now = ctx.now().toISOString();
    const hold = rt.store.list<{ scope: string; targetId: string; releasedAt?: string }>(
      C.legalHold,
      (h) =>
        !h.releasedAt &&
        ((h.scope === "portfolio" && h.targetId === p.id) ||
          (h.scope === "learner" && h.targetId === p.learnerId)),
    )[0];
    if (hold) throw conflict(`a legal hold now applies (${hold.id}); disposal stopped`);
    if (!["archived", "withdrawn"].includes(p.state)) throw conflict(`portfolio is ${p.state}`);
    if (d.retainUntil && d.retainUntil > now.slice(0, 10))
      throw conflict(`retention runs until ${d.retainUntil}`);
    const evs = rt.store
      .list<EvidenceDoc & { disposedAt?: string }>(C.evidence, (e) => e.portfolioId === p.id)
      .map((x) => x.doc);
    let tomb = 0,
      released = 0,
      removed = 0;
    rt.store.transaction((tx) => {
      for (const e of evs) {
        if (e.disposedAt) continue;
        if (e.fileKey) {
          const r = rt.blobs.release(e.fileKey);
          released++;
          if (r.removed) removed++;
        }
        for (const f of tx.list<{
          id: string;
          blobKey: string;
          evidenceId?: string;
          portfolioId?: string;
        }>(
          C.fileMeta,
          (m) =>
            m.evidenceId === e.id ||
            m.id === (e as any).fileId ||
            (!!e.fileKey && m.blobKey === e.fileKey && m.portfolioId === e.portfolioId),
        ))
          tx.delete(
            C.fileMeta,
            f.id,
          ); /* a file record may point at its evidence by id, by file id or only by the stored file; all go */
        tx.put(C.evidence, e.id, {
          id: e.id,
          portfolioId: e.portfolioId,
          learnerId: e.learnerId,
          title: e.title,
          kind: e.kind,
          mime: e.mime,
          sizeBytes: e.sizeBytes,
          sha256: e.sha256,
          collectedAt: e.collectedAt,
          submittedAt: e.submittedAt,
          status: "disposed",
          source: e.source,
          tags: [],
          criterionIds: e.criterionIds,
          version: e.version,
          disposedAt: now,
          disposalId: d.id,
        } as unknown as EvidenceDoc);
        tomb++;
      }
      tx.put(C.portfolio, p.id, {
        ...p,
        state: p.state,
        disposedAt: now,
      } as unknown as PortfolioDoc);
      tx.put(C.disposal, d.id, {
        ...d,
        status: "executed",
        executedAt: now,
        executedBy: ctx.actor.id,
      });
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "retention.disposed",
      entity: "portfolio",
      entityId: p.id,
      data: { disposalId: d.id, evidence: tomb, blobsRemoved: removed },
    });
    rt.bus.publish("retention.disposed", { disposalId: d.id, portfolioId: p.id });
    return {
      disposalId: d.id,
      portfolioId: p.id,
      evidenceTombstoned: tomb,
      blobsReleased: released,
      blobsRemoved: removed,
    };
  },
);
