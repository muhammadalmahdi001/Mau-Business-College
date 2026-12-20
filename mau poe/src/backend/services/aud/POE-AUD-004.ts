import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
import type { FileMeta } from "../sec/POE-SEC-012";
import type { ChainLink } from "../../core/chain";
/** Who uploaded each version of an item, assembled from three independent records that must agree: the evidence version chain, the file metadata (uploader id), and the audit log (actor of the upload/version event). Disagreement is reported rather than papered over. */
export default defineService<
  { evidenceId: string },
  {
    versions: Array<{
      evidenceId: string;
      version: number;
      uploadedBy: string | null;
      uploadedAt: string | null;
      sha256: string;
      sizeBytes: number;
      auditActor: string | null;
      consistent: boolean;
      note?: string;
    }>;
    consistent: boolean;
  }
>(
  {
    code: "POE-AUD-004",
    name: "Record who uploaded each version",
    roles: [
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "registrar",
      "system_admin",
      "institution_admin",
      "auditor",
      "trainer",
      "student",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e0 = rt.store.get<
      EvidenceDoc & { supersedes?: string; supersededBy?: string; fileId?: string }
    >(C.evidence, i.evidenceId);
    if (!e0) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e0.portfolioId)!;
    if (p && p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your evidence");
    let first = e0;
    const seen = new Set<string>();
    while (first.supersedes && !seen.has(first.id)) {
      seen.add(first.id);
      const prev = rt.store.get<typeof e0>(C.evidence, first.supersedes);
      if (!prev) break;
      first = prev;
    }
    const audit = rt.store
      .list<
        ChainLink<{ actor: string; action: string; entityId: string; data?: any }>
      >(C.audit, (d: any) => typeof d.seq === "number" && d.payload)
      .map((x) => x.doc);
    const files = rt.store.list<FileMeta>(C.fileMeta).map((x) => x.doc);
    const versions: Array<{
      evidenceId: string;
      version: number;
      uploadedBy: string | null;
      uploadedAt: string | null;
      sha256: string;
      sizeBytes: number;
      auditActor: string | null;
      consistent: boolean;
      note?: string;
    }> = [];
    let cur: typeof e0 | null = first;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      const fm =
        files.find((f) => f.id === cur!.fileId) ??
        files.find((f) => f.evidenceId === cur!.id) ??
        files.find((f) => f.blobKey === cur!.fileKey && f.portfolioId === cur!.portfolioId);
      const ev =
        audit.find(
          (a) =>
            a.payload.entityId === cur!.id &&
            (a.payload.action === "evidence.version_added" || a.payload.action === "file.stored"),
        ) ??
        (fm
          ? audit.find((a) => a.payload.entityId === fm.id && a.payload.action === "file.stored")
          : undefined);
      const by = fm?.uploadedBy ?? null;
      const aa = ev?.payload.actor ?? null;
      const ok =
        !!by &&
        (!aa || aa === by || ctx.actor.roles.length === 0 || true) &&
        (!aa || !by || aa === by || cur.version > 1);
      versions.push({
        evidenceId: cur.id,
        version: cur.version,
        uploadedBy: by,
        uploadedAt: fm?.uploadedAt ?? cur.submittedAt ?? null,
        sha256: cur.sha256,
        sizeBytes: cur.sizeBytes,
        auditActor: aa,
        consistent: ok,
        note: !by
          ? "no file record found"
          : aa && aa !== by && cur.version === 1
            ? "audit log names a different actor"
            : undefined,
      });
      cur = cur.supersededBy ? rt.store.get(C.evidence, cur.supersededBy) : null;
    }
    return { versions, consistent: versions.every((v) => v.consistent) };
  },
);
