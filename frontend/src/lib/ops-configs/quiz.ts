// A34 — quiz operations (QUIZ004,010,013,025,029,032,038,044,046,049,050,054,057). Paths checked against openapi.json.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
const j = (name: string, label: string, ex: string): OpsField =>
  ({ name, label, type: "json", hint: ex }) as OpsField;
const marks = { name: "marks", label: "Marks", type: "number" } as OpsField;
const bands = j(
  "bands",
  "Bands (JSON)",
  `[{"label":"Fail","min":0,"max":40},{"label":"Pass","min":40,"max":60},{"label":"Credit","min":60,"max":75},{"label":"Distinction","min":75,"max":100}]`,
);
export const quizOps: OpsConfig = {
  base: "/registry-quiz",
  sections: [
    {
      title: "Templates",
      code: "QUIZ004",
      actions: [
        {
          label: "Save a template",
          method: "POST",
          path: "/templates",
          fields: [
            t("name", "Name"),
            j(
              "settings",
              "Settings (JSON)",
              `{"durationMinutes":30,"maxAttempts":2,"gradingMethod":"HIGHEST","resultVisibility":"IMMEDIATE"}`,
            ),
            {
              name: "ruleBlueprint",
              label: "Draw rules (JSON list)",
              type: "json",
              optional: true,
            },
            { name: "diagnostic", label: "Diagnostic", type: "checkbox" },
          ],
        },
        { label: "My templates", method: "GET", path: "/templates" },
        {
          label: "Create a draft quiz from a template",
          method: "POST",
          path: "/templates/:id/instantiate",
          fields: [id("Template ID"), t("courseId", "Course ID"), t("title", "Quiz title")],
        },
        {
          label: "Archive a template",
          method: "DELETE",
          path: "/templates/:id",
          fields: [id("Template ID")],
        },
      ],
    },
    {
      title: "Diagnostic quizzes",
      code: "QUIZ010",
      actions: [
        {
          label: "Make a quiz diagnostic",
          method: "PUT",
          path: "/assessments/:id/diagnostic",
          fields: [
            id("Assessment ID"),
            { name: "weakThreshold", label: "Weak below %", type: "number" },
          ],
        },
        {
          label: "Cohort weak outcomes",
          method: "GET",
          path: "/assessments/:id/diagnostic/cohort",
          fields: [id("Assessment ID")],
        },
        {
          label: "Switch back to graded",
          method: "DELETE",
          path: "/assessments/:id/diagnostic",
          fields: [id("Assessment ID")],
        },
      ],
    },
    {
      title: "Question pools",
      code: "QUIZ013",
      actions: [
        {
          label: "Create a pool",
          method: "POST",
          path: "/units/:id/pools",
          fields: [
            id("Unit ID"),
            t("name", "Pool name"),
            { name: "questionIds", label: "Question IDs", type: "list" },
          ],
        },
        {
          label: "Replace pool questions",
          method: "PUT",
          path: "/pools/:id/questions",
          fields: [id("Pool ID"), { name: "questionIds", label: "Question IDs", type: "list" }],
        },
        {
          label: "Pools in a unit",
          method: "GET",
          path: "/units/:id/pools",
          fields: [id("Unit ID")],
        },
        {
          label: "Check a quiz's draw rules",
          method: "GET",
          path: "/assessments/:id/draw-check",
          fields: [id("Assessment ID")],
        },
        { label: "Archive a pool", method: "DELETE", path: "/pools/:id", fields: [id("Pool ID")] },
      ],
    },
    {
      title: "Drag-and-drop questions",
      code: "QUIZ025",
      actions: [
        {
          label: "Create a drag-and-drop question",
          method: "POST",
          path: "/units/:id/dragdrop-questions",
          fields: [
            id("Unit ID"),
            t("prompt", "Question", { type: "textarea" }),
            marks,
            j(
              "config",
              "Items/targets (JSON)",
              `{"items":["Cat","Oak"],"targets":["Animal","Plant"],"pairs":[{"item":"Cat","target":"Animal"},{"item":"Oak","target":"Plant"}]}`,
            ),
          ],
        },
        {
          label: "Test how an answer scores",
          method: "POST",
          path: "/questions/:id/dragdrop/preview",
          fields: [
            id("Question ID"),
            j("answer", "Answer (JSON)", `{"Cat":"Animal","Oak":"Animal"}`),
          ],
        },
        {
          label: "Item report after a sitting",
          method: "GET",
          path: "/questions/:id/dragdrop/report",
          fields: [id("Question ID")],
        },
      ],
    },
    {
      title: "Code questions",
      code: "QUIZ029",
      actions: [
        {
          label: "Create a code question",
          method: "POST",
          path: "/units/:id/code-questions",
          help: "Tests run only when a code runner is configured; otherwise a rubric suggestion is given and you confirm the mark.",
          fields: [
            id("Unit ID"),
            t("prompt", "Question", { type: "textarea" }),
            marks,
            j(
              "code",
              "Set-up (JSON)",
              `{"language":"python","tests":[{"input":"3","expected":"9"}],"staticChecks":[{"pattern":"def\\\\s+square","description":"defines square()"}]}`,
            ),
          ],
        },
        {
          label: "Marking suggestion for an answer",
          method: "GET",
          path: "/submissions/:id/code/:questionId/suggestion",
          fields: [id("Submission ID"), t("questionId", "Question ID")],
        },
      ],
    },
    {
      title: "Formula questions",
      code: "QUIZ032",
      actions: [
        {
          label: "Preview a formula (nothing saved)",
          method: "POST",
          path: "/formula/preview",
          fields: [
            t("prompt", "Question with {a} {b}", { type: "textarea" }),
            j(
              "formula",
              "Formula (JSON)",
              `{"expr":"a*b","vars":{"a":{"min":2,"max":9,"step":1},"b":{"min":2,"max":9,"step":1}}}`,
            ),
          ],
        },
        {
          label: "Create a formula question",
          method: "POST",
          path: "/units/:id/formula-questions",
          fields: [
            id("Unit ID"),
            t("prompt", "Question", { type: "textarea" }),
            marks,
            j(
              "formula",
              "Formula (JSON)",
              `{"expr":"a*b","vars":{"a":{"min":2,"max":9,"step":1},"b":{"min":2,"max":9,"step":1}},"tolerance":0}`,
            ),
          ],
        },
        {
          label: "What one learner was served",
          method: "GET",
          path: "/questions/:id/formula/served/:userId",
          fields: [id("Question ID"), t("userId", "Learner user ID")],
        },
      ],
    },
    {
      title: "Review policy and feedback timing",
      code: "QUIZ038 · QUIZ044",
      actions: [
        {
          label: "Set the review policy",
          method: "PUT",
          path: "/assessments/:id/review-policy",
          fields: [
            id("Assessment ID"),
            {
              name: "showAnswers",
              label: "Answers",
              type: "select",
              options: ["never", "after_attempt", "after_close"],
              optional: true,
            },
            { name: "showScore", label: "Show score", type: "checkbox" },
            { name: "showFeedback", label: "Show feedback", type: "checkbox" },
          ],
        },
        {
          label: "Current policy",
          method: "GET",
          path: "/assessments/:id/review-policy",
          fields: [id("Assessment ID")],
        },
        {
          label: "Schedule feedback release",
          method: "PUT",
          path: "/assessments/:id/feedback-release",
          fields: [
            id("Assessment ID"),
            { name: "releaseAt", label: "Release at", type: "datetime" },
          ],
        },
        {
          label: "Release feedback now",
          method: "POST",
          path: "/assessments/:id/feedback-release/now",
          fields: [id("Assessment ID")],
        },
        {
          label: "What a learner sees at a time",
          method: "GET",
          path: "/assessments/:id/feedback-preview",
          fields: [
            id("Assessment ID"),
            { name: "at", label: "At", type: "datetime", optional: true },
          ],
        },
        {
          label: "Remove the policy",
          method: "DELETE",
          path: "/assessments/:id/review-policy",
          fields: [id("Assessment ID")],
        },
      ],
    },
    {
      title: "Grade boundaries",
      code: "QUIZ046",
      actions: [
        {
          label: "Set boundaries for a quiz",
          method: "PUT",
          path: "/assessments/:id/grade-boundaries",
          fields: [id("Assessment ID"), t("name", "Set name"), bands],
        },
        {
          label: "Set boundaries for a course",
          method: "PUT",
          path: "/courses/:id/grade-boundaries",
          fields: [id("Course ID"), t("name", "Set name"), bands],
        },
        {
          label: "Boundaries in force",
          method: "GET",
          path: "/assessments/:id/grade-boundaries",
          fields: [id("Assessment ID")],
        },
        {
          label: "Results by band",
          method: "GET",
          path: "/assessments/:id/grade-bands/distribution",
          fields: [id("Assessment ID")],
        },
      ],
    },
    {
      title: "Analysis",
      code: "QUIZ049 · QUIZ050 · QUIZ057",
      actions: [
        {
          label: "Time per question",
          method: "GET",
          path: "/assessments/:id/timing",
          fields: [id("Assessment ID")],
        },
        {
          label: "Slowest learners on a question",
          method: "GET",
          path: "/assessments/:id/timing/:questionId/slowest",
          fields: [id("Assessment ID"), t("questionId", "Question ID")],
        },
        {
          label: "Tag misconceptions on a question",
          method: "PUT",
          path: "/questions/:id/misconceptions",
          fields: [
            id("Question ID"),
            j("tags", "Option → misconception (JSON)", `{"B":"Adds instead of multiplies"}`),
          ],
        },
        {
          label: "Misconceptions in a quiz",
          method: "GET",
          path: "/assessments/:id/misconceptions",
          fields: [id("Assessment ID")],
        },
        {
          label: "Misconceptions in a unit",
          method: "GET",
          path: "/units/:id/misconceptions",
          fields: [id("Unit ID")],
        },
        {
          label: "Connection drops in a quiz",
          method: "GET",
          path: "/assessments/:id/connection-report",
          fields: [id("Assessment ID")],
        },
      ],
    },
  ],
};
