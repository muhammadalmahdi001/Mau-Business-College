import { defineService } from "../../core/service";
import { reflect, type ReflectionIn } from "./reflection-core";
/** Allow learners to explain the methods used. Needs 40-500 words and a concrete, specific answer; placeholders are sent back with advice. */
export default defineService<ReflectionIn, any>(
  {
    code: "POE-REF-003",
    name: "Allow learners to explain the methods used",
    roles: ["student", "trainer", "internal_assessor"],
  },
  (i, ctx) =>
    reflect(
      "methods",
      {
        minWords: 40,
        maxWords: 500,
        prompt: "Which steps, tools or standards did you use, and why those?",
        mustMention: [
          {
            pattern: /\b(because|so that|in order to|to ensure|since)\b/i,
            hint: "give a reason for at least one choice (because…, so that…)",
          },
        ],
        avoid: [
          {
            pattern: /^\s*(as normal|as usual|the usual way)\b/i,
            hint: 'describe the actual steps and tools instead of "as usual"',
          },
        ],
      },
      i,
      ctx,
    ),
);
