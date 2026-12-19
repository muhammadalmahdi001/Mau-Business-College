// A34 — trainer operations (TRN003,012,015,021,024,027,030,032,036,038,040,042,043,044,045,046,047,049,050).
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
const sel = (name: string, label: string, options: string[], optional = false): OpsField =>
  ({ name, label, type: "select", options, optional }) as OpsField;
const dt = (name: string, label: string, optional = false): OpsField =>
  ({ name, label, type: "datetime", optional }) as OpsField;
const guideItems = j(
  "items",
  "Items (JSON)",
  `[{"text":"Defines the term","guidance":"2 marks for a correct definition","marks":5},{"text":"Gives an example","marks":5}]`,
);
export const trnOps: OpsConfig = {
  base: "/registry-trn",
  sections: [
    {
      title: "My classes, workload and calendar",
      code: "TRN003 · TRN036 · TRN040",
      actions: [
        { label: "My assigned classes", method: "GET", path: "/my-classes" },
        { label: "My workload", method: "GET", path: "/workload" },
        { label: "Compare trainers' workload", method: "GET", path: "/workload/department" },
        {
          label: "My calendar (next days)",
          method: "GET",
          path: "/calendar",
          fields: [t("days", "Days ahead", { optional: true })],
        },
      ],
    },
    {
      title: "Examination permissions",
      code: "TRN012",
      actions: [
        {
          label: "Require permission to create exams",
          method: "PUT",
          path: "/exam-creation/requirement",
          fields: [{ name: "required", label: "Required", type: "checkbox" }],
        },
        {
          label: "Grant a permission",
          method: "POST",
          path: "/permissions",
          fields: [
            t("userId", "Trainer user ID"),
            sel("permission", "Permission", ["exam.create", "exam.publish", "grades.override"]),
            t("courseId", "Course ID (blank = all)", { optional: true }),
            t("reason", "Reason", { optional: true }),
          ],
        },
        {
          label: "Revoke a permission",
          method: "POST",
          path: "/permissions/:id/revoke",
          fields: [id("Permission ID")],
        },
        { label: "My permissions", method: "GET", path: "/permissions/mine" },
        {
          label: "Can I create this exam?",
          method: "GET",
          path: "/permissions/can-create",
          fields: [
            t("courseId", "Course ID"),
            sel("type", "Type", ["FINAL_EXAM", "CAT", "PRACTICAL", "FORMATIVE_QUIZ"]),
          ],
        },
      ],
    },
    {
      title: "Sensitive records",
      code: "TRN050",
      actions: [
        {
          label: "Restrict trainers' access to sensitive records",
          method: "PUT",
          path: "/sensitive-records/restriction",
          fields: [{ name: "restricted", label: "Restricted", type: "checkbox" }],
        },
        {
          label: "Grant time-limited access",
          method: "POST",
          path: "/sensitive-records/grants",
          fields: [
            t("trainerUserId", "Trainer user ID"),
            t("studentId", "Student ID (blank = all)", { optional: true }),
            sel("recordType", "Record type", [
              "accommodation",
              "disciplinary",
              "support_referral",
              "finance",
              "welfare",
            ]),
            t("reason", "Reason (15+ characters)", { type: "textarea" }),
            dt("expiresAt", "Access ends"),
          ],
        },
        {
          label: "Revoke access",
          method: "POST",
          path: "/sensitive-records/grants/:id/revoke",
          fields: [id("Grant ID")],
        },
        {
          label: "Active grants",
          method: "GET",
          path: "/sensitive-records/grants",
          fields: [t("trainerUserId", "Trainer user ID", { optional: true })],
        },
      ],
    },
    {
      title: "Marking guides and bulk grading",
      code: "TRN015 · TRN021",
      actions: [
        {
          label: "Save a guide template",
          method: "POST",
          path: "/marking-guide-templates",
          fields: [
            t("name", "Name"),
            t("courseId", "Course ID (share with course)", { optional: true }),
            guideItems,
          ],
        },
        {
          label: "Make a template from an assignment's guide",
          method: "POST",
          path: "/assignments/:id/guide-template",
          fields: [
            id("Assignment ID"),
            t("name", "Name"),
            { name: "shareWithCourse", label: "Share with the course", type: "checkbox" },
          ],
        },
        {
          label: "Templates available",
          method: "GET",
          path: "/marking-guide-templates",
          fields: [t("courseId", "Course ID", { optional: true })],
        },
        {
          label: "Build an assignment's guide from a template",
          method: "POST",
          path: "/marking-guide-templates/:id/apply",
          fields: [id("Template ID"), t("assignmentId", "Assignment ID")],
        },
        {
          label: "Bulk grade: preview",
          method: "POST",
          path: "/assignments/:id/bulk-grade/preview",
          fields: [
            id("Assignment ID"),
            { name: "submissionIds", label: "Submission IDs", type: "list" },
            { name: "score", label: "Score", type: "number" },
            { name: "overwrite", label: "Overwrite graded", type: "checkbox" },
            { name: "waiveLatePenalty", label: "Waive late penalty", type: "checkbox" },
          ],
        },
        {
          label: "Bulk grade: apply",
          method: "POST",
          path: "/assignments/:id/bulk-grade",
          fields: [
            id("Assignment ID"),
            { name: "submissionIds", label: "Submission IDs", type: "list" },
            { name: "score", label: "Score", type: "number" },
            t("feedback", "Feedback", { type: "textarea", optional: true }),
            { name: "overwrite", label: "Overwrite graded", type: "checkbox" },
            { name: "waiveLatePenalty", label: "Waive late penalty", type: "checkbox" },
          ],
        },
      ],
    },
    {
      title: "Grade change requests",
      code: "TRN024",
      actions: [
        {
          label: "Request a grade change",
          method: "POST",
          path: "/grade-changes",
          fields: [
            t("submissionId", "Submission ID"),
            { name: "newScore", label: "New score", type: "number" },
            sel("reasonCategory", "Reason", [
              "marking_error",
              "missed_evidence",
              "moderation_outcome",
              "appeal_outcome",
              "late_penalty_waived",
              "other",
            ]),
            t("reason", "Explanation (20+ characters)", { type: "textarea" }),
          ],
        },
        { label: "My requests", method: "GET", path: "/grade-changes/mine" },
        {
          label: "Withdraw a request",
          method: "POST",
          path: "/grade-changes/:id/withdraw",
          fields: [id("Request ID")],
        },
        { label: "Approver queue", method: "GET", path: "/grade-changes/queue" },
        {
          label: "Decide a request",
          method: "POST",
          path: "/grade-changes/:id/decide",
          fields: [
            id("Request ID"),
            { name: "approve", label: "Approve", type: "checkbox" },
            t("note", "Note", { optional: true }),
          ],
        },
      ],
    },
    {
      title: "Discussion moderation",
      code: "TRN027",
      actions: [
        {
          label: "Hide, unhide, lock or unlock a post",
          method: "POST",
          path: "/forum-posts/:id/moderate",
          fields: [
            id("Post ID"),
            sel("action", "Action", ["hide", "unhide", "lock", "unlock"]),
            t("reason", "Reason", { optional: true }),
          ],
        },
        {
          label: "Flag a post",
          method: "POST",
          path: "/forum-posts/:id/flag",
          fields: [
            id("Post ID"),
            sel("reason", "Reason", [
              "abusive",
              "off_topic",
              "spam",
              "academic_dishonesty",
              "privacy",
              "other",
            ]),
          ],
        },
        {
          label: "Flag queue for a course",
          method: "GET",
          path: "/courses/:id/forum-flags",
          fields: [id("Course ID")],
        },
        {
          label: "Dismiss flags on a post",
          method: "POST",
          path: "/forum-posts/:id/dismiss-flags",
          fields: [id("Post ID")],
        },
        {
          label: "Moderation log",
          method: "GET",
          path: "/courses/:id/moderation-log",
          fields: [id("Course ID")],
        },
      ],
    },
    {
      title: "Learning-support referrals",
      code: "TRN030",
      actions: [
        {
          label: "Refer a learner",
          method: "POST",
          path: "/referrals",
          fields: [
            t("studentId", "Student ID"),
            t("courseId", "Course ID", { optional: true }),
            sel("category", "Category", [
              "literacy_numeracy",
              "attendance_engagement",
              "disability_access",
              "wellbeing",
              "language",
              "study_skills",
              "other",
            ]),
            t("reason", "What you have noticed (20+ characters)", { type: "textarea" }),
            sel("urgency", "Urgency", ["normal", "urgent"], true),
          ],
        },
        { label: "My referrals", method: "GET", path: "/referrals/mine" },
        { label: "Support queue", method: "GET", path: "/referrals/queue" },
        {
          label: "Progress a referral",
          method: "PUT",
          path: "/referrals/:id",
          fields: [
            id("Referral ID"),
            sel("status", "Status", ["acknowledged", "in_progress", "closed"]),
            t("outcome", "Outcome (needed to close)", { optional: true }),
          ],
        },
        {
          label: "Referrals for a learner",
          method: "GET",
          path: "/students/:id/referrals",
          fields: [id("Student ID")],
        },
      ],
    },
    {
      title: "Outcome coverage and evaluations",
      code: "TRN032 · TRN043",
      actions: [
        {
          label: "Learning-outcome coverage",
          method: "GET",
          path: "/courses/:id/outcome-coverage",
          fields: [id("Course ID")],
        },
        {
          label: "Course evaluation review",
          method: "GET",
          path: "/courses/:id/evaluation",
          fields: [id("Course ID")],
        },
        {
          label: "Reply to the evaluation",
          method: "POST",
          path: "/courses/:id/evaluation/reply",
          fields: [id("Course ID"), t("body", "Reply (20+ characters)", { type: "textarea" })],
        },
        { label: "Courses with evaluation flags", method: "GET", path: "/evaluation/flagged" },
      ],
    },
    {
      title: "Consultations",
      code: "TRN038",
      actions: [
        {
          label: "Publish a slot",
          method: "POST",
          path: "/consultations/slots",
          fields: [
            dt("startsAt", "Starts"),
            dt("endsAt", "Ends"),
            sel("mode", "Mode", ["in_person", "online", "phone"]),
            t("location", "Where", { optional: true }),
          ],
        },
        { label: "My slots", method: "GET", path: "/consultations/slots/mine" },
        {
          label: "Withdraw a slot",
          method: "POST",
          path: "/consultations/slots/:id/withdraw",
          fields: [id("Slot ID")],
        },
        {
          label: "Cancel a booking",
          method: "POST",
          path: "/consultations/bookings/:id/cancel",
          fields: [id("Booking ID")],
        },
      ],
    },
    {
      title: "Course backup",
      code: "TRN042",
      actions: [
        {
          label: "Back up a course",
          method: "POST",
          path: "/courses/:id/backups",
          fields: [id("Course ID")],
        },
        {
          label: "Backups of a course",
          method: "GET",
          path: "/courses/:id/backups",
          fields: [id("Course ID")],
        },
        {
          label: "Verify a backup",
          method: "GET",
          path: "/backups/:id/verify",
          fields: [id("Backup ID")],
        },
        {
          label: "Delete a backup",
          method: "DELETE",
          path: "/backups/:id",
          fields: [id("Backup ID")],
        },
      ],
    },
    {
      title: "Reflection",
      code: "TRN044",
      actions: [
        {
          label: "Add a reflection",
          method: "POST",
          path: "/reflections",
          fields: [
            t("body", "Reflection (30+ characters)", { type: "textarea" }),
            t("courseId", "Course ID", { optional: true }),
            { name: "tags", label: "Tags", type: "list", optional: true } as OpsField,
            { name: "mood", label: "Mood 1–5", type: "number", optional: true } as OpsField,
          ],
        },
        {
          label: "My reflections",
          method: "GET",
          path: "/reflections",
          fields: [t("tag", "Tag", { optional: true })],
        },
        { label: "Overview and prompts", method: "GET", path: "/reflections/overview" },
        {
          label: "Delete a reflection",
          method: "DELETE",
          path: "/reflections/:id",
          fields: [id("Entry ID")],
        },
      ],
    },
    {
      title: "Co-trainers and cover",
      code: "TRN045 · TRN046",
      actions: [
        {
          label: "Team and permissions",
          method: "GET",
          path: "/courses/:id/team",
          fields: [id("Course ID")],
        },
        {
          label: "Shared board",
          method: "GET",
          path: "/courses/:id/board",
          fields: [id("Course ID")],
        },
        {
          label: "Add a note or task",
          method: "POST",
          path: "/courses/:id/board",
          fields: [
            id("Course ID"),
            sel("kind", "Kind", ["note", "task"]),
            t("body", "Text", { type: "textarea" }),
            t("assignedToUserId", "Assign to (user ID)", { optional: true }),
            dt("dueAt", "Due", true),
          ],
        },
        {
          label: "Complete a task",
          method: "POST",
          path: "/board/:id/complete",
          fields: [id("Task ID")],
        },
        {
          label: "Hand a course to a substitute",
          method: "POST",
          path: "/courses/:id/handovers",
          fields: [
            id("Course ID"),
            t("toUserId", "Cover trainer user ID"),
            dt("startsAt", "From"),
            dt("endsAt", "Until"),
            t("note", "Handover note (40+ characters)", { type: "textarea" }),
          ],
        },
        {
          label: "Handovers of a course",
          method: "GET",
          path: "/courses/:id/handovers",
          fields: [id("Course ID")],
        },
        {
          label: "End a handover",
          method: "POST",
          path: "/handovers/:id/end",
          fields: [id("Handover ID")],
        },
        { label: "Courses I am covering", method: "GET", path: "/handovers/mine" },
      ],
    },
    {
      title: "Resource sharing and activity",
      code: "TRN047 · TRN049",
      actions: [
        {
          label: "Share a resource",
          method: "POST",
          path: "/resources",
          fields: [
            t("title", "Title"),
            sel("kind", "Kind", [
              "link",
              "document",
              "lesson_plan",
              "activity",
              "template",
              "other",
            ]),
            t("url", "Link", { optional: true }),
            t("body", "Content", { type: "textarea", optional: true }),
            sel("visibility", "Visible to", ["private", "department", "all_trainers"]),
          ],
        },
        {
          label: "Browse resources",
          method: "GET",
          path: "/resources",
          fields: [t("q", "Search", { optional: true })],
        },
        {
          label: "Copy a resource",
          method: "POST",
          path: "/resources/:id/copy",
          fields: [id("Resource ID")],
        },
        {
          label: "Change visibility",
          method: "PUT",
          path: "/resources/:id/visibility",
          fields: [
            id("Resource ID"),
            sel("visibility", "Visible to", ["private", "department", "all_trainers"]),
          ],
        },
        {
          label: "A trainer's activity history",
          method: "GET",
          path: "/trainers/:id/activity",
          fields: [
            id("Trainer user ID"),
            sel(
              "category",
              "Category",
              ["grading", "assessment", "content", "attendance", "access", "support", "other"],
              true,
            ),
          ],
        },
      ],
    },
  ],
};
