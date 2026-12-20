import { defineService } from "../../core/service";
import { reflect, type ReflectionIn } from "./reflection-core";
/** Allow learners to identify lessons learned. Needs 30-400 words and a concrete, specific answer; placeholders are sent back with advice. */
export default defineService<ReflectionIn, any>(
  {
    code: "POE-REF-005",
    name: "Allow learners to identify lessons learned",
    roles: ["student", "trainer", "internal_assessor"],
  },
  (i, ctx) =>
    reflect(
      "lessons",
      {
        minWords: 30,
        maxWords: 400,
        prompt: "What went well, what did not, and what would you do differently next time?",
        mustMention: [
          {
            pattern: /\b(next time|in future|would|will|should|differently|improve)\b/i,
            hint: "say what you would do differently next time",
          },
        ],
        avoid: [
          {
            pattern: /^\s*(nothing|none|no lessons)\b/i,
            hint: "name at least one thing you learned",
          },
        ],
      },
      i,
      ctx,
    ),
);
