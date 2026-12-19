// A44 DEV011 — test-data generation: repeatable fake students, courses and scores from a seed (same seed, same data), with obvious sandbox e-mail addresses so test records are never mistaken for real ones.
import { generateTestData, testDataProblems } from "./a44-dev-rules.js";
import { fail, mustBeDev, asTableOf, type Actor } from "./a44-kit.js";

export async function generate(
  actor: Actor,
  seed: string,
  counts: { students?: number; courses?: number },
) {
  mustBeDev(actor);
  const p = testDataProblems(counts);
  if (p.length) fail(400, p[0]);
  if (!seed.trim() || seed.length > 60) fail(400, "Give a seed of 1 to 60 characters.");
  const d = generateTestData(seed.trim(), counts);
  return {
    seed: d.seed,
    students: d.students.length,
    courses: d.courses.length,
    scores: d.scores.length,
    sample: {
      students: d.students.slice(0, 5),
      courses: d.courses.slice(0, 3),
      scores: d.scores.slice(0, 5),
    },
  };
}
export async function table(
  actor: Actor,
  seed: string,
  counts: { students?: number; courses?: number },
  which: "students" | "courses" | "scores",
) {
  mustBeDev(actor);
  const d = generateTestData(seed, counts);
  const cols = {
    students: [
      ["regNo", "Reg no"],
      ["fullName", "Name"],
      ["email", "Email"],
      ["intake", "Intake"],
    ],
    courses: [
      ["code", "Code"],
      ["title", "Title"],
      ["credits", "Credits"],
    ],
    scores: [
      ["regNo", "Reg no"],
      ["course", "Course"],
      ["cat", "CAT /30"],
      ["exam", "Exam /70"],
    ],
  }[which];
  return asTableOf(
    `dev-test-${which}`,
    `Test ${which}`,
    cols.map(([key, label]) => ({ key, label })),
    d[which] as unknown as Record<string, unknown>[],
    "Generated test data. Not real people.",
  );
}
