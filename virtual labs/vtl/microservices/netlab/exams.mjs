// Timed assessment. A trainer builds an exam from scenarios; a learner starts it once, gets a private broken lab per scenario and a
// deadline; hints are off; when time runs out (or the learner submits) every lab is marked by the same automatic checks, locked, and the
// result is stored. Staff read a gradebook (JSON or CSV). Pure helpers live here; persistence is in ProjectService.
import { need } from "./addr.mjs";
import { toCsv } from "./exports.mjs";

export const EXAM_LIMITS = { scenarios: [1, 8], minutes: [5, 480], title: [5, 100] };

export const validateExam = (e, hasScenario) => {
  need(e && typeof e === "object", "The exam must be a JSON object");
  need(
    typeof e.title === "string" &&
      e.title.length >= EXAM_LIMITS.title[0] &&
      e.title.length <= EXAM_LIMITS.title[1],
    `title must be ${EXAM_LIMITS.title.join("-")} characters`,
  );
  need(
    Array.isArray(e.scenarios) &&
      e.scenarios.length >= EXAM_LIMITS.scenarios[0] &&
      e.scenarios.length <= EXAM_LIMITS.scenarios[1],
    `choose ${EXAM_LIMITS.scenarios.join("-")} scenarios`,
  );
  need(
    new Set(e.scenarios).size === e.scenarios.length,
    "a scenario can appear only once in an exam",
  );
  for (const id of e.scenarios) need(hasScenario(id), `Unknown scenario "${id}"`);
  need(
    Number.isInteger(e.minutes) &&
      e.minutes >= EXAM_LIMITS.minutes[0] &&
      e.minutes <= EXAM_LIMITS.minutes[1],
    `minutes must be ${EXAM_LIMITS.minutes.join("-")}`,
  );
  const pass = e.passMarkPct ?? 50;
  need(Number.isFinite(pass) && pass >= 0 && pass <= 100, "passMarkPct must be 0-100");
  if (e.assignedTo !== undefined)
    need(
      Array.isArray(e.assignedTo) &&
        e.assignedTo.length <= 500 &&
        e.assignedTo.every((x) => /^[A-Za-z0-9._-]{1,64}$/.test(x)),
      "assignedTo must be a list of learner ids",
    );
  return {
    title: e.title,
    scenarios: e.scenarios,
    minutes: e.minutes,
    passMarkPct: pass,
    assignedTo: e.assignedTo ?? [],
    instructions: String(e.instructions ?? "").slice(0, 2000),
  };
};

// grades: [{scenario, title, score, max, passedAll, results:[{id, passed}]}]
export const summariseAttempt = (grades, passMarkPct) => {
  const score = grades.reduce((s, g) => s + g.score, 0);
  const max = grades.reduce((s, g) => s + g.max, 0);
  const percent = max ? Math.round((1000 * score) / max) / 10 : 0;
  return {
    score: Math.round(score * 100) / 100,
    max,
    percent,
    passed: percent >= passMarkPct,
    scenarios: grades.map((g) => ({
      scenario: g.scenario,
      title: g.title,
      score: g.score,
      max: g.max,
      solved: g.passedAll,
    })),
  };
};

export const gradebookCsv = (exam, rows) =>
  toCsv(
    ["Learner", "Status", "Score", "Max", "Percent", "Result", "Minutes used", ...exam.scenarios],
    rows.map((r) => [
      r.learner,
      r.status,
      r.result?.score ?? "",
      r.result?.max ?? "",
      r.result?.percent ?? "",
      r.result ? (r.result.passed ? "PASS" : "FAIL") : "",
      r.minutesUsed ?? "",
      ...exam.scenarios.map((id) => {
        const s = r.result?.scenarios.find((x) => x.scenario === id);
        return s ? `${s.score}/${s.max}` : "";
      }),
    ]),
  );
