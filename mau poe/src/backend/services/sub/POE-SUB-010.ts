import { defineService, ensure } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
/** Submission: freezes a snapshot (content hash over ordered evidence + hashes) and issues a receipt. Learner may only submit own portfolio. */
export default defineService<
  {
    portfolio: { id: string; learnerId: string; state: string; assemblyVersion: number };
    items: Array<{ evidenceId: string; sha256: string; versionNo: number }>;
    readinessPassed: boolean;
    previousSnapshotVersion?: number;
  },
  {
    snapshot: {
      portfolioId: string;
      submissionNo: number;
      contentSha256: string;
      frozenAt: string;
      itemCount: number;
    };
    receipt: {
      receiptNo: string;
      portfolioId: string;
      submittedBy: string;
      submittedAt: string;
      contentSha256: string;
    };
  }
>(
  {
    code: "POE-SUB-010",
    name: "Generate a submission receipt",
    roles: ["student"],
    covers: ["POE-SUB-007", "POE-SUB-008", "POE-SUB-009", "POE-SUB-016"],
  },
  ({ portfolio: p, items, readinessPassed, previousSnapshotVersion = 0 }, ctx) => {
    ensure(ctx.actor.id === p.learnerId, "learners may only submit their own portfolio");
    ensure(p.state === "active", "portfolio must be active to submit");
    ensure(readinessPassed, "readiness checks have not passed");
    ensure(items.length > 0, "cannot submit an empty portfolio");
    const content = sha256Hex(
      canonicalJson([...items].sort((a, b) => a.evidenceId.localeCompare(b.evidenceId))),
    );
    const at = ctx.now().toISOString();
    const no = previousSnapshotVersion + 1;
    return {
      snapshot: {
        portfolioId: p.id,
        submissionNo: no,
        contentSha256: content,
        frozenAt: at,
        itemCount: items.length,
      },
      receipt: {
        receiptNo: `RCPT-${p.id.slice(-6)}-${String(no).padStart(3, "0")}-${content.slice(0, 8).toUpperCase()}`,
        portfolioId: p.id,
        submittedBy: ctx.actor.id,
        submittedAt: at,
        contentSha256: content,
      },
    };
  },
);
