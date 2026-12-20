import { createHash } from "node:crypto";
import { defineService, ensure, forbidden, needRt, notFound, conflict } from "../../core/service";
import { scanBytes } from "../../core/scan";
import { C } from "../../runtime/collections";
import { reserveStorage } from "../../runtime/limits";
import type { PortfolioDoc } from "../../runtime/domain";
import sec009, { type Grant } from "./POE-SEC-009";
import sec013 from "./POE-SEC-013";
import sec033, { type BreakGlass } from "./POE-SEC-033";

export interface FileMeta {
  id: string;
  blobKey: string;
  name: string;
  mime: string;
  sizeBytes: number;
  portfolioId: string;
  evidenceId?: string;
  uploadedBy: string;
  uploadedAt: string;
  status: "available" | "quarantined";
  scan: { verdict: string; findings: string[] };
  confidential?: boolean;
}

type In =
  | {
      op: "store";
      portfolioId: string;
      evidenceId?: string;
      filename: string;
      mime: string;
      bytes: Uint8Array;
      expectSha256?: string;
      confidential?: boolean;
    }
  | { op: "link"; fileId: string; ttlSec?: number; downloadSecret: string };

/** Who may read a stored file, from the data we hold: owner, assigned assessor, trainer of the learner, sampled verifier, an unexpired external grant, registrar. Confidential files need break-glass (POE-SEC-033). */
export function grantsFor(
  rt: ReturnType<typeof needRt>,
  portfolio: PortfolioDoc,
  actorId: string,
  nowIso: string,
): Grant[] {
  const g: Grant[] = [];
  if (portfolio.assessorId === actorId)
    g.push({ actorId, portfolioId: portfolio.id, role: "internal_assessor", scope: "assigned" });
  if (portfolio.trainerId === actorId)
    g.push({ actorId, portfolioId: portfolio.id, role: "trainer", scope: "assigned" });
  for (const s of rt.store.list<{
    portfolioId?: string;
    decisionId: string;
    verifierId: string | null;
    status: string;
  }>("poe.sample", (x) => x.verifierId === actorId && x.status === "pending")) {
    const d = rt.store.get<{ portfolioId: string }>(C.decision, s.doc.decisionId);
    if (d?.portfolioId === portfolio.id)
      g.push({ actorId, portfolioId: portfolio.id, role: "internal_verifier", scope: "sample" });
  }
  for (const x of rt.store.list<{
    actorId: string;
    portfolioIds: string[];
    role: string;
    expiresAt: string;
    revoked?: boolean;
  }>(
    "access.grants",
    (a) =>
      a.actorId === actorId &&
      !a.revoked &&
      a.expiresAt > nowIso &&
      a.portfolioIds.includes(portfolio.id),
  ))
    g.push({
      actorId,
      portfolioId: portfolio.id,
      role: x.doc.role,
      scope: "external_scoped",
      expiresAt: x.doc.expiresAt,
    });
  return g;
}

/**
 * Protected file storage (POE-SEC-012): files are scanned, encrypted with per-file keys, content-addressed (write-once) and
 * only reachable through a permission-checked, short-lived signed link. `store` refuses infected files, keeps suspicious ones
 * in quarantine (encrypted, unreadable by the learner or assessors) for QA review, and records who uploaded what.
 */
export default defineService<In, any>(
  {
    code: "POE-SEC-012",
    name: "Use protected file storage",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
      "external_assessor",
      "programme_coordinator",
      "registrar",
      "qa_officer",
      "institution_admin",
      "system_admin",
      "attachment_supervisor",
      "employer_rep",
    ],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const nowIso = ctx.now().toISOString();
    if (i.op === "store") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound(`portfolio ${i.portfolioId} not found`);
      const owner = ctx.actor.id === p.learnerId;
      if (
        !owner &&
        !ctx.actor.roles.some((r) =>
          [
            "trainer",
            "attachment_supervisor",
            "employer_rep",
            "system_admin",
            "programme_coordinator",
          ].includes(r),
        )
      )
        throw forbidden("you cannot add files to this portfolio");
      if (["archived", "withdrawn", "verified"].includes(p.state))
        throw conflict(`portfolio is ${p.state}; files cannot be added`);
      ensure(i.bytes.length > 0, "file is empty");
      const scan = scanBytes(i.bytes, i.filename, i.mime);
      if (scan.verdict === "infected")
        return { stored: false, verdict: scan.verdict, findings: scan.findings };
      const hold = reserveStorage(rt, p, i.bytes.length); // refuses at once when a quota or the file-size limit would be broken, and holds the space while this upload finishes so parallel uploads cannot overshoot
      let blob;
      try {
        blob = await rt.blobs.put(i.bytes, { expectSha256: i.expectSha256 });
      } finally {
        hold.release();
      }
      const id = createHash("sha256")
        .update(`${blob.key}|${i.portfolioId}|${i.evidenceId ?? ""}|${ctx.actor.id}|${nowIso}`)
        .digest("hex");
      const meta: FileMeta = {
        id,
        blobKey: blob.key,
        name: i.filename.slice(0, 200),
        mime: scan.detectedMime !== "application/octet-stream" ? scan.detectedMime : i.mime,
        sizeBytes: blob.sizeBytes,
        portfolioId: i.portfolioId,
        evidenceId: i.evidenceId,
        uploadedBy: ctx.actor.id,
        uploadedAt: nowIso,
        status: scan.verdict === "clean" ? "available" : "quarantined",
        scan: { verdict: scan.verdict, findings: scan.findings.map((f) => f.id) },
        confidential: i.confidential,
      };
      rt.store.put(C.fileMeta, id, meta);
      rt.audit({
        actor: ctx.actor.id,
        action: "file.stored",
        entity: "file",
        entityId: id,
        data: { sha256: blob.key, status: meta.status },
      });
      return {
        stored: true,
        fileId: id,
        sha256: blob.key,
        sizeBytes: blob.sizeBytes,
        status: meta.status,
        verdict: scan.verdict,
        findings: scan.findings,
        deduplicated: blob.refs > 1,
      };
    }
    const meta = rt.store.get<FileMeta>(C.fileMeta, i.fileId);
    if (!meta) throw notFound("file not found");
    if (
      meta.status === "quarantined" &&
      !ctx.actor.roles.some((r) => ["qa_officer", "system_admin"].includes(r))
    )
      throw forbidden("this file is held for review");
    let breakGlassId: string | undefined;
    if (meta.confidential) {
      // Only an approved, unexpired break-glass grant issued to THIS person opens a confidential file; the access is logged against the grant.
      const g = rt.store.list<BreakGlass>(
        "sec.breakglass",
        (x) =>
          x.fileId === meta.id &&
          x.requestedBy === ctx.actor.id &&
          ["approved", "used"].includes(x.status) &&
          (x.expiresAt ?? "") > nowIso,
      )[0];
      if (!g)
        throw forbidden("confidential files need an approved break-glass request (POE-SEC-033)");
      breakGlassId = g.id;
    }
    const p = rt.store.get<PortfolioDoc>(C.portfolio, meta.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (!breakGlassId)
      sec009.execute(
        {
          portfolio: { id: p.id, learnerId: p.learnerId, programmeId: p.programmeId },
          action: "download",
          grants: grantsFor(rt, p, ctx.actor.id, nowIso),
          programmeCoordinatorOf: [],
        },
        ctx,
      ); // throws 403 when not allowed; an approved break-glass grant is itself the authorisation for confidential files
    if (breakGlassId)
      sec033.execute({ op: "record_access", id: breakGlassId, action: "download" }, ctx);
    const t = sec013.execute(
      {
        op: "sign",
        secret: i.downloadSecret,
        evidenceId: meta.id,
        versionNo: 1,
        ttlSec: i.ttlSec ?? 120,
      },
      ctx,
    );
    rt.audit({
      actor: ctx.actor.id,
      action: "file.link_issued",
      entity: "file",
      entityId: meta.id,
    });
    return {
      url: `/api/poe/files/${meta.id}?token=${t.token}`,
      expiresAt: t.expiresAt,
      name: meta.name,
      sizeBytes: meta.sizeBytes,
    };
  },
);
