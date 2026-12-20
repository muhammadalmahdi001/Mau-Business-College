import { defineService } from "../../core/service";
import { annotate, type AnnotationIn } from "./annotation-core";
/** Learner annotations and reflective notes on their own evidence: owner only, editable until submission (every edit kept as history), length-limited, markup stripped, and never visible to other learners. After submission the learner may add a dated addendum but cannot change what was there when it was submitted. */
export default defineService<AnnotationIn, any>(
  {
    code: "POE-FOL-011",
    name: "Support learner annotations and reflective notes",
    roles: ["student"],
  },
  (i, ctx) => annotate("learner", i, ctx),
);
