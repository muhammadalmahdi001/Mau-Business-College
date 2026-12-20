import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    activity: { id: string; completed: boolean; requiresDemonstratedCompetence: boolean };
    assessorReview?: { reviewedBy: string; outcome: string; at: string };
  },
  {
    evidenceStatus: "submitted" | "awaiting_assessor_review" | "reviewed";
    competenceEstablished: boolean;
  }
>(
  {
    code: "POE-VBL-017",
    name: "Prevent simulation completion alone from automatically establishing competence",
    roles: "any",
    covers: ["POE-VBL-016"],
  },
  ({ activity, assessorReview }, ctx) => {
    if (!assessorReview)
      return {
        evidenceStatus: activity.requiresDemonstratedCompetence
          ? "awaiting_assessor_review"
          : "submitted",
        competenceEstablished: false,
      };
    if (assessorReview.reviewedBy === "system" || assessorReview.reviewedBy === "")
      throw forbidden("review must be by a named assessor");
    return { evidenceStatus: "reviewed", competenceEstablished: false };
  },
);
