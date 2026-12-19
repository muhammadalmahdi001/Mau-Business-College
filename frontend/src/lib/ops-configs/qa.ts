// A34 — quality-assurance operations (QA007,008,009,012,013,014,020,021,022,027,028,029).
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
const KIND = {
  name: "kind",
  label: "Kind",
  type: "select",
  options: [
    "moderation",
    "rubric",
    "resource_quality",
    "accessibility",
    "integrity_policy",
    "course_review",
    "external_examiner",
  ],
} as OpsField;
const SUBJ = {
  name: "subjectType",
  label: "Item type",
  type: "select",
  options: [
    "marking_guide",
    "rubric",
    "lesson",
    "library_resource",
    "question",
    "assessment",
    "policy",
    "course",
  ],
} as OpsField;
const cl = (ex: string) => j("checklist", "Checklist (JSON, true = OK)", ex);
const note = t("note", "Note", { type: "textarea", optional: true });
const change = [
  t("title", "Title"),
  t("summary", "Why (20+ characters)", { type: "textarea" }),
  j("proposal", "New values (JSON)", `{"semester":3}`),
];
const decide = [
  id("Request ID"),
  {
    name: "outcome",
    label: "Decision",
    type: "select",
    options: ["approved", "rejected"],
  } as OpsField,
  note,
];
export const qaOps: OpsConfig = {
  base: "/registry-qa",
  sections: [
    {
      title: "Question-bank quality",
      code: "QA007",
      actions: [
        {
          label: "Unit quality dashboard",
          method: "GET",
          path: "/units/:id/quality",
          fields: [id("Unit ID")],
        },
      ],
    },
    {
      title: "Assign reviewers",
      code: "QA020",
      actions: [
        {
          label: "Assign a reviewer",
          method: "POST",
          path: "/reviews",
          fields: [
            KIND,
            SUBJ,
            t("subjectId", "Item ID (assignment ID for guide/rubric)"),
            t("reviewerId", "Reviewer user ID"),
            { name: "dueAt", label: "Due (default by kind)", type: "datetime", optional: true },
          ],
        },
        {
          label: "Who could review this",
          method: "GET",
          path: "/reviews/eligible",
          fields: [KIND, SUBJ, t("subjectId", "Item ID")],
        },
        {
          label: "Reassign a review",
          method: "POST",
          path: "/reviews/:id/reassign",
          fields: [id("Review ID"), t("reviewerId", "New reviewer user ID")],
        },
        {
          label: "Withdraw a review",
          method: "POST",
          path: "/reviews/:id/withdraw",
          fields: [id("Review ID"), t("reason", "Reason")],
        },
        { label: "My review queue", method: "GET", path: "/reviews/mine" },
        {
          label: "Reviews of an item",
          method: "GET",
          path: "/subjects/:id/reviews",
          fields: [id("Item ID"), SUBJ],
        },
      ],
    },
    {
      title: "Deadlines",
      code: "QA021",
      actions: [
        {
          label: "Set or extend a due date",
          method: "PUT",
          path: "/reviews/:id/due",
          fields: [
            id("Review ID"),
            { name: "dueAt", label: "Due", type: "datetime" },
            t("reason", "Reason (needed to extend)", { optional: true }),
          ],
        },
        { label: "Deadline overview", method: "GET", path: "/reviews/deadlines" },
        { label: "Overdue reviews", method: "GET", path: "/reviews/overdue" },
        { label: "Send reminders now", method: "POST", path: "/reviews/deadlines/sweep" },
      ],
    },
    {
      title: "Comments",
      code: "QA022",
      actions: [
        {
          label: "Comment on an item",
          method: "POST",
          path: "/comments",
          fields: [
            SUBJ,
            t("subjectId", "Item ID"),
            t("reviewId", "Review ID", { optional: true }),
            t("parentId", "Reply to comment ID", { optional: true }),
            t("body", "Comment", { type: "textarea" }),
          ],
        },
        {
          label: "Comment threads",
          method: "GET",
          path: "/comments",
          fields: [SUBJ, t("subjectId", "Item ID")],
        },
        {
          label: "Resolve a thread",
          method: "POST",
          path: "/comments/:id/resolve",
          fields: [id("Comment ID")],
        },
      ],
    },
    {
      title: "Marking guides and rubrics",
      code: "QA008 · QA009",
      actions: [
        {
          label: "Guide moderation pack",
          method: "GET",
          path: "/assignments/:id/guide-moderation",
          fields: [id("Assignment ID")],
        },
        {
          label: "Guide moderation status",
          method: "GET",
          path: "/assignments/:id/guide-moderation/status",
          fields: [id("Assignment ID")],
        },
        {
          label: "Submit a guide moderation",
          method: "POST",
          path: "/reviews/:id/moderation",
          fields: [
            id("Review ID"),
            cl(
              `{"covers_all_outcomes":true,"marks_sum_to_total":true,"model_answers_clear":true,"alternative_answers_considered":true,"consistent_with_rubric":true}`,
            ),
            note,
          ],
        },
        {
          label: "Rubric review pack",
          method: "GET",
          path: "/assignments/:id/rubric-review",
          fields: [id("Assignment ID")],
        },
        {
          label: "Rubric review status",
          method: "GET",
          path: "/assignments/:id/rubric-review/status",
          fields: [id("Assignment ID")],
        },
        {
          label: "Submit a rubric review",
          method: "POST",
          path: "/reviews/:id/rubric",
          fields: [
            id("Review ID"),
            cl(
              `{"criteria_observable":true,"levels_distinct":true,"weights_balanced":true,"aligned_to_outcomes":true,"understandable_to_learners":true}`,
            ),
            note,
          ],
        },
      ],
    },
    {
      title: "Learning resources and accessibility",
      code: "QA012 · QA013",
      actions: [
        {
          label: "Resource quality check",
          method: "GET",
          path: "/resources/:id/quality",
          fields: [
            id("Lesson or resource ID"),
            {
              name: "subjectType",
              label: "Type",
              type: "select",
              options: ["lesson", "library_resource"],
            } as OpsField,
          ],
        },
        {
          label: "Submit a resource review",
          method: "POST",
          path: "/reviews/:id/resource",
          fields: [
            id("Review ID"),
            cl(
              `{"accurate":true,"current":true,"copyright_cleared":true,"aligned_to_outcomes":true,"well_structured":true}`,
            ),
            note,
          ],
        },
        {
          label: "Lessons without a current review",
          method: "GET",
          path: "/courses/:id/unreviewed-lessons",
          fields: [id("Course ID")],
        },
        {
          label: "Submit an accessibility review",
          method: "POST",
          path: "/reviews/:id/accessibility",
          fields: [
            id("Review ID"),
            cl(
              `{"text_alternatives":true,"readable_structure":true,"contrast_and_colour":true,"captions_or_transcripts":true,"keyboard_and_screen_reader":true}`,
            ),
            j(
              "findings",
              "Findings (JSON)",
              `[{"item":"Figure 2 has no alt text","severity":"major"}]`,
            ),
            note,
          ],
        },
        {
          label: "Mark a finding fixed",
          method: "POST",
          path: "/reviews/:id/accessibility/findings/:index",
          fields: [
            id("Review ID"),
            t("index", "Finding number (from 0)"),
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["fixed", "accepted"],
            } as OpsField,
            t("note", "What was done"),
          ],
        },
        {
          label: "Re-verify and close",
          method: "POST",
          path: "/reviews/:id/accessibility/reverify",
          fields: [id("Review ID")],
        },
        { label: "Accessibility backlog", method: "GET", path: "/accessibility/backlog" },
      ],
    },
    {
      title: "Integrity policy",
      code: "QA014",
      actions: [
        { label: "Policy review cycle", method: "GET", path: "/policies/cycle" },
        {
          label: "Submit a policy review",
          method: "POST",
          path: "/reviews/:id/policy",
          fields: [
            id("Review ID"),
            cl(
              `{"definitions_clear":true,"penalties_proportionate":true,"appeals_route_stated":true,"evidence_standard_stated":true,"consistent_with_regulator":true}`,
            ),
            note,
          ],
        },
        {
          label: "Review history of a policy",
          method: "GET",
          path: "/policies/:id/history",
          fields: [id("Policy ID")],
        },
      ],
    },
    {
      title: "Change approvals",
      code: "QA027 · QA028 · QA029",
      actions: [
        {
          label: "Require approval for a kind of change",
          method: "PUT",
          path: "/change-approval/:id/requirement",
          fields: [
            {
              name: "id",
              label: "Kind",
              type: "select",
              options: ["curriculum", "assessment", "course"],
            } as OpsField,
            { name: "required", label: "Required", type: "checkbox" },
          ],
        },
        { label: "Waiting for my decision", method: "GET", path: "/change-approval/waiting" },
        {
          label: "Request a unit (curriculum) change",
          method: "POST",
          path: "/units/:id/change-requests",
          fields: [id("Unit ID"), ...change],
        },
        {
          label: "Unit change requests",
          method: "GET",
          path: "/units/change-requests",
          fields: [
            t("unitId", "Unit ID", { optional: true }),
            t("status", "Status", { optional: true }),
          ],
        },
        {
          label: "Decide a unit change",
          method: "POST",
          path: "/units/change-requests/:id/decide",
          fields: decide,
        },
        {
          label: "Apply an approved unit change",
          method: "POST",
          path: "/units/change-requests/:id/apply",
          fields: [id("Request ID")],
        },
        {
          label: "Request an assessment change",
          method: "POST",
          path: "/assessments/:id/change-requests",
          fields: [id("Assessment ID"), ...change],
        },
        {
          label: "Assessment change requests",
          method: "GET",
          path: "/assessments/change-requests",
          fields: [
            t("assessmentId", "Assessment ID", { optional: true }),
            t("status", "Status", { optional: true }),
          ],
        },
        {
          label: "Decide an assessment change",
          method: "POST",
          path: "/assessments/change-requests/:id/decide",
          fields: decide,
        },
        {
          label: "Apply an approved assessment change",
          method: "POST",
          path: "/assessments/change-requests/:id/apply",
          fields: [id("Request ID")],
        },
        {
          label: "Request a course revision",
          method: "POST",
          path: "/courses/:id/revision-requests",
          fields: [id("Course ID"), ...change],
        },
        {
          label: "Course revision requests",
          method: "GET",
          path: "/courses/revision-requests",
          fields: [
            t("courseId", "Course ID", { optional: true }),
            t("status", "Status", { optional: true }),
          ],
        },
        {
          label: "Decide a course revision",
          method: "POST",
          path: "/courses/revision-requests/:id/decide",
          fields: decide,
        },
        {
          label: "Apply an approved course revision",
          method: "POST",
          path: "/courses/revision-requests/:id/apply",
          fields: [id("Request ID")],
        },
      ],
    },
  ],
};
