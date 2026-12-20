import { defineService } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";

export interface AppealFile {
  appealId: string;
  originalDecision: {
    id: string;
    outcome: string;
    decidedBy: string;
    decidedAt: string;
    sealedSha256: string;
  };
  documents: Array<{ name: string; sha256: string; addedAt: string }>;
  events: Array<{ at: string; kind: string; by: string }>;
  currentDecisionRecord: { id: string; outcome: string; decidedBy: string; decidedAt: string };
}
export interface AppealFileOutput {
  intact: boolean;
  problems: string[];
  originalPreserved: boolean;
  fileSha256: string;
}

/** Verifies an appeal file still holds the original decision unaltered, with documents and events in order, and returns a hash of the whole file for later comparison. */
export default defineService<{ file: AppealFile }, AppealFileOutput>(
  {
    code: "POE-APPEAL-012",
    name: "Preserve the original decision and all appeal records",
    roles: ["qa_officer", "auditor", "registrar", "programme_coordinator"],
  },
  ({ file }) => {
    const problems: string[] = [];
    const o = file.originalDecision;
    const recomputed = sha256Hex(
      canonicalJson({
        id: o.id,
        outcome: o.outcome,
        decidedBy: o.decidedBy,
        decidedAt: o.decidedAt,
      }),
    );
    const originalPreserved = recomputed === o.sealedSha256;
    if (!originalPreserved)
      problems.push("the stored original decision does not match its seal; it has been altered");
    if (file.currentDecisionRecord.id !== o.id)
      problems.push("the current decision record refers to a different decision");
    else if (file.currentDecisionRecord.outcome !== o.outcome)
      problems.push(
        "the live decision no longer shows the original outcome; the change must be a recorded correction, not an overwrite",
      );
    const dated = [...file.events].map((e) => Date.parse(e.at));
    dated.forEach((t, i) => {
      if (i > 0 && t < dated[i - 1]) problems.push(`event ${i + 1} is dated before event ${i}`);
    });
    file.documents.forEach((d, i) => {
      if (!/^[a-f0-9]{64}$/.test(d.sha256)) problems.push(`document ${d.name} has no valid hash`);
      if (file.documents.findIndex((x) => x.sha256 === d.sha256) < i)
        problems.push(`document ${d.name} duplicates an earlier document`);
    });
    return {
      intact: problems.length === 0,
      problems,
      originalPreserved,
      fileSha256: sha256Hex(canonicalJson(file)),
    };
  },
);
