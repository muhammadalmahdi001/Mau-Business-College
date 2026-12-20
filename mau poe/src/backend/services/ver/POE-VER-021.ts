import { defineService } from "../../core/service";

export type VerificationEventKind =
  | "sampled"
  | "findings_recorded"
  | "escalated"
  | "resolved"
  | "confirmed"
  | "amended";
export interface VerificationEvent {
  at: string;
  portfolioId: string;
  verifierId: string;
  assessorId: string;
  kind: VerificationEventKind;
  note?: string;
}
export interface VerificationHistoryOutput {
  status: "not_sampled" | "in_verification" | "escalated" | "confirmed" | "amended";
  violations: string[];
  timeline: Array<{ at: string; kind: string; by: string }>;
  independentThroughout: boolean;
  daysOpen: number | null;
}

const NEEDS_PRIOR: Record<VerificationEventKind, VerificationEventKind[] | null> = {
  sampled: null,
  findings_recorded: ["sampled"],
  escalated: ["findings_recorded"],
  resolved: ["escalated"],
  confirmed: ["sampled", "resolved"],
  amended: ["findings_recorded", "resolved"],
};

/** Reconstructs a portfolio's verification history and checks that its steps follow a legitimate order and the verifier was never the assessor. */
export default defineService<
  { events: VerificationEvent[]; asOf?: string },
  VerificationHistoryOutput
>(
  {
    code: "POE-VER-021",
    name: "Preserve verification history",
    roles: ["internal_verifier", "external_verifier", "qa_officer", "auditor"],
  },
  ({ events, asOf }, ctx) => {
    const ordered = [...events].sort((a, b) => a.at.localeCompare(b.at));
    const violations: string[] = [];
    const seen: VerificationEventKind[] = [];
    let independent = true;
    for (const e of ordered) {
      if (e.verifierId === e.assessorId) {
        independent = false;
        violations.push(
          `${e.at.slice(0, 10)} ${e.kind}: verifier ${e.verifierId} is also the assessor`,
        );
      }
      const need = NEEDS_PRIOR[e.kind];
      if (need && !need.some((n) => seen.includes(n)))
        violations.push(`${e.at.slice(0, 10)} ${e.kind}: requires an earlier ${need.join(" or ")}`);
      seen.push(e.kind);
    }
    const last = ordered[ordered.length - 1];
    const lastKind = last?.kind;
    const closed = lastKind === "confirmed" || lastKind === "amended";
    const status = !last
      ? "not_sampled"
      : lastKind === "confirmed"
        ? "confirmed"
        : lastKind === "amended"
          ? "amended"
          : lastKind === "escalated"
            ? "escalated"
            : "in_verification";
    return {
      status,
      violations,
      timeline: ordered.map((e) => ({ at: e.at, kind: e.kind, by: e.verifierId })),
      independentThroughout: independent,
      daysOpen:
        last && !closed
          ? Math.floor(
              (Date.parse(asOf ?? ctx.now().toISOString()) - Date.parse(ordered[0].at)) / 86400000,
            )
          : null,
    };
  },
);
