import sec014 from "../sec/POE-SEC-014";
import { conflict, ensure, forbidden, needRt, notFound } from "../../core/service";
import type { Ctx, EvidenceSource } from "../../core/types";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
import sec012 from "../sec/POE-SEC-012";

/** What a kind-specific rule set decides about a file before it is stored. */
export interface KindVerdict {
  problems: string[];
  warnings: string[];
  metadata: Record<string, unknown>;
}
export interface UploadInput {
  portfolioId: string;
  title: string;
  filename: string;
  mime: string;
  bytes: Uint8Array;
  criterionIds?: string[];
  collectedAt?: string;
  source?: EvidenceSource;
  altText?: string;
  transcript?: string;
  captionsVtt?: string;
  contributionStatement?: string;
  individual?: boolean;
  validUntil?: string;
  expectSha256?: string;
  tags?: string[];
}
export interface UploadResult {
  ok: boolean;
  evidenceId?: string;
  status: "submitted" | "rejected" | "quarantined";
  problems: string[];
  warnings: string[];
  metadata: Record<string, unknown>;
  sha256?: string;
  fileId?: string;
  scanFindings?: string[];
}

/**
 * Shared intake path for every kind of evidence upload. Steps: who may add (owner/trainer/supervisor), portfolio is open,
 * kind-specific rules, protected storage (scan + encrypt), then the evidence record and an event. Kind rules live in the
 * dedicated EVID services so each kind of upload is its own feature with its own checks.
 */
export async function runUpload(
  kind: string,
  input: UploadInput,
  ctx: Ctx,
  rules: (i: UploadInput) => KindVerdict,
): Promise<UploadResult> {
  const rt = needRt(ctx);
  ensure(input.title?.trim().length >= 3, "give the evidence a title of at least 3 characters");
  const p = rt.store.get<PortfolioDoc>(C.portfolio, input.portfolioId);
  if (!p) throw notFound(`portfolio ${input.portfolioId} not found`);
  const isOwner = ctx.actor.id === p.learnerId;
  const isHelper = ctx.actor.roles.some((r) =>
    ["trainer", "attachment_supervisor", "employer_rep", "system_admin"].includes(r),
  );
  if (!isOwner && !isHelper)
    throw forbidden("only the learner, their trainer or workplace supervisor can add evidence");
  if (!["draft", "active", "returned"].includes(p.state))
    throw conflict(
      `portfolio is ${p.state}; evidence can only be added while it is draft, active or returned`,
    );
  const v = rules(input) as KindVerdict & { kind?: string };
  kind = v.kind ?? kind;
  {
    const sn = sec014.execute(
      { head: Array.from(input.bytes.subarray(0, 32)), declaredMime: input.mime },
      ctx,
    );
    if (!sn.ok) v.problems.push(...sn.problems);
  } // the declared type must agree with what the bytes really are (POE-SEC-014)
  if (v.problems.length)
    return {
      ok: false,
      status: "rejected",
      problems: v.problems,
      warnings: v.warnings,
      metadata: v.metadata,
    };
  const stored = (await sec012.execute(
    {
      op: "store",
      portfolioId: input.portfolioId,
      filename: input.filename,
      mime: input.mime,
      bytes: input.bytes,
      expectSha256: input.expectSha256,
    },
    ctx,
  )) as any;
  if (!stored.stored) {
    rt.bus.publish("evidence.rejected", {
      portfolioId: input.portfolioId,
      learnerId: p.learnerId,
      reason: "infected",
    });
    return {
      ok: false,
      status: "rejected",
      problems: stored.findings.map((f: any) => f.message),
      warnings: v.warnings,
      metadata: v.metadata,
      scanFindings: stored.findings.map((f: any) => f.id),
    };
  }
  const id = `E-${String(rt.store.nextSeq("evidence.seq")).padStart(7, "0")}`;
  const nowIso = ctx.now().toISOString();
  const quarantined = stored.status === "quarantined";
  const doc: EvidenceDoc = {
    id,
    portfolioId: p.id,
    learnerId: p.learnerId,
    title: input.title.trim(),
    kind,
    mime: input.mime,
    sizeBytes: stored.sizeBytes,
    sha256: stored.sha256,
    collectedAt: input.collectedAt ?? nowIso,
    submittedAt: nowIso,
    status: quarantined ? "rejected" : "submitted",
    source: input.source ?? (isOwner ? "learner" : "trainer"),
    tags: input.tags ?? [],
    criterionIds: input.criterionIds ?? [],
    version: 1,
    validUntil: input.validUntil,
    individual: input.individual,
    contributionStatement: input.contributionStatement,
    altText: input.altText,
    fileKey: stored.sha256,
    scanVerdict: stored.verdict,
    quarantinedReason: quarantined
      ? stored.findings.map((f: any) => f.message).join("; ")
      : undefined,
  };
  (doc as any).meta = v.metadata;
  (doc as any).fileId = stored.fileId;
  if (v.warnings.length) (doc as any).qualityWarning = v.warnings.join("; ");
  rt.store.put(C.evidence, id, doc);
  rt.store.put(C.portfolio, p.id, { ...p, lastActivityAt: nowIso });
  if (quarantined) {
    rt.bus.publish("evidence.quarantined", {
      evidenceId: id,
      portfolioId: p.id,
      learnerId: p.learnerId,
      reason: doc.quarantinedReason,
    });
    return {
      ok: false,
      status: "quarantined",
      evidenceId: id,
      problems: [],
      warnings: v.warnings,
      metadata: v.metadata,
      sha256: stored.sha256,
      fileId: stored.fileId,
      scanFindings: stored.findings.map((f: any) => f.id),
    };
  }
  rt.bus.publish(
    "evidence.accepted",
    { evidenceId: id, portfolioId: p.id, learnerId: p.learnerId, kind },
    { actor: ctx.actor.id, entity: { kind: "evidence", id } },
  );
  return {
    ok: true,
    status: "submitted",
    evidenceId: id,
    problems: [],
    warnings: v.warnings,
    metadata: v.metadata,
    sha256: stored.sha256,
    fileId: stored.fileId,
  };
}
