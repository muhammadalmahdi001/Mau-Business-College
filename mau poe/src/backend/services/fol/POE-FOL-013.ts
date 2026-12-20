import { defineService } from "../../core/service";
import { annotate, type AnnotationIn } from "./annotation-core";
/** Internal-verifier annotations: only for portfolios in the verifier's sample (or covered by an unexpired external grant); never visible to the learner or to the assessor being verified except through the verification outcome; edits keep history. */
export default defineService<AnnotationIn, any>(
  {
    code: "POE-FOL-013",
    name: "Support internal verifier annotations",
    roles: [
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "programme_coordinator",
      "system_admin",
      "institution_admin",
    ],
  },
  (i, ctx) => annotate("verifier", i, ctx),
);
