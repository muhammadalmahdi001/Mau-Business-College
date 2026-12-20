import { createHash } from "node:crypto";
import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Integrity verification of everything in a portfolio: for each evidence file, decrypt-and-hash the stored blob in streaming frames, compare with the SHA-256 recorded at upload and with the blob store's own authenticated check, and report files that are missing, altered or recorded inconsistently. Pass `repair: false` (default) — this never changes data. */
export default defineService<
  { portfolioId: string },
  {
    checked: number;
    ok: number;
    problems: Array<{
      evidenceId: string;
      problem: "missing" | "hash_mismatch" | "storage_check_failed" | "no_file";
      detail?: string;
    }>;
    rootHash: string;
  }
>(
  {
    code: "POE-STO-012",
    name: "Include hashes for integrity verification",
    roles: [
      "registrar",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "system_admin",
      "institution_admin",
      "student",
      "internal_assessor",
    ],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const own = p.learnerId === ctx.actor.id;
    if (!own && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    const evs = rt.store
      .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id && !(e as any).disposedAt)
      .map((x) => x.doc)
      .sort((a, b) => a.id.localeCompare(b.id));
    const problems: Array<{
      evidenceId: string;
      problem: "missing" | "hash_mismatch" | "storage_check_failed" | "no_file";
      detail?: string;
    }> = [];
    let ok = 0;
    const leaves: string[] = [];
    for (const e of evs) {
      if (!e.fileKey) {
        problems.push({ evidenceId: e.id, problem: "no_file" });
        continue;
      }
      if (!rt.blobs.head(e.fileKey)) {
        problems.push({ evidenceId: e.id, problem: "missing" });
        continue;
      }
      const chk = await rt.blobs.verify(e.fileKey);
      if (!chk.ok) {
        problems.push({ evidenceId: e.id, problem: "storage_check_failed", detail: chk.reason });
        continue;
      }
      const h = createHash("sha256");
      for await (const c of rt.blobs.read(e.fileKey)) h.update(c);
      const got = h.digest("hex");
      if (got !== e.sha256) {
        problems.push({
          evidenceId: e.id,
          problem: "hash_mismatch",
          detail: `recorded ${e.sha256.slice(0, 12)}…, stored ${got.slice(0, 12)}…`,
        });
        continue;
      }
      ok++;
      leaves.push(got);
    }
    return {
      checked: evs.length,
      ok,
      problems,
      rootHash: createHash("sha256").update(leaves.join("")).digest("hex"),
    };
  },
);
