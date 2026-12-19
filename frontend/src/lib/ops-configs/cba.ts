// A33 cluster 4 — competency-based assessment operations (paths checked against openapi.json).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
const when = (name: string, label: string): OpsField => ({ name, label, type: "datetime" });
export const cbaOps: OpsConfig = {
  base: "/registry-cba",
  sections: [
    {
      title: "Assessor authorisation",
      code: "CBA017",
      actions: [
        {
          label: "Authorise an assessor",
          method: "POST",
          path: "/authorizations",
          fields: [
            t("userId", "Assessor user ID"),
            t("competencyId", "Competency ID"),
            t("qualificationRef", "Qualification"),
            t("awardingBody", "Awarding body"),
            when("validFrom", "Valid from"),
            when("validTo", "Valid to"),
          ],
        },
        {
          label: "List",
          method: "GET",
          path: "/authorizations",
          fields: [
            t("userId", "Assessor user ID", { optional: true }),
            t("competencyId", "Competency ID", { optional: true }),
          ],
        },
        {
          label: "Revoke",
          method: "POST",
          path: "/authorizations/:id/revoke",
          fields: [id("Authorisation ID")],
        },
      ],
    },
    {
      title: "Workplace scenarios",
      code: "CBA004",
      actions: [
        {
          label: "Create scenario",
          method: "POST",
          path: "/scenarios",
          help: 'Tasks example: [{"text":"Isolate the supply safely"}]',
          fields: [
            t("competencyId", "Competency ID"),
            t("title", "Title"),
            t("context", "Context", { type: "textarea" }),
            t("tasks", "Tasks (JSON list)", { type: "json" }),
            {
              name: "workplaceType",
              label: "Type",
              type: "select",
              options: ["simulated", "workplace", "role_play", "case_study"],
            },
            t("safetyNotes", "Safety notes", { optional: true }),
          ],
        },
        {
          label: "Publish",
          method: "POST",
          path: "/scenarios/:id/publish",
          fields: [id("Scenario ID")],
        },
        {
          label: "List scenarios",
          method: "GET",
          path: "/scenarios",
          fields: [t("competencyId", "Competency ID", { optional: true })],
        },
        {
          label: "Book a candidate",
          method: "POST",
          path: "/scenarios/:id/book",
          fields: [
            id("Scenario ID"),
            t("studentId", "Student ID"),
            t("assessorId", "Assessor user ID"),
            when("scheduledFor", "When"),
          ],
        },
        {
          label: "Complete a sitting",
          method: "POST",
          path: "/scenario-runs/:id/complete",
          help: 'Observations example: [{"task":1,"met":true}]',
          fields: [
            id("Booking ID"),
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["competent", "not_yet_competent"],
            },
            t("observations", "Observations (JSON list)", { type: "json" }),
          ],
        },
        { label: "My bookings", method: "GET", path: "/scenario-runs/mine" },
      ],
    },
    {
      title: "Authenticity declaration",
      code: "CBA010",
      actions: [
        { label: "Declaration wording", method: "GET", path: "/declaration-text" },
        {
          label: "Sign (student)",
          method: "POST",
          path: "/evidence/:id/declaration",
          fields: [
            id("Evidence ID"),
            t("statement", "Paste the declaration exactly", { type: "textarea" }),
          ],
        },
        { label: "Evidence I have not signed for", method: "GET", path: "/evidence/unsigned/mine" },
      ],
    },
    {
      title: "Partial competency progress",
      code: "CBA014",
      actions: [
        {
          label: "Set element progress",
          method: "POST",
          path: "/progress",
          fields: [
            t("studentId", "Student ID"),
            t("competencyId", "Competency ID"),
            t("elementId", "Element ID"),
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["not_started", "in_progress", "achieved"],
            },
            t("evidenceId", "Accepted evidence ID", { optional: true }),
          ],
        },
        {
          label: "Show progress",
          method: "GET",
          path: "/progress",
          fields: [t("studentId", "Student ID"), t("competencyId", "Competency ID")],
        },
        { label: "My progress", method: "GET", path: "/progress/mine" },
      ],
    },
    {
      title: "Resubmit evidence",
      code: "CBA015",
      actions: [
        {
          label: "Resubmit rejected evidence",
          method: "POST",
          path: "/evidence/:id/resubmit",
          fields: [
            id("Evidence ID"),
            t("description", "What changed", { type: "textarea" }),
            t("fileAssetIds", "New file IDs", { type: "list", optional: true }),
            t("evidenceUrl", "Or a link", { optional: true }),
          ],
        },
        {
          label: "History",
          method: "GET",
          path: "/evidence/:id/resubmissions",
          fields: [id("Evidence ID")],
        },
      ],
    },
    {
      title: "Authenticity, currency and validity",
      code: "CBA022 · CBA023 · CBA021",
      actions: [
        {
          label: "Review authenticity",
          method: "POST",
          path: "/evidence/:id/authenticity",
          fields: [
            id("Evidence ID"),
            {
              name: "method",
              label: "Method",
              type: "select",
              options: [
                "interview",
                "work_sample",
                "third_party",
                "plagiarism_check",
                "observation",
              ],
            },
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["authentic", "doubtful", "not_authentic"],
            },
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Review currency",
          method: "POST",
          path: "/evidence/:id/currency",
          fields: [
            id("Evidence ID"),
            when("evidenceDate", "Evidence date"),
            { name: "maxAgeMonths", label: "Max age (months)", type: "number", optional: true },
          ],
        },
        {
          label: "Stale evidence",
          method: "GET",
          path: "/evidence/stale",
          fields: [t("competencyId", "Competency ID", { optional: true })],
        },
        {
          label: "Decide validity",
          method: "POST",
          path: "/evidence/:id/validity",
          fields: [
            id("Evidence ID"),
            { name: "valid", label: "Valid", type: "checkbox" },
            { name: "authentic", label: "Authentic", type: "checkbox" },
            { name: "sufficient", label: "Sufficient", type: "checkbox" },
            { name: "current", label: "Current", type: "checkbox" },
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Decision history",
          method: "GET",
          path: "/evidence/:id/validity",
          fields: [id("Evidence ID")],
        },
      ],
    },
    {
      title: "Moderation and independent review",
      code: "CBA024 · CBA025",
      actions: [
        {
          label: "Draw moderation sample",
          method: "POST",
          path: "/moderation/sample",
          fields: [
            t("competencyId", "Competency ID"),
            { name: "percent", label: "Sample %", type: "number" },
            t("seed", "Seed word"),
          ],
        },
        { label: "Queue", method: "GET", path: "/moderation/queue" },
        {
          label: "Claim an item",
          method: "POST",
          path: "/moderation/:id/claim",
          fields: [id("Sample ID")],
        },
        {
          label: "Record moderation",
          method: "POST",
          path: "/moderation/:id/decide",
          fields: [
            id("Sample ID"),
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["agree", "disagree", "refer"],
            },
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Assessor agreement rate",
          method: "GET",
          path: "/moderation/assessor/:id/agreement",
          fields: [id("Assessor user ID")],
        },
        {
          label: "Independent review",
          method: "POST",
          path: "/evidence/:id/independent-review",
          fields: [
            id("Evidence ID"),
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["upheld", "overturned", "refer_back"],
            },
            t("note", "Reasons", { type: "textarea" }),
          ],
        },
      ],
    },
    {
      title: "Practical sessions",
      code: "CBA029 · CBA030 · CBA032",
      actions: [
        {
          label: "Schedule session",
          method: "POST",
          path: "/practical-sessions",
          fields: [
            t("assessmentId", "Assessment ID"),
            t("assessorId", "Assessor user ID"),
            t("venue", "Venue"),
            when("startsAt", "Starts"),
            when("endsAt", "Ends"),
            { name: "capacity", label: "Capacity", type: "number" },
          ],
        },
        {
          label: "Book candidate",
          method: "POST",
          path: "/practical-sessions/:id/book",
          fields: [id("Session ID"), t("studentId", "Student ID")],
        },
        {
          label: "Cancel session",
          method: "POST",
          path: "/practical-sessions/:id/cancel",
          fields: [id("Session ID"), t("reason", "Reason")],
        },
        {
          label: "Record attendance",
          method: "POST",
          path: "/practical-sessions/:id/attendance",
          fields: [
            id("Session ID"),
            t("studentId", "Student ID"),
            {
              name: "state",
              label: "State",
              type: "select",
              options: ["present", "late", "absent", "excused"],
            },
          ],
        },
        {
          label: "Register",
          method: "GET",
          path: "/practical-sessions/:id/register",
          fields: [id("Session ID")],
        },
        {
          label: "Report incident",
          method: "POST",
          path: "/practical-sessions/:id/incidents",
          fields: [
            id("Session ID"),
            {
              name: "kind",
              label: "Kind",
              type: "select",
              options: ["safety", "injury", "equipment", "misconduct", "other"],
            },
            t("description", "What happened", { type: "textarea" }),
            { name: "danger", label: "Immediate danger", type: "checkbox" },
            t("studentId", "Student ID", { optional: true }),
          ],
        },
        {
          label: "Incidents",
          method: "GET",
          path: "/practical-incidents",
          fields: [
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["open", "closed"],
              optional: true,
            },
          ],
        },
        {
          label: "Close incident",
          method: "POST",
          path: "/practical-incidents/:id/close",
          fields: [id("Incident ID"), t("actionTaken", "Action taken", { type: "textarea" })],
        },
      ],
    },
    {
      title: "Retention and audit export",
      code: "CBA033 · CBA034",
      actions: [
        {
          label: "Set programme retention",
          method: "PUT",
          path: "/retention/:id",
          fields: [
            id("Programme ID"),
            { name: "retainMonths", label: "Keep (months)", type: "number" },
          ],
        },
        {
          label: "Run retention (tick for dry run)",
          method: "POST",
          path: "/retention/:id/run",
          fields: [id("Programme ID"), { name: "dryRun", label: "Dry run", type: "checkbox" }],
        },
        {
          label: "Place a hold",
          method: "POST",
          path: "/evidence/:id/hold",
          fields: [id("Evidence ID"), t("reason", "Why", { type: "textarea" })],
        },
        {
          label: "Release a hold",
          method: "POST",
          path: "/holds/:id/release",
          fields: [id("Hold ID")],
        },
        { label: "Holds", method: "GET", path: "/holds" },
        {
          label: "Request audit export",
          method: "POST",
          path: "/audit-exports",
          fields: [
            t("purpose", "Purpose", { type: "textarea" }),
            t("programmeId", "Programme ID", { optional: true }),
            { name: "includeIdentity", label: "Include candidate names", type: "checkbox" },
          ],
        },
        {
          label: "Approve / deny (second person)",
          method: "POST",
          path: "/audit-exports/:id/decide",
          fields: [id("Export ID"), { name: "approve", label: "Approve", type: "checkbox" }],
        },
        {
          label: "Deliver (requester, once)",
          method: "POST",
          path: "/audit-exports/:id/deliver",
          fields: [id("Export ID")],
        },
        { label: "Exports", method: "GET", path: "/audit-exports" },
      ],
    },
  ],
};
