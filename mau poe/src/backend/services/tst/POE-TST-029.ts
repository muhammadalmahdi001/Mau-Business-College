import { defineService, ensure, forbidden } from "../../core/service";
import type { StandardEntry } from "../../standards/registry";
/** Human-review gate: a regulatory mapping becomes 'verified' only by a named reviewer other than the person who entered it, and a mapping used in exports must be verified. */
export default defineService<
  | { op: "verify"; entry: StandardEntry; enteredBy: string; reviewNote: string }
  | { op: "gate"; entries: StandardEntry[] },
  { entry?: StandardEntry; allVerified?: boolean; unverified?: string[] }
>(
  {
    code: "POE-TST-029",
    name: "Require human review of regulatory mappings",
    roles: ["qa_officer", "institution_admin"],
    covers: ["POE-DOC-013"],
  },
  (i, ctx) => {
    if (i.op === "gate") {
      const u = i.entries
        .filter((e) => e.verificationStatus !== "verified" && !e.supersededBy)
        .map((e) => e.id);
      return { allVerified: u.length === 0, unverified: u };
    }
    if (ctx.actor.id === i.enteredBy)
      throw forbidden("the reviewer must differ from the person who entered the mapping");
    ensure(i.reviewNote.trim().length >= 20, "review note required (min 20 characters)");
    ensure(
      !!i.entry.sourceReference.trim(),
      "cannot verify an entry without an official source reference",
    );
    return {
      entry: {
        ...i.entry,
        verificationStatus: "verified",
        reviewer: ctx.actor.id,
        lastReviewedOn: ctx.now().toISOString().slice(0, 10),
      },
    };
  },
);
