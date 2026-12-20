import { defineService, ensure } from "../../core/service";
import { words } from "../../core/validate";
export default defineService<
  {
    learnerId: string;
    heldOn: string;
    mode: "in_person" | "phone" | "video";
    durationMin: number;
    identityConfirmed: boolean;
    topics: Array<{ criterionId: string; summary: string; satisfactory: boolean }>;
    learnerAcknowledged: boolean;
  },
  {
    record: {
      learnerId: string;
      heldOn: string;
      mode: string;
      assessorId: string;
      satisfactoryCriteria: string[];
      furtherNeeded: string[];
      at: string;
    };
  }
>(
  {
    code: "POE-ASSR-017",
    name: "Support assessment interview records",
    roles: ["internal_assessor", "rpl_assessor"],
    covers: ["POE-RPL-009"],
  },
  (i, ctx) => {
    ensure(i.identityConfirmed, "identity must be confirmed before the interview");
    ensure(i.durationMin >= 10, "interview too short to be recorded");
    ensure(i.topics.length > 0, "record at least one topic");
    for (const t of i.topics)
      ensure(words(t.summary) >= 10, `${t.criterionId}: summary needs 10+ words`);
    ensure(i.learnerAcknowledged, "learner acknowledgement of the record is required");
    return {
      record: {
        learnerId: i.learnerId,
        heldOn: i.heldOn,
        mode: i.mode,
        assessorId: ctx.actor.id,
        satisfactoryCriteria: i.topics.filter((t) => t.satisfactory).map((t) => t.criterionId),
        furtherNeeded: i.topics.filter((t) => !t.satisfactory).map((t) => t.criterionId),
        at: ctx.now().toISOString(),
      },
    };
  },
);
