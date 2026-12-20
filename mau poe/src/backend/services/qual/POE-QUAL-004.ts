import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Authenticity assessment: an ADVISORY score (0 = no concern, 100 = strong concern) built from independent signals, each with its weight and explanation so an assessor can see why. Signals: the same file appears in another learner's portfolio (exact hash), upload long after collection or collected after upload, claimed date far from the file's own date, uploader differs from the claimed source, scan not clean, GPS present on a workplace claim far from…(not assessed here), missing contribution statement on group work. It NEVER rejects anything; it routes items to human review. */
export default defineService<
  { evidenceId: string },
  {
    score: number;
    level: "low" | "medium" | "high";
    signals: Array<{ code: string; weight: number; detail: string }>;
    reviewRecommended: boolean;
  }
>(
  {
    code: "POE-QUAL-004",
    name: "Assess evidence authenticity",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc & { meta?: Record<string, any>; fileId?: string }>(
      C.evidence,
      i.evidenceId,
    );
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)!;
    if (
      p.assessorId !== ctx.actor.id &&
      ctx.actor.roles.every((r) => ["internal_assessor", "rpl_assessor"].includes(r))
    )
      throw forbidden("only the assigned assessor, verifiers and QA assess authenticity");
    const sig: Array<{ code: string; weight: number; detail: string }> = [];
    const add = (code: string, weight: number, detail: string) =>
      sig.push({ code, weight, detail });
    const day = 86400000;
    const twins = rt.store
      .list<EvidenceDoc>(
        C.evidence,
        (x) => x.sha256 === e.sha256 && x.id !== e.id && x.status !== "superseded",
      )
      .map((x) => x.doc);
    const other = twins.filter((t) => t.learnerId !== e.learnerId);
    if (other.length)
      add(
        "same_file_other_learner",
        45,
        `identical file appears in ${other.length} other learner portfolio(s)`,
      );
    else if (twins.length)
      add("same_file_same_learner", 10, "the same file is attached to more than one item");
    const fm = rt.store.get<{ uploadedAt: string; uploadedBy: string; scan: { verdict: string } }>(
      C.fileMeta,
      e.fileId ?? "",
    );
    const col = Date.parse(e.collectedAt);
    const up = Date.parse(fm?.uploadedAt ?? e.submittedAt ?? "");
    if (!Number.isNaN(up)) {
      if (col > up + 300000)
        add("collected_after_upload", 40, "claimed collection date is after the upload");
      else if ((up - col) / day > 90)
        add(
          "long_upload_delay",
          12,
          `uploaded ${Math.round((up - col) / day)} days after collection`,
        );
    }
    const emb = e.meta?.capturedAt ?? e.meta?.createdAt;
    if (emb && Math.abs(Date.parse(emb) - col) / day > 7)
      add(
        "embedded_date_mismatch",
        25,
        "the file's own date is more than a week from the claimed date",
      );
    if (!emb && ["image", "video", "audio"].includes(e.kind))
      add(
        "no_embedded_date",
        5,
        "no capture date inside the file (often stripped by messaging apps)",
      );
    if (fm && e.source === "learner" && fm.uploadedBy !== p.learnerId)
      add("uploader_mismatch", 30, "marked learner-provided but uploaded by another account");
    if (fm && fm.scan.verdict !== "clean")
      add("scan_not_clean", 35, `scan verdict ${fm.scan.verdict}`);
    if (e.individual === false && !e.contributionStatement?.trim())
      add(
        "no_contribution_statement",
        15,
        "group work without a statement of the learner's own contribution",
      );
    if (e.simulated) add("simulated", 0, "marked simulated; not workplace performance");
    const score = Math.min(
      100,
      sig.reduce((n, s) => n + s.weight, 0),
    );
    return {
      score,
      level: score >= 50 ? "high" : score >= 20 ? "medium" : "low",
      signals: sig.sort((a, b) => b.weight - a.weight),
      reviewRecommended: score >= 20,
    };
  },
);
