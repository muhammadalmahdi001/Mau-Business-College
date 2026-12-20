import { defineService } from "../../core/service";
import { reflect, type ReflectionIn } from "./reflection-core";
/** Allow learners to identify further development needs. Needs 25-400 words and a concrete, specific answer; placeholders are sent back with advice. */
export default defineService<ReflectionIn, any>(
  {
    code: "POE-REF-007",
    name: "Allow learners to identify further development needs",
    roles: ["student", "trainer", "internal_assessor"],
  },
  (i, ctx) =>
    reflect(
      "development_needs",
      {
        minWords: 25,
        maxWords: 400,
        prompt: "Which skill or knowledge do you need to build next, and how will you do it?",
        mustMention: [
          {
            pattern:
              /\b(practice|practise|training|course|learn|mentor|supervisor|study|ask|workshop|attend|read)\b/i,
            hint: "say how you will build it (practice, course, mentor…)",
          },
        ],
        avoid: [
          {
            pattern: /^\s*(everything|nothing|all of it)\b/i,
            hint: 'name a specific skill rather than "everything" or "nothing"',
          },
        ],
      },
      i,
      ctx,
    ),
);
