import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Timestamps and provenance for one evidence item: what the learner CLAIMED (collected date, source), what the SERVER observed (upload time, hash, scan), and what the file itself says (embedded capture date if present, GPS flag, duration). Flags impossible or suspicious combinations: collected in the future, collected after upload, long delay between collection and upload, embedded date far from the claim, source says "learner" but uploaded by someone else. */
export default defineService<
  { evidenceId: string; maxDelayDays?: number; maxEmbeddedDriftDays?: number },
  {
    claimed: Record<string, unknown>;
    observed: Record<string, unknown>;
    embedded: Record<string, unknown>;
    flags: Array<{ code: string; message: string; severity: "info" | "warn" | "high" }>;
    trustworthy: boolean;
  }
>(
  {
    code: "POE-AUD-005",
    name: "Record timestamps and relevant provenance",
    roles: [
      "internal_assessor",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "auditor",
      "registrar",
      "system_admin",
      "institution_admin",
      "trainer",
      "student",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc & { meta?: Record<string, any>; fileId?: string }>(
      C.evidence,
      i.evidenceId,
    );
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId);
    if (p && p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your evidence");
    const fm = rt.store.get<{ uploadedBy: string; uploadedAt: string; scan: { verdict: string } }>(
      C.fileMeta,
      e.fileId ?? "",
    );
    const flags: Array<{ code: string; message: string; severity: "info" | "warn" | "high" }> = [];
    const day = 86400000;
    const now = ctx.now().getTime();
    const col = Date.parse(e.collectedAt);
    const up = Date.parse(fm?.uploadedAt ?? e.submittedAt ?? "");
    if (col > now + 5 * 60000)
      flags.push({
        code: "collected_in_future",
        message: "the collection date is in the future",
        severity: "high",
      });
    if (!Number.isNaN(up) && col > up + 5 * 60000)
      flags.push({
        code: "collected_after_upload",
        message: "the item claims to be collected after it was uploaded",
        severity: "high",
      });
    if (!Number.isNaN(up) && (up - col) / day > (i.maxDelayDays ?? 60))
      flags.push({
        code: "long_delay",
        message: `uploaded ${Math.round((up - col) / day)} days after it was collected`,
        severity: "warn",
      });
    const emb = e.meta?.capturedAt ?? e.meta?.createdAt;
    if (emb) {
      const d = Math.abs(Date.parse(emb) - col) / day;
      if (d > (i.maxEmbeddedDriftDays ?? 2))
        flags.push({
          code: "embedded_date_differs",
          message: `the file's own date differs from the claimed date by ${Math.round(d)} days`,
          severity: "warn",
        });
    } else
      flags.push({
        code: "no_embedded_date",
        message: "the file carries no capture date, so the claimed date cannot be cross-checked",
        severity: "info",
      });
    if (e.source === "learner" && fm && p && fm.uploadedBy !== p.learnerId)
      flags.push({
        code: "uploader_differs",
        message: "recorded as learner-provided but uploaded by another account",
        severity: "high",
      });
    if (e.meta?.hasGps)
      flags.push({ code: "has_gps", message: "the file contains location data", severity: "info" });
    if (fm?.scan.verdict && fm.scan.verdict !== "clean")
      flags.push({
        code: "scan_not_clean",
        message: `scan verdict: ${fm.scan.verdict}`,
        severity: "high",
      });
    return {
      claimed: { collectedAt: e.collectedAt, source: e.source, title: e.title },
      observed: {
        uploadedAt: fm?.uploadedAt ?? e.submittedAt,
        uploadedBy: fm?.uploadedBy ?? null,
        sha256: e.sha256,
        scan: fm?.scan.verdict ?? e.scanVerdict,
      },
      embedded: {
        capturedAt: emb ?? null,
        hasGps: e.meta?.hasGps ?? null,
        durationSec: e.meta?.durationSec ?? null,
        width: e.meta?.width ?? null,
        height: e.meta?.height ?? null,
      },
      flags,
      trustworthy: !flags.some((f) => f.severity === "high"),
    };
  },
);
