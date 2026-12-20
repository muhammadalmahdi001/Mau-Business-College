import { defineService } from "../../core/service";
import { reflect, type ReflectionIn } from "./reflection-core";
/** Context reflection: where and when the work happened, the setting, the task given and who was present. Needs at least 25 words and a place or setting; vague one-liners are sent back with specific advice. */
export default defineService<ReflectionIn, any>(
  {
    code: "POE-REF-001",
    name: "Allow learners to explain the context of evidence",
    roles: ["student", "trainer", "internal_assessor"],
  },
  (i, ctx) =>
    reflect(
      "context",
      {
        minWords: 25,
        maxWords: 400,
        prompt: "Where and when did this happen, what was the task, and who else was there?",
        mustMention: [
          {
            pattern:
              /\b(at|in|on|during|workshop|site|class|lab|office|farm|kitchen|shop|workplace|school|home)\b/i,
            hint: "say where or in what setting this took place",
          },
        ],
        avoid: [
          {
            pattern: /^\s*(done|n\/a|none|see above)\s*\.?\s*$/i,
            hint: "write about the context, not a placeholder",
          },
        ],
      },
      i,
      ctx,
    ),
);
