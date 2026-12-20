import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/**
 * Originals are never replaced. `supersede` adds a NEW evidence record (version n+1, `supersedes` = old id) pointing at a new stored file;
 * the original record and its encrypted blob stay exactly as uploaded, marked `superseded` so reviewers see the history. `replace_in_place`
 * exists only to be refused (and audited), so a UI or integration that tries it gets a clear answer. Once an assessor has decided on
 * evidence, even supersede is refused: the learner adds new evidence instead.
 */
type In =
  | { op: "supersede"; evidenceId: string; newFileId: string; title?: string; reason: string }
  | { op: "replace_in_place"; evidenceId: string }
  | { op: "history"; evidenceId: string };
export default defineService<In, any>(
  {
    code: "POE-AUD-002",
    name: "Preserve original evidence files",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "registrar",
      "system_admin",
      "institution_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc & { supersededBy?: string; supersedes?: string }>(
      C.evidence,
      i.evidenceId,
    );
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const chain = () => {
      const out: EvidenceDoc[] = [];
      let cur: typeof e | null = e;
      while (cur?.supersedes) cur = rt.store.get(C.evidence, cur.supersedes);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        out.push(cur);
        cur = cur.supersededBy ? rt.store.get(C.evidence, cur.supersededBy) : null;
      }
      return out;
    };
    if (i.op === "history") {
      const staff = ctx.actor.roles.some((r) => r !== "student");
      if (!staff && p.learnerId !== ctx.actor.id) throw forbidden("not your evidence");
      return {
        versions: chain().map((x) => ({
          id: x.id,
          version: x.version,
          sha256: x.sha256,
          sizeBytes: x.sizeBytes,
          status: x.status,
          submittedAt: x.submittedAt,
        })),
      };
    }
    if (i.op === "replace_in_place") {
      rt.audit({
        actor: ctx.actor.id,
        action: "evidence.replace_refused",
        entity: "evidence",
        entityId: e.id,
      });
      throw conflict("original evidence cannot be replaced; add a new version instead");
    }
    if (
      p.learnerId !== ctx.actor.id &&
      !ctx.actor.roles.some((r) => ["trainer", "system_admin"].includes(r))
    )
      throw forbidden("only the learner or their trainer can add a new version");
    if (e.supersededBy) throw conflict("this evidence already has a newer version");
    ensure(i.reason.trim().length >= 5, "say why you are adding a new version");
    if (!["draft", "active", "returned"].includes(p.state))
      throw conflict(`portfolio is ${p.state}`);
    if (
      rt.store.list<{ portfolioId: string; criterionId?: string; status: string }>(
        C.decision,
        (d) => d.portfolioId === p.id && e.criterionIds.includes(d.criterionId ?? ""),
      ).length
    )
      throw conflict(
        "an assessment decision already relies on this evidence; add new evidence instead",
      );
    const f = rt.store.get<{
      id: string;
      blobKey: string;
      sizeBytes: number;
      portfolioId: string;
      name: string;
      mime: string;
      evidenceId?: string;
      status: string;
    }>(C.fileMeta, i.newFileId);
    if (!f || f.portfolioId !== p.id) throw notFound("new file not found in this portfolio");
    ensure(!f.evidenceId, "that file is already attached to evidence");
    ensure(f.status === "available", "that file is not available (it may be held for review)");
    const blob = rt.blobs.head(f.blobKey);
    ensure(!!blob, "stored file missing");
    const nid = `E-${String(rt.store.nextSeq("evidence.seq")).padStart(7, "0")}`;
    const now = ctx.now().toISOString();
    const nv: EvidenceDoc & { supersedes: string } = {
      ...e,
      id: nid,
      title: i.title?.trim() || e.title,
      mime: f.mime,
      sizeBytes: f.sizeBytes,
      sha256: blob!.sha256,
      fileKey: blob!.key,
      submittedAt: now,
      collectedAt: e.collectedAt,
      version: e.version + 1,
      status: "submitted",
      supersedes: e.id,
    } as never;
    (nv as any).fileId = f.id;
    rt.store.transaction((tx) => {
      tx.put(C.evidence, nid, nv);
      tx.put(C.evidence, e.id, { ...e, supersededBy: nid, status: "superseded" as never });
      tx.put(C.fileMeta, f.id, { ...f, evidenceId: nid });
      tx.put(C.portfolio, p.id, { ...p, lastActivityAt: now });
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "evidence.version_added",
      entity: "evidence",
      entityId: nid,
      data: { supersedes: e.id, reason: i.reason, sha256: blob!.sha256 },
    });
    rt.bus.publish(
      "evidence.accepted",
      { evidenceId: nid, portfolioId: p.id, learnerId: p.learnerId, kind: e.kind },
      { actor: ctx.actor.id, entity: { kind: "evidence", id: nid } },
    );
    return { evidenceId: nid, version: nv.version, supersedes: e.id, originalPreserved: true };
  },
);
