import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface ReturnInput {
  evidence: { id: string; status: string; version: number };
  reasonCodes: string[];
  allowedReasonCodes: string[];
  instruction: string;
  returnedOn: string;
  correctionWorkingDays: number;
  holidays?: string[];
  returnsSoFar: number;
  maxReturns: number;
}
export interface ReturnOutput {
  allowed: boolean;
  problems: string[];
  dueOn: string | null;
  escalateToCoordinator: boolean;
  record: {
    evidenceId: string;
    version: number;
    reasonCodes: string[];
    instruction: string;
    returnNo: number;
  } | null;
}

function addWorkingDays(startIso: string, n: number, holidays: Set<string>): string {
  let d = new Date(startIso.slice(0, 10) + "T00:00:00Z");
  let left = n;
  while (left > 0) {
    d = new Date(d.getTime() + 86400000);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6 && !holidays.has(d.toISOString().slice(0, 10))) left--;
  }
  return d.toISOString().slice(0, 10);
}

/** Returns submitted evidence to the learner for correction with coded reasons and a working-day deadline that skips weekends and holidays. */
export default defineService<ReturnInput, ReturnOutput>(
  {
    code: "POE-ASSR-010",
    name: "Support evidence return for correction",
    roles: ["internal_assessor", "rpl_assessor"],
  },
  (i) => {
    ensure(isoOk(i.returnedOn), "returnedOn must be a valid date");
    ensure(
      i.correctionWorkingDays >= 1 && i.correctionWorkingDays <= 30,
      "correction period must be 1 to 30 working days",
    );
    const problems: string[] = [];
    if (i.evidence.status !== "submitted")
      problems.push(`only submitted evidence can be returned; this item is ${i.evidence.status}`);
    if (i.reasonCodes.length === 0) problems.push("at least one reason code is required");
    i.reasonCodes
      .filter((c) => !i.allowedReasonCodes.includes(c))
      .forEach((c) => problems.push(`reason code '${c}' is not in the approved list`));
    if (i.instruction.trim().length < 20)
      problems.push("tell the learner what to correct (20+ characters)");
    const escalate = i.returnsSoFar + 1 > i.maxReturns;
    if (escalate)
      problems.push(
        `this would be return ${i.returnsSoFar + 1}; the limit is ${i.maxReturns}, so the coordinator must decide`,
      );
    const ok = problems.length === 0;
    return {
      allowed: ok,
      problems,
      dueOn: ok
        ? addWorkingDays(i.returnedOn, i.correctionWorkingDays, new Set(i.holidays ?? []))
        : null,
      escalateToCoordinator: escalate,
      record: ok
        ? {
            evidenceId: i.evidence.id,
            version: i.evidence.version,
            reasonCodes: i.reasonCodes,
            instruction: i.instruction.trim(),
            returnNo: i.returnsSoFar + 1,
          }
        : null,
    };
  },
);
