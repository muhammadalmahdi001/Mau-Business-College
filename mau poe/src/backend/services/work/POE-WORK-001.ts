import { defineService } from "../../core/service";
import { isoOk, DAY } from "../../core/validate";

export interface PlacementRecord {
  id: string;
  learnerId: string;
  employerId: string;
  start: string;
  end: string;
  status: "planned" | "active" | "completed" | "terminated";
}
export interface PlacementLinkOutput {
  linkable: boolean;
  problems: string[];
  dayOfPlacement: number | null;
  daysFromEdge: number | null;
}

/** Decides whether a piece of evidence can be linked to an industrial-attachment placement: same learner, collected during the placement, placement not terminated. */
export default defineService<
  {
    evidence: { id: string; learnerId: string; collectedAt: string };
    placement: PlacementRecord;
    graceDays?: number;
  },
  PlacementLinkOutput
>(
  {
    code: "POE-WORK-001",
    name: "Link evidence to an industrial attachment placement",
    roles: ["student", "trainer", "internal_assessor", "attachment_supervisor"],
  },
  ({ evidence, placement, graceDays = 0 }) => {
    const problems: string[] = [];
    if (evidence.learnerId !== placement.learnerId)
      problems.push("the placement belongs to a different learner");
    if (placement.status === "terminated") problems.push("the placement was terminated");
    if (!isoOk(evidence.collectedAt) || !isoOk(placement.start) || !isoOk(placement.end)) {
      problems.push("a date is invalid");
      return { linkable: false, problems, dayOfPlacement: null, daysFromEdge: null };
    }
    const t = Date.parse(evidence.collectedAt),
      s = Date.parse(placement.start),
      e = Date.parse(placement.end);
    const before = Math.ceil((s - t) / DAY),
      after = Math.ceil((t - e) / DAY);
    if (before > graceDays)
      problems.push(`evidence was collected ${before} day(s) before the placement started`);
    if (after > graceDays)
      problems.push(`evidence was collected ${after} day(s) after the placement ended`);
    const inside = t >= s && t <= e + DAY - 1;
    return {
      linkable: problems.length === 0,
      problems,
      dayOfPlacement: inside ? Math.floor((t - s) / DAY) + 1 : null,
      daysFromEdge: inside ? Math.min(Math.floor((t - s) / DAY), Math.floor((e - t) / DAY)) : null,
    };
  },
);
