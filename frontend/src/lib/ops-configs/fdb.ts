// A35 — feedback and surveys (FDB002–FDB025). Staff console + learner forms.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
const sel = (name: string, label: string, options: string[], optional = false): OpsField =>
  ({ name, label, type: "select", options, optional }) as OpsField;
const dt = (name: string, label: string, optional = false): OpsField =>
  ({ name, label, type: "datetime", optional }) as OpsField;
const j = (name: string, label: string, ex: string, optional = false): OpsField =>
  ({ name, label, type: "json", hint: ex, optional }) as OpsField;
const ANS = j("answers", "Answers (JSON)", `[{"questionId":"…","value":4}]`);
const QTYPE = sel("type", "Question type", ["likert", "nps", "single", "multi", "text", "rating"]);
const RES = sel("type", "Resource type", ["lesson", "library_resource"]);
export const feedbackStaffOps: OpsConfig = {
  base: "/registry-fdb",
  sections: [
    {
      title: "Build a survey",
      code: "FDB010 · FDB009",
      actions: [
        { label: "Question types", method: "GET", path: "/question-types" },
        {
          label: "Create a draft survey",
          method: "POST",
          path: "/surveys",
          fields: [
            sel("kind", "Kind", [
              "lesson",
              "trainer",
              "resource",
              "satisfaction",
              "assessment",
              "course",
              "custom",
            ]),
            t("title", "Title"),
            t("courseId", "Course ID", { optional: true }),
            j(
              "questions",
              "Questions (JSON)",
              `[{"type":"likert","prompt":"The pace was right"},{"type":"text","prompt":"Anything else?","required":false}]`,
            ),
          ],
        },
        {
          label: "Preview",
          method: "GET",
          path: "/surveys/:id/preview",
          fields: [id("Survey ID")],
        },
        {
          label: "Add a question",
          method: "POST",
          path: "/surveys/:id/questions",
          fields: [
            id("Survey ID"),
            QTYPE,
            t("prompt", "Question"),
            j("options", "Options (JSON list, single/multi only)", `["Yes","No"]`, true),
          ],
        },
        {
          label: "Remove a question",
          method: "DELETE",
          path: "/questions/:id",
          fields: [id("Question ID")],
        },
        {
          label: "Reorder questions",
          method: "PUT",
          path: "/surveys/:id/order",
          fields: [
            id("Survey ID"),
            j("questionIds", "Question IDs in order (JSON)", `["q1","q2"]`),
          ],
        },
        {
          label: "Save as template",
          method: "POST",
          path: "/surveys/:id/save-template",
          fields: [id("Survey ID"), t("name", "Template name", { optional: true })],
        },
        {
          label: "Templates",
          method: "GET",
          path: "/templates",
          fields: [t("kind", "Kind", { optional: true })],
        },
        {
          label: "New survey from a template",
          method: "POST",
          path: "/templates/:id/clone",
          fields: [
            id("Template ID"),
            t("title", "Title", { optional: true }),
            t("courseId", "Course ID", { optional: true }),
          ],
        },
        {
          label: "Delete a template",
          method: "DELETE",
          path: "/templates/:id",
          fields: [id("Template ID")],
        },
      ],
    },
    {
      title: "Institution survey",
      code: "FDB005",
      actions: [
        {
          label: "Start a satisfaction survey",
          method: "POST",
          path: "/satisfaction",
          fields: [
            t("title", "Title", { optional: true }),
            j("audience", "Who (JSON)", `{"kind":"roles","roles":["STUDENT"]}`),
            dt("opensAt", "Opens", true),
            dt("closesAt", "Closes", true),
            {
              name: "reminderEveryDays",
              label: "Remind every N days",
              type: "number",
              optional: true,
            } as OpsField,
          ],
        },
      ],
    },
    {
      title: "Schedule and reminders",
      code: "FDB011 · FDB012",
      actions: [
        {
          label: "Schedule",
          method: "PUT",
          path: "/surveys/:id/schedule",
          fields: [id("Survey ID"), dt("opensAt", "Opens", true), dt("closesAt", "Closes", true)],
        },
        {
          label: "Publish now",
          method: "POST",
          path: "/surveys/:id/publish",
          fields: [id("Survey ID")],
        },
        {
          label: "Close now",
          method: "POST",
          path: "/surveys/:id/close",
          fields: [id("Survey ID")],
        },
        { label: "Run the open/close sweep", method: "POST", path: "/surveys/sweep" },
        {
          label: "Set reminder interval (days)",
          method: "PUT",
          path: "/surveys/:id/reminders",
          fields: [
            id("Survey ID"),
            { name: "everyDays", label: "Every N days (0 = off)", type: "number" } as OpsField,
          ],
        },
        {
          label: "How many have not answered",
          method: "GET",
          path: "/surveys/:id/outstanding",
          fields: [id("Survey ID")],
        },
        {
          label: "Remind them now",
          method: "POST",
          path: "/surveys/:id/remind",
          fields: [id("Survey ID")],
        },
      ],
    },
    {
      title: "Results, anonymity, export",
      code: "FDB008 · FDB014 · FDB015",
      actions: [
        {
          label: "Results",
          method: "GET",
          path: "/surveys/:id/results",
          fields: [id("Survey ID")],
        },
        {
          label: "Make anonymous (draft only)",
          method: "PUT",
          path: "/surveys/:id/anonymous",
          fields: [
            id("Survey ID"),
            { name: "anonymous", label: "Anonymous", type: "checkbox" } as OpsField,
          ],
        },
        {
          label: "Prove anonymity",
          method: "GET",
          path: "/surveys/:id/anonymity",
          fields: [id("Survey ID")],
        },
        {
          label: "Breakdown (small groups merged)",
          method: "GET",
          path: "/surveys/:id/breakdown",
          fields: [id("Survey ID"), sel("by", "By", ["week", "course"], true)],
        },
        {
          label: "Export (CSV text)",
          method: "GET",
          path: "/surveys/:id/export",
          fields: [id("Survey ID")],
        },
        { label: "Confidentiality levels", method: "GET", path: "/confidentiality" },
        {
          label: "Set confidentiality",
          method: "PUT",
          path: "/surveys/:id/confidentiality",
          fields: [
            id("Survey ID"),
            sel("level", "Level", ["aggregate_only", "comments_to_owner", "comments_to_qa"]),
          ],
        },
        {
          label: "Who can see what",
          method: "GET",
          path: "/surveys/:id/who-can-see",
          fields: [id("Survey ID")],
        },
        {
          label: "Can I read this course's comments",
          method: "GET",
          path: "/courses/:id/comment-access",
          fields: [id("Course ID")],
        },
      ],
    },
    {
      title: "Lesson, trainer, resource and assessment feedback",
      code: "FDB002 · FDB003 · FDB004 · FDB007",
      actions: [
        {
          label: "Lesson feedback results",
          method: "GET",
          path: "/lessons/:id/feedback",
          fields: [id("Lesson ID")],
        },
        {
          label: "Trainer feedback results (course)",
          method: "GET",
          path: "/courses/:id/trainer-feedback",
          fields: [id("Course ID")],
        },
        {
          label: "Resource feedback results",
          method: "GET",
          path: "/resources/:id/feedback",
          fields: [id("Resource ID"), RES],
        },
        { label: "Flagged resources", method: "GET", path: "/resources/flags" },
        {
          label: "Mark a resource's flags resolved",
          method: "POST",
          path: "/resources/:id/flags/resolve",
          fields: [id("Resource ID"), RES],
        },
        {
          label: "Assessment feedback results",
          method: "GET",
          path: "/assessments/:id/survey/summary",
          fields: [id("Assessment ID")],
        },
      ],
    },
    {
      title: "Moderation",
      code: "FDB016",
      actions: [
        {
          label: "Comments to look at",
          method: "GET",
          path: "/moderation/queue",
          fields: [t("courseId", "Course ID", { optional: true })],
        },
        {
          label: "Hide, restore or flag a comment",
          method: "POST",
          path: "/moderation",
          fields: [
            sel("sourceType", "Source", ["course_feedback", "survey_answer"]),
            t("sourceId", "Comment ID"),
            sel("status", "Action", ["hidden", "restored", "flagged"]),
            t("reason", "Reason", { optional: true }),
          ],
        },
      ],
    },
    {
      title: "Feedback to action",
      code: "FDB018 · FDB023",
      actions: [
        {
          label: "Weak spots in a survey",
          method: "GET",
          path: "/surveys/:id/findings",
          fields: [id("Survey ID")],
        },
        {
          label: "Create an action from a finding",
          method: "POST",
          path: "/surveys/:id/actions",
          fields: [
            id("Survey ID"),
            t("title", "Action"),
            t("finding", "Finding it answers"),
            t("ownerUserId", "Owner user ID"),
            dt("dueDate", "Due", true),
            t("courseId", "Course ID", { optional: true }),
          ],
        },
        {
          label: "Actions and loop summary",
          method: "GET",
          path: "/surveys/:id/actions",
          fields: [id("Survey ID")],
        },
        { label: "Nudge overdue actions now", method: "POST", path: "/actions/sweep" },
        {
          label: "Link my reflection to a finding",
          method: "POST",
          path: "/reflections/:id/link",
          fields: [id("Reflection ID"), t("surveyId", "Survey ID"), t("finding", "Finding")],
        },
        { label: "My reflections with findings", method: "GET", path: "/reflections/linked" },
        {
          label: "Was this survey reflected on",
          method: "GET",
          path: "/surveys/:id/reflection-coverage",
          fields: [id("Survey ID")],
        },
      ],
    },
    {
      title: "Course and content review",
      code: "FDB019 · FDB021 · FDB022",
      actions: [
        {
          label: "Course review pack",
          method: "GET",
          path: "/courses/:id/review-pack",
          fields: [id("Course ID")],
        },
        {
          label: "Assign a course review",
          method: "POST",
          path: "/courses/:id/review",
          fields: [id("Course ID"), t("reviewerId", "Reviewer user ID"), dt("dueAt", "Due", true)],
        },
        {
          label: "Submit a course review",
          method: "POST",
          path: "/course-reviews/:id/submit",
          fields: [
            id("Review ID"),
            j(
              "checklist",
              "Checklist (JSON)",
              `{"outcomes_covered":true,"content_current":true,"assessments_aligned":true,"learner_feedback_acted_on":true,"accessible_and_inclusive":true}`,
            ),
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Courses due for review",
          method: "GET",
          path: "/courses-due-for-review",
          fields: [
            {
              name: "months",
              label: "Not reviewed in N months",
              type: "number",
              optional: true,
            } as OpsField,
          ],
        },
        {
          label: "Set a lesson's review date",
          method: "PUT",
          path: "/lessons/:id/review-date",
          fields: [
            id("Lesson ID"),
            dt("reviewDueDate", "Review by"),
            t("reason", "Reason (to extend)", { optional: true }),
          ],
        },
        {
          label: "Lesson reviewed",
          method: "POST",
          path: "/lessons/:id/reviewed",
          fields: [
            id("Lesson ID"),
            {
              name: "nextInMonths",
              label: "Next review in months",
              type: "number",
              optional: true,
            } as OpsField,
          ],
        },
        {
          label: "Reviews due",
          method: "GET",
          path: "/content-reviews/due",
          fields: [
            t("courseId", "Course ID", { optional: true }),
            sel("state", "Show", ["overdue", "due_soon", "ok", "unset"], true),
          ],
        },
        {
          label: "Send outdated-content alerts now",
          method: "POST",
          path: "/content-alerts/sweep",
        },
      ],
    },
    {
      title: "Quality audit trail",
      code: "FDB025",
      actions: [
        {
          label: "Audit trail",
          method: "GET",
          path: "/audit-trail",
          fields: [
            t("prefix", "Action starts with (QA_, SURVEY_, FEEDBACK_ …)", { optional: true }),
            t("entityType", "Entity type", { optional: true }),
            t("limit", "How many", { optional: true }),
          ],
        },
        {
          label: "History of one item",
          method: "GET",
          path: "/audit-trail/entity/:id",
          fields: [id("Item ID"), t("entityType", "Item type")],
        },
        {
          label: "Download as CSV",
          method: "GET",
          path: "/audit-trail/export",
          fields: [t("prefix", "Action starts with", { optional: true })],
        },
      ],
    },
  ],
};
export const feedbackLearnerOps: OpsConfig = {
  base: "/registry-fdb",
  sections: [
    {
      title: "Surveys for me",
      code: "FDB005",
      actions: [
        { label: "Surveys waiting for me", method: "GET", path: "/surveys/mine" },
        {
          label: "Open a survey form",
          method: "GET",
          path: "/surveys/:id/form",
          fields: [id("Survey ID")],
        },
        {
          label: "Answer a survey",
          method: "POST",
          path: "/surveys/:id/respond",
          fields: [id("Survey ID"), ANS],
        },
      ],
    },
    {
      title: "Rate a lesson, trainer or resource",
      code: "FDB002 · FDB003 · FDB004",
      actions: [
        {
          label: "Lesson form",
          method: "GET",
          path: "/lessons/:id/form",
          fields: [id("Lesson ID")],
        },
        {
          label: "Send lesson feedback",
          method: "POST",
          path: "/lessons/:id/feedback",
          fields: [id("Lesson ID"), ANS],
        },
        {
          label: "Trainer form",
          method: "GET",
          path: "/courses/:id/trainer-form",
          fields: [id("Course ID")],
        },
        {
          label: "Send trainer feedback",
          method: "POST",
          path: "/courses/:id/trainer-feedback",
          fields: [id("Course ID"), ANS],
        },
        {
          label: "Resource form",
          method: "GET",
          path: "/resources/:id/form",
          fields: [id("Resource ID"), RES],
        },
        {
          label: "Send resource feedback / report a problem",
          method: "POST",
          path: "/resources/:id/feedback",
          fields: [
            id("Resource ID"),
            RES,
            ANS,
            sel(
              "reason",
              "Problem",
              ["broken_link", "out_of_date", "hard_to_use", "wrong_content"],
              true,
            ),
            t("detail", "Details", { optional: true }),
          ],
        },
      ],
    },
    {
      title: "After an assessment",
      code: "FDB007",
      actions: [
        {
          label: "Feedback form for an assessment I sat",
          method: "GET",
          path: "/assessments/:id/survey",
          fields: [id("Assessment ID")],
        },
        {
          label: "Send assessment feedback",
          method: "POST",
          path: "/assessments/:id/survey",
          fields: [id("Assessment ID"), ANS],
        },
      ],
    },
    {
      title: "My learning experience",
      code: "FDB024",
      actions: [
        { label: "My learning-experience report", method: "GET", path: "/experience-report" },
      ],
    },
  ],
};
