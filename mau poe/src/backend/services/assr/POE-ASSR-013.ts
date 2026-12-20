import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    criterionIds: string[];
    proposedAt: string;
    venue: { id: string; approved: boolean };
    durationMin: number;
    equipmentProvidedByLearner: string[];
    accommodations?: string[];
    asOf: string;
  },
  {
    request: {
      criterionIds: string[];
      proposedAt: string;
      venueId: string;
      durationMin: number;
      noticeDays: number;
      by: string;
    };
  }
>(
  {
    code: "POE-ASSR-013",
    name: "Support requests for practical demonstration",
    roles: ["internal_assessor", "rpl_assessor"],
  },
  (i, ctx) => {
    ensure(i.criterionIds.length > 0, "name criteria");
    ensure(i.venue.approved, "venue must be an approved practical environment");
    ensure(i.durationMin >= 15 && i.durationMin <= 480, "duration 15-480 minutes");
    const notice = Math.floor((Date.parse(i.proposedAt) - Date.parse(i.asOf)) / 86400000);
    ensure(notice >= 3, "at least 3 days notice required");
    return {
      request: {
        criterionIds: i.criterionIds,
        proposedAt: i.proposedAt,
        venueId: i.venue.id,
        durationMin: i.durationMin,
        noticeDays: notice,
        by: ctx.actor.id,
      },
    };
  },
);
