import { defineService } from "../../core/service";

export interface SubmittedVersion {
  versionNo: number;
  submittedAt: string;
  contentSha256: string;
  evidenceIds: string[];
}
export interface VersionsOutput {
  complete: boolean;
  problems: string[];
  latest: number | null;
  diffs: Array<{
    from: number;
    to: number;
    added: string[];
    removed: string[];
    identical: boolean;
  }>;
}

/** Verifies the stored list of submitted versions is gapless, ordered, never reused, and shows what changed between consecutive submissions. */
export default defineService<
  { versions: SubmittedVersion[]; expectedCount?: number },
  VersionsOutput
>(
  {
    code: "POE-SUB-016",
    name: "Preserve all submitted versions",
    roles: ["internal_assessor", "internal_verifier", "qa_officer", "auditor", "registrar"],
  },
  ({ versions, expectedCount }) => {
    const problems: string[] = [];
    const v = [...versions].sort((a, b) => a.versionNo - b.versionNo);
    v.forEach((x, i) => {
      if (x.versionNo !== i + 1)
        problems.push(`version numbers are not gapless: expected ${i + 1}, found ${x.versionNo}`);
      if (!/^[a-f0-9]{64}$/.test(x.contentSha256))
        problems.push(`version ${x.versionNo} has no valid content hash`);
      if (i > 0 && Date.parse(x.submittedAt) < Date.parse(v[i - 1].submittedAt))
        problems.push(`version ${x.versionNo} is dated before version ${v[i - 1].versionNo}`);
      const dup = v.findIndex((o) => o.contentSha256 === x.contentSha256);
      if (dup !== -1 && dup < i)
        problems.push(
          `version ${x.versionNo} has identical content to version ${v[dup].versionNo}`,
        );
    });
    if (expectedCount !== undefined && v.length !== expectedCount)
      problems.push(
        `${v.length} version(s) stored but ${expectedCount} submissions were recorded; a version may have been deleted`,
      );
    const diffs = v.slice(1).map((x, i) => {
      const p = v[i];
      return {
        from: p.versionNo,
        to: x.versionNo,
        added: x.evidenceIds.filter((e) => !p.evidenceIds.includes(e)).sort(),
        removed: p.evidenceIds.filter((e) => !x.evidenceIds.includes(e)).sort(),
        identical: p.contentSha256 === x.contentSha256,
      };
    });
    return {
      complete: problems.length === 0,
      problems,
      latest: v.length ? v[v.length - 1].versionNo : null,
      diffs,
    };
  },
);
