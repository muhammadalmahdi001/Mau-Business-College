import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";
export default defineService<
  {
    assessorId: string;
    submissions: Array<{ portfolioId: string; resubmission: boolean; submittedAt: string }>;
    digestWindowMin: number;
    asOf: string;
    sentDigests: string[];
  },
  {
    send: boolean;
    subject?: string;
    resubmissions: number;
    firstSubmissions: number;
    dedupeKey?: string;
  }
>(
  {
    code: "POE-NOT-007",
    name: "Notify assessors of new submissions",
    roles: "any",
    covers: ["POE-SUB-021"],
  },
  ({ assessorId, submissions, digestWindowMin, asOf, sentDigests }) => {
    const since = new Date(Date.parse(asOf) - digestWindowMin * 60000).toISOString();
    const recent = submissions.filter((s) => s.submittedAt >= since && s.submittedAt <= asOf);
    if (!recent.length) return { send: false, resubmissions: 0, firstSubmissions: 0 };
    const key = sha256Hex(
      assessorId +
        recent
          .map((r) => r.portfolioId + r.submittedAt)
          .sort()
          .join("|"),
    ).slice(0, 24);
    const re = recent.filter((r) => r.resubmission).length;
    return {
      send: !sentDigests.includes(key),
      subject: `${recent.length} new submission(s)${re ? `, ${re} resubmission(s)` : ""}`,
      resubmissions: re,
      firstSubmissions: recent.length - re,
      dedupeKey: key,
    };
  },
);
