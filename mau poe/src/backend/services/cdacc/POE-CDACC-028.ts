import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    steps: Array<{
      id: string;
      label: string;
      ownerId: string;
      done: boolean;
      completedOn?: string;
      evidenceRef?: string;
    }>;
    submissionConfirmed: boolean;
    reference?: string;
  },
  { progressPct: number; remaining: string[]; canRecordReference: boolean; wording: string }
>(
  {
    code: "POE-CDACC-028",
    name: "Support a documented manual submission process if no approved API is available",
    roles: ["registrar", "centre_manager", "programme_coordinator"],
  },
  ({ steps, submissionConfirmed, reference }) => {
    const rem = steps.filter((s) => !s.done).map((s) => s.id);
    ensure(
      !reference || submissionConfirmed,
      "a submission reference can only be recorded after confirmed submission",
    );
    const can = submissionConfirmed && !rem.length;
    return {
      progressPct: steps.length
        ? Math.round(((steps.length - rem.length) / steps.length) * 1000) / 10
        : 100,
      remaining: rem,
      canRecordReference: can,
      wording: submissionConfirmed
        ? "Submitted manually and confirmed by the recipient"
        : "Prepared for manual submission - not yet submitted",
    };
  },
);
