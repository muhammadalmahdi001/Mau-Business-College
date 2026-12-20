import { defineService } from "../../core/service";
import { reflect, type ReflectionIn } from "./reflection-core";
/** Contribution reflection: what the learner personally did, in the first person, separate from what others did. Rejects text with no first-person action and text written entirely about 'we'. */
export default defineService<ReflectionIn, any>(
  {
    code: "POE-REF-002",
    name: "Allow learners to describe their individual contribution",
    roles: ["student", "trainer", "internal_assessor"],
  },
  (i, ctx) =>
    reflect(
      "contribution",
      {
        minWords: 30,
        maxWords: 400,
        prompt: "What did YOU do yourself? What did others do?",
        mustMention: [{ pattern: /\b(I|my|me)\b/i, hint: "describe your own part using I / my" }],
        avoid: [
          {
            pattern: /^(?!.*\b(I|my|me)\b).*\bwe\b/i,
            hint: 'write about what you did, not only what "we" did',
          },
        ],
      },
      i,
      ctx,
    ),
);
