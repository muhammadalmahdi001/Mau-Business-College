import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface ObservedCriterion {
  criterionId: string;
  result: "observed" | "not_observed" | "not_applicable";
  note?: string;
}
export interface ObservationRecord {
  id: string;
  learnerId: string;
  observerId: string;
  startedAt: string;
  endedAt: string;
  setting: string;
  items: ObservedCriterion[];
  observerSigned: boolean;
  learnerAcknowledged: boolean;
}
export interface ObservationRecordOutput {
  valid: boolean;
  problems: string[];
  observed: string[];
  notObserved: string[];
  durationMin: number;
}

/** Validates a completed observation record: observer identity, times, a note for every gap, and both signatures. */
export default defineService<
  { record: ObservationRecord; criterionIds: string[] },
  ObservationRecordOutput
>(
  {
    code: "POE-ASMT-027",
    name: "Support observation records",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "attachment_supervisor"],
  },
  ({ record, criterionIds }, ctx) => {
    ensure(
      isoOk(record.startedAt) && isoOk(record.endedAt),
      "observation times must be valid dates",
    );
    const problems: string[] = [];
    if (ctx.actor.id !== record.observerId)
      problems.push("the record must be completed by the observer");
    if (record.observerId === record.learnerId)
      problems.push("observer and learner are the same person");
    const durationMin = Math.round(
      (Date.parse(record.endedAt) - Date.parse(record.startedAt)) / 60000,
    );
    if (durationMin <= 0) problems.push("observation ended before it started");
    const listed = record.items.map((i) => i.criterionId);
    criterionIds
      .filter((c) => !listed.includes(c))
      .forEach((c) => problems.push(`criterion ${c} has no recorded result`));
    listed
      .filter((c) => !criterionIds.includes(c))
      .forEach((c) => problems.push(`criterion ${c} is not part of this assessment`));
    listed
      .filter((c, i) => listed.indexOf(c) !== i)
      .forEach((c) => problems.push(`criterion ${c} is recorded twice`));
    record.items
      .filter((i) => i.result !== "observed" && (i.note ?? "").trim().length < 10)
      .forEach((i) =>
        problems.push(
          `criterion ${i.criterionId}: explain why it was ${i.result.replace("_", " ")} (10+ characters)`,
        ),
      );
    if (!record.observerSigned) problems.push("observer has not signed");
    if (!record.learnerAcknowledged) problems.push("learner has not acknowledged the record");
    return {
      valid: problems.length === 0,
      problems,
      observed: record.items.filter((i) => i.result === "observed").map((i) => i.criterionId),
      notObserved: record.items
        .filter((i) => i.result === "not_observed")
        .map((i) => i.criterionId),
      durationMin: Math.max(0, durationMin),
    };
  },
);
