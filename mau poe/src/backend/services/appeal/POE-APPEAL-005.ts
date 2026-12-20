import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface AckInput {
  appealId: string;
  learnerId: string;
  receivedAt: string;
  ackSentAt?: string;
  slaWorkingDays: number;
  holidays?: string[];
}
export interface AckOutput {
  referenceNo: string;
  ackDueBy: string;
  status: "pending" | "sent_on_time" | "sent_late" | "overdue";
  workingDaysTaken: number | null;
}

function workingDaysBetween(fromIso: string, toIso: string, holidays: Set<string>): number {
  let d = new Date(fromIso.slice(0, 10) + "T00:00:00Z");
  const end = new Date(toIso.slice(0, 10) + "T00:00:00Z");
  let n = 0;
  while (d < end) {
    d = new Date(d.getTime() + 86400000);
    const k = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !holidays.has(k)) n++;
  }
  return n;
}
function addWorking(fromIso: string, n: number, holidays: Set<string>): string {
  let d = new Date(fromIso.slice(0, 10) + "T00:00:00Z");
  let left = n;
  while (left > 0) {
    d = new Date(d.getTime() + 86400000);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !holidays.has(d.toISOString().slice(0, 10)))
      left--;
  }
  return d.toISOString().slice(0, 10);
}

/** Gives an appeal a stable reference number and tracks whether the acknowledgement met its working-day deadline. */
export default defineService<{ ack: AckInput }, AckOutput>(
  {
    code: "POE-APPEAL-005",
    name: "Record appeal acknowledgements",
    roles: ["programme_coordinator", "qa_officer", "registrar", "system_admin"],
  },
  ({ ack }, ctx) => {
    ensure(
      ack.slaWorkingDays >= 1,
      "the acknowledgement deadline must be at least one working day",
    );
    const hol = new Set(ack.holidays ?? []);
    const ackDueBy = addWorking(ack.receivedAt, ack.slaWorkingDays, hol);
    const referenceNo = `APL-${ack.receivedAt.slice(0, 4)}-${sha256Hex(`${ack.appealId}|${ack.learnerId}`).slice(0, 6).toUpperCase()}`;
    if (!ack.ackSentAt)
      return {
        referenceNo,
        ackDueBy,
        status: ctx.now().toISOString().slice(0, 10) > ackDueBy ? "overdue" : "pending",
        workingDaysTaken: null,
      };
    const taken = workingDaysBetween(ack.receivedAt, ack.ackSentAt, hol);
    return {
      referenceNo,
      ackDueBy,
      status: taken <= ack.slaWorkingDays ? "sent_on_time" : "sent_late",
      workingDaysTaken: taken,
    };
  },
);
