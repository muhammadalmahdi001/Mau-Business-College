import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface ResubmissionInput {
  portfolioId: string;
  versionNo: number;
  previousVersionNo: number;
  added: string[];
  removed: string[];
  returnedItemsCorrected: string[];
  currentAssessorId: string | null;
  assessorConflicted: boolean;
  coordinatorId: string;
}
export interface ResubmissionNotice {
  to: string;
  reassigned: boolean;
  subject: string;
  body: string;
  dedupeKey: string;
  priority: "normal" | "high";
}

/** Tells the reviewer a portfolio has been resubmitted and what changed; goes to the coordinator when there is no assessor or they are conflicted. */
export default defineService<ResubmissionInput, ResubmissionNotice>(
  {
    code: "POE-SUB-021",
    name: "Notify reviewers when resubmissions arrive",
    roles: ["system_admin", "programme_coordinator", "student"],
  },
  (i) => {
    ensure(i.versionNo > i.previousVersionNo, "a resubmission must have a higher version number");
    const toCoordinator = !i.currentAssessorId || i.assessorConflicted;
    const changed = i.added.length + i.removed.length + i.returnedItemsCorrected.length;
    const body = [
      `Portfolio ${i.portfolioId} was resubmitted as version ${i.versionNo} (previous: ${i.previousVersionNo}).`,
      `Corrected items: ${i.returnedItemsCorrected.length}; added: ${i.added.length}; removed: ${i.removed.length}.`,
      ...(toCoordinator ? ["No eligible assessor is assigned; please assign one."] : []),
      ...(changed === 0 ? ["No evidence changed since the last version."] : []),
    ].join("\n");
    return {
      to: toCoordinator ? i.coordinatorId : i.currentAssessorId!,
      reassigned: toCoordinator,
      subject: `Resubmission: ${i.portfolioId} v${i.versionNo}`,
      body,
      dedupeKey: sha256Hex(`${i.portfolioId}|${i.versionNo}`).slice(0, 24),
      priority: i.returnedItemsCorrected.length > 0 ? "high" : "normal",
    };
  },
);
