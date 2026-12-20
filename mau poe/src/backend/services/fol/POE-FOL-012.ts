import { defineService } from "../../core/service";
import { annotate, type AnnotationIn } from "./annotation-core";
/** Assessor annotations: only the assigned assessor, while the portfolio is under review, never about their own trainee; each note can be hidden from the learner (assessor-only working note) or shared as feedback; edits keep history. */
export default defineService<AnnotationIn, any>(
  {
    code: "POE-FOL-012",
    name: "Support assessor annotations",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "external_assessor",
      "student",
      "internal_verifier",
      "qa_officer",
    ],
  },
  (i, ctx) => annotate("assessor", i, ctx),
);
