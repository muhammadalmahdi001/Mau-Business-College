import { defineService } from "../../core/service";
import { Problems, daysBetween } from "../../core/validate";
export default defineService<
  {
    booking: {
      reference: string;
      candidateRef: string;
      trade: string;
      seriesId: string;
      testDate: string;
      centreId: string;
    };
    existing: Array<{
      reference: string;
      candidateRef: string;
      trade: string;
      seriesId: string;
      status: string;
    }>;
    rules: { referencePattern: string; minNoticeDays: number };
    asOf: string;
  },
  { valid: boolean; problems: string[]; duplicateOf?: string }
>(
  {
    code: "POE-NITA-011",
    name: "Support applicable trade-testing booking references",
    roles: ["centre_manager", "registrar"],
  },
  ({ booking: b, existing, rules, asOf }) => {
    const p = new Problems();
    p.check(
      new RegExp(rules.referencePattern).test(b.reference),
      "booking reference does not match the configured pattern (references must be copied from the official booking, never generated)",
    );
    const dupRef = existing.find((e) => e.reference === b.reference);
    p.check(!dupRef, "reference already used");
    const dup = existing.find(
      (e) =>
        e.status !== "cancelled" &&
        e.candidateRef === b.candidateRef &&
        e.trade === b.trade &&
        e.seriesId === b.seriesId,
    );
    p.check(!dup, "candidate already booked for this trade in this series");
    p.check(
      daysBetween(asOf, b.testDate) >= rules.minNoticeDays,
      `bookings need ${rules.minNoticeDays} days notice`,
    );
    return { valid: p.ok, problems: p.list, duplicateOf: (dupRef ?? dup)?.reference };
  },
);
