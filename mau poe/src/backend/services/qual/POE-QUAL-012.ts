import { defineService } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface CustodyStep {
  step: number;
  from: string;
  to: string;
  at: string;
  action: "created" | "transferred" | "uploaded" | "copied" | "imported";
  sha256: string;
}
export interface ProvenanceOutput {
  intact: boolean;
  problems: string[];
  origin: string | null;
  currentHolder: string | null;
  hashChanges: number[];
  handlers: string[];
}

/** Verifies the custody chain of an evidence item from original creator to the portfolio: continuity, ordering and unchanged content hash. */
export default defineService<
  { evidenceId: string; chain: CustodyStep[]; expectedSha256?: string },
  ProvenanceOutput
>(
  {
    code: "POE-QUAL-012",
    name: "Record original source and provenance",
    roles: ["internal_assessor", "internal_verifier", "trainer", "qa_officer", "student"],
  },
  ({ chain, expectedSha256 }) => {
    const problems: string[] = [];
    const hashChanges: number[] = [];
    if (chain.length === 0)
      return {
        intact: false,
        problems: ["no provenance recorded"],
        origin: null,
        currentHolder: null,
        hashChanges,
        handlers: [],
      };
    const ordered = [...chain].sort((a, b) => a.step - b.step);
    if (ordered[0].action !== "created" && ordered[0].action !== "imported")
      problems.push(
        "the first step must record how the item came into being (created or imported)",
      );
    ordered.forEach((s, i) => {
      if (s.step !== i + 1) problems.push(`step numbering has a gap at ${s.step}`);
      if (!isoOk(s.at)) problems.push(`step ${s.step} has an invalid time`);
      if (!/^[a-f0-9]{64}$/.test(s.sha256))
        problems.push(`step ${s.step} has no valid content hash`);
      if (i > 0) {
        const p = ordered[i - 1];
        if (s.from !== p.to)
          problems.push(
            `step ${s.step}: handed over by '${s.from}' but the previous holder was '${p.to}'`,
          );
        if (Date.parse(s.at) < Date.parse(p.at))
          problems.push(`step ${s.step} is dated before step ${p.step}`);
        if (s.sha256 !== p.sha256 && s.action !== "copied") {
          hashChanges.push(s.step);
          problems.push(
            `content changed at step ${s.step} (${s.action}) without being recorded as a new version`,
          );
        }
      }
    });
    const last = ordered[ordered.length - 1];
    if (expectedSha256 && last.sha256 !== expectedSha256)
      problems.push("final hash does not match the file now stored");
    return {
      intact: problems.length === 0,
      problems,
      origin: ordered[0].from,
      currentHolder: last.to,
      hashChanges,
      handlers: [...new Set(ordered.flatMap((s) => [s.from, s.to]))],
    };
  },
);
