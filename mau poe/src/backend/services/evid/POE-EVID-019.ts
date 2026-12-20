import { defineService } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface VblActivity {
  id: string;
  kind: string;
  learnerId: string;
  startedAt: string;
  completedAt: string;
  durationMin: number;
  score?: number;
}
export interface ApprovedVblKind {
  kind: string;
  minDurationMin: number;
  requiresAssessorReview: boolean;
}
export interface VblEvidenceInput {
  activity: VblActivity;
  expectedLearnerId: string;
  approvedKinds: ApprovedVblKind[];
}
export interface VblEvidenceOutput {
  acceptable: boolean;
  problems: string[];
  evidence: {
    externalId: string;
    kind: "vbl_activity";
    source: "vbl";
    simulated: true;
    tags: string[];
    needsAssessorReview: boolean;
  } | null;
}

/** Turns an approved Virtual Business Lab activity into a draft evidence record that is always labelled as simulated. */
export default defineService<VblEvidenceInput, VblEvidenceOutput>(
  {
    code: "POE-EVID-019",
    name: "Capture approved VBL activity records",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "system_admin"],
  },
  ({ activity, expectedLearnerId, approvedKinds }) => {
    const problems: string[] = [];
    const rule = approvedKinds.find((k) => k.kind === activity.kind);
    if (!rule) problems.push(`activity kind '${activity.kind}' is not approved as evidence`);
    if (activity.learnerId !== expectedLearnerId)
      problems.push("activity belongs to a different learner");
    if (!isoOk(activity.startedAt) || !isoOk(activity.completedAt))
      problems.push("activity timestamps are invalid");
    else {
      const wall = (Date.parse(activity.completedAt) - Date.parse(activity.startedAt)) / 60000;
      if (wall < 0) problems.push("activity completed before it started");
      else if (activity.durationMin > wall + 1)
        problems.push(
          `recorded active time ${activity.durationMin} min exceeds elapsed time ${Math.round(wall)} min`,
        );
    }
    if (rule && activity.durationMin < rule.minDurationMin)
      problems.push(
        `activity lasted ${activity.durationMin} min; at least ${rule.minDurationMin} min is required`,
      );
    if (problems.length) return { acceptable: false, problems, evidence: null };
    return {
      acceptable: true,
      problems,
      evidence: {
        externalId: `vbl:${activity.id}:${activity.learnerId}`,
        kind: "vbl_activity",
        source: "vbl",
        simulated: true,
        tags: ["vbl", activity.kind, "simulated"],
        needsAssessorReview: rule!.requiresAssessorReview,
      },
    };
  },
);
