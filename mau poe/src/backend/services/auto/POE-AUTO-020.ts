import { buildManifest, type ManifestEntry } from "../../core/manifest";
import { canonicalJson, sha256Hex } from "../../core/hash";
import { conflict, defineService, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { DecisionDoc, EvidenceDoc, PortfolioDoc } from "../../runtime/domain";

/**
 * When a portfolio is verified, prepares (but does NOT send) a signed export manifest: every accepted evidence file with its
 * hash, the decision history as a hashed record, and a Merkle root over everything. Handover to an external body stays a manual,
 * logged step (POE-CDACC-026); this only makes the pack ready and proves what it contained at the time.
 */
export default defineService<
  { portfolioId: string },
  {
    jobId: string;
    manifest: ReturnType<typeof buildManifest>;
    excluded: Array<{ evidenceId: string; reason: string }>;
  }
>(
  {
    code: "POE-AUTO-020",
    name: "Prepare a signed export manifest when a portfolio is verified",
    roles: ["system_admin", "registrar", "programme_coordinator", "institution_admin"],
  },
  ({ portfolioId }, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, portfolioId);
    if (!p) throw notFound(`portfolio ${portfolioId} not found`);
    if (!["verified", "archived"].includes(p.state))
      throw conflict(
        `portfolio is ${p.state}; only verified or archived portfolios can be prepared for export`,
      );
    const excluded: Array<{ evidenceId: string; reason: string }> = [];
    const entries: ManifestEntry[] = [];
    for (const { id, doc: e } of rt.store.list<EvidenceDoc>(
      C.evidence,
      (x) => x.portfolioId === portfolioId,
    )) {
      if (e.status !== "accepted") {
        excluded.push({ evidenceId: id, reason: `status is ${e.status}` });
        continue;
      }
      const meta = e.fileKey ? rt.blobs.head(e.fileKey) : null;
      if (e.fileKey && !meta) {
        excluded.push({ evidenceId: id, reason: "stored file is missing" });
        continue;
      }
      entries.push({
        path: `evidence/${id}/${(e.title || "file").replace(/[^\w.-]+/g, "_")}`,
        sizeBytes: meta?.sizeBytes ?? e.sizeBytes,
        sha256: meta?.sha256 ?? e.sha256,
        kind: e.kind,
      });
    }
    const decisions = rt.store
      .list<DecisionDoc>(C.decision, (d) => d.portfolioId === portfolioId)
      .map((d) => d.doc)
      .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
    const dj = canonicalJson(decisions);
    entries.push({
      path: "decisions.json",
      sizeBytes: Buffer.byteLength(dj),
      sha256: sha256Hex(dj),
      kind: "decision_history",
    });
    const manifest = buildManifest(
      portfolioId,
      entries,
      ctx.now().toISOString(),
      Buffer.from(rt.keys.derive("export-manifest")).toString("hex"),
    );
    const jobId = `X-${portfolioId}-${manifest.merkleRoot.slice(0, 8)}`;
    rt.store.put(C.exportJobs, jobId, {
      jobId,
      portfolioId,
      status: "ready_for_handover",
      manifest,
      excluded,
      preparedAt: ctx.now().toISOString(),
      preparedBy: ctx.actor.id,
    });
    rt.bus.publish("export.prepared", {
      portfolioId,
      jobId,
      files: entries.length - 1,
      learnerId: p.learnerId,
    });
    return { jobId, manifest, excluded };
  },
);
