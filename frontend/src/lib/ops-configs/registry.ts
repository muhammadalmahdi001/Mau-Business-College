// A33 cluster 1 — attendance evidence/disputes/reconciliation, certificates, exam registry and gradebook snapshots (all paths verified against openapi.json).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const when = (name: string, label: string): OpsField => ({ name, label, type: "datetime" });
export const attendanceRegistry: OpsConfig = {
  base: "/registry-attendance",
  sections: [
    {
      title: "Evidence on a request",
      code: "ATT009",
      actions: [
        {
          label: "Attach evidence",
          method: "POST",
          path: "/evidence",
          help: "Attach to exactly one correction, excuse or dispute.",
          fields: [
            t("studentId", "Student ID"),
            t("courseId", "Course ID"),
            { name: "sessionDate", label: "Session date", type: "date" },
            { name: "refType", label: "Kind", type: "select", options: ["text", "url"] },
            t("ref", "Note or link", { type: "textarea" }),
            t("correctionRequestId", "Correction request ID", { optional: true }),
            t("excuseRequestId", "Excuse ID", { optional: true }),
            t("disputeId", "Dispute ID", { optional: true }),
          ],
        },
        {
          label: "List evidence",
          method: "GET",
          path: "/evidence",
          fields: [
            t("courseId", "Course ID", { optional: true }),
            t("disputeId", "Dispute ID", { optional: true }),
            t("correctionRequestId", "Correction ID", { optional: true }),
          ],
        },
      ],
    },
    {
      title: "Register reconciliation",
      code: "ATT018",
      actions: [
        {
          label: "Run reconciliation",
          method: "POST",
          path: "/reconcile",
          fields: [
            t("courseId", "Course ID"),
            { name: "from", label: "From", type: "datetime" },
            { name: "to", label: "To", type: "datetime" },
          ],
        },
        {
          label: "Past runs",
          method: "GET",
          path: "/reconcile/history",
          fields: [t("courseId", "Course ID")],
        },
      ],
    },
    {
      title: "Disputes",
      code: "ATT019",
      actions: [
        {
          label: "Open disputes",
          method: "GET",
          path: "/disputes",
          fields: [
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["open", "under_review", "upheld", "dismissed"],
              optional: true,
            },
            t("courseId", "Course ID", { optional: true }),
          ],
        },
        {
          label: "Take for review",
          method: "POST",
          path: "/disputes/:id/review",
          fields: [t("id", "Dispute ID")],
        },
        {
          label: "Decide a dispute",
          method: "POST",
          path: "/disputes/:id/decide",
          fields: [
            t("id", "Dispute ID"),
            { name: "outcome", label: "Outcome", type: "select", options: ["upheld", "dismissed"] },
            {
              name: "toStatus",
              label: "New status if upheld",
              type: "select",
              options: ["PRESENT", "LATE", "EXCUSED", "ABSENT"],
              optional: true,
            },
            t("note", "Reason", { type: "textarea" }),
          ],
        },
      ],
    },
  ],
};
export const certificateRegistry: OpsConfig = {
  base: "/registry-certificates",
  sections: [
    {
      title: "Approval chain",
      code: "CER007",
      actions: [
        { label: "Show chain roles", method: "GET", path: "/chain" },
        {
          label: "Set chain roles",
          method: "PUT",
          path: "/chain",
          help: "Comma-separated roles, e.g. REGISTRAR,PRINCIPAL. The last must be able to issue.",
          fields: [t("roles", "Roles", { type: "list" })],
        },
        {
          label: "Start chain on a request",
          method: "POST",
          path: "/requests/:id/chain",
          fields: [t("id", "Issue request ID")],
        },
        {
          label: "Approve / refuse next step",
          method: "POST",
          path: "/requests/:id/chain/decide",
          fields: [
            t("id", "Issue request ID"),
            { name: "approve", label: "Approve", type: "checkbox" },
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "See chain",
          method: "GET",
          path: "/requests/:id/chain",
          fields: [t("id", "Issue request ID")],
        },
      ],
    },
    {
      title: "Withdraw / restore",
      code: "CER012",
      actions: [
        { label: "Reason codes", method: "GET", path: "/revocation-codes" },
        {
          label: "Withdraw a certificate",
          method: "POST",
          path: "/certificates/:id/revoke",
          fields: [
            t("id", "Certificate ID"),
            {
              name: "reasonCode",
              label: "Reason",
              type: "select",
              options: [
                "issued_in_error",
                "fraud",
                "misconduct",
                "grade_changed",
                "duplicate",
                "court_order",
                "other",
              ],
            },
            t("detail", "Detail", { type: "textarea" }),
          ],
        },
        {
          label: "Restore after a withdrawal",
          method: "POST",
          path: "/revocations/:id/reinstate",
          fields: [t("id", "Withdrawal record ID"), t("note", "Why", { type: "textarea" })],
        },
        {
          label: "Withdrawal history",
          method: "GET",
          path: "/certificates/:id/revocations",
          fields: [t("id", "Certificate ID")],
        },
      ],
    },
    {
      title: "Correct and reissue",
      code: "CER013",
      actions: [
        {
          label: "Correct the grade",
          method: "POST",
          path: "/certificates/:id/correct",
          fields: [
            t("id", "Certificate ID"),
            t("newGrade", "Correct grade"),
            t("reason", "Reason", { type: "textarea" }),
          ],
        },
        {
          label: "Correction history",
          method: "GET",
          path: "/certificates/:id/corrections",
          fields: [t("id", "Certificate ID")],
        },
      ],
    },
    {
      title: "Sharing controls",
      code: "CER015",
      actions: [
        {
          label: "Make a share link",
          method: "POST",
          path: "/certificates/:id/share",
          help: "The link is shown once.",
          fields: [
            t("id", "Certificate ID"),
            { name: "ttlHours", label: "Lasts (hours)", type: "number" },
            { name: "maxViews", label: "Max views", type: "number" },
          ],
        },
        {
          label: "List links",
          method: "GET",
          path: "/certificates/:id/share",
          fields: [t("id", "Certificate ID")],
        },
        {
          label: "Switch a link off",
          method: "POST",
          path: "/share-links/:id/revoke",
          fields: [t("id", "Link ID")],
        },
      ],
    },
  ],
};
export const examRegistry: OpsConfig = {
  base: "/registry-exams",
  sections: [
    {
      title: "Paper versions",
      code: "EXM011",
      actions: [
        {
          label: "Take a version",
          method: "POST",
          path: "/assessments/:id/versions",
          fields: [t("id", "Assessment ID"), t("label", "Label", { optional: true })],
        },
        {
          label: "List versions",
          method: "GET",
          path: "/assessments/:id/versions",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Approve (second person)",
          method: "POST",
          path: "/versions/:id/approve",
          fields: [t("id", "Version ID")],
        },
        {
          label: "Withdraw a version",
          method: "POST",
          path: "/versions/:id/withdraw",
          fields: [t("id", "Version ID")],
        },
        {
          label: "Compare two versions",
          method: "GET",
          path: "/versions/:id/compare/:otherId",
          fields: [t("id", "Older version ID"), t("otherId", "Newer version ID")],
        },
        {
          label: "Export the approved paper",
          method: "POST",
          path: "/assessments/:id/export",
          help: "Needs an approved export request (Exam operations).",
          fields: [t("id", "Assessment ID"), t("exportRequestId", "Export request ID")],
        },
      ],
    },
    {
      title: "Invigilators",
      code: "EXM020",
      actions: [
        {
          label: "Assign",
          method: "POST",
          path: "/assessments/:id/invigilators",
          fields: [
            t("id", "Assessment ID"),
            t("userId", "Staff user ID"),
            {
              name: "role",
              label: "Role",
              type: "select",
              options: ["chief", "invigilator", "reader", "scribe"],
            },
            t("venue", "Venue", { optional: true }),
          ],
        },
        {
          label: "Cover and ratio",
          method: "GET",
          path: "/assessments/:id/invigilators",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Release",
          method: "POST",
          path: "/assessments/:id/invigilators/:userId/release",
          fields: [t("id", "Assessment ID"), t("userId", "Staff user ID")],
        },
        { label: "My duties", method: "GET", path: "/invigilation/mine" },
      ],
    },
    {
      title: "Identity verification",
      code: "EXM021",
      actions: [
        {
          label: "Record a check",
          method: "POST",
          path: "/assessments/:id/identity",
          fields: [
            t("id", "Assessment ID"),
            t("studentId", "Student ID"),
            {
              name: "method",
              label: "Method",
              type: "select",
              options: ["id_card", "passport", "student_card", "biometric", "invigilator_known"],
            },
            {
              name: "result",
              label: "Result",
              type: "select",
              options: ["verified", "mismatch", "unable"],
            },
            t("note", "Note", { optional: true }),
          ],
        },
        {
          label: "Checks for an exam",
          method: "GET",
          path: "/assessments/:id/identity",
          fields: [t("id", "Assessment ID"), t("studentId", "Student ID", { optional: true })],
        },
      ],
    },
    {
      title: "Blind marking",
      code: "EXM027",
      actions: [
        {
          label: "Assign candidate codes",
          method: "POST",
          path: "/assessments/:id/blind/assign",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Reveal names (after marking)",
          method: "POST",
          path: "/assessments/:id/blind/reveal",
          fields: [t("id", "Assessment ID")],
        },
      ],
    },
    {
      title: "Reassessment sittings",
      code: "EXM035",
      actions: [
        {
          label: "Schedule",
          method: "POST",
          path: "/assessments/:id/reassessments",
          fields: [
            t("id", "Assessment ID"),
            t("studentId", "Student ID"),
            when("scheduledAt", "When"),
            t("venue", "Venue", { optional: true }),
            {
              name: "reasonCode",
              label: "Reason",
              type: "select",
              options: [
                "failed",
                "deferred",
                "illness",
                "clash",
                "technical",
                "approved_accommodation",
              ],
            },
          ],
        },
        {
          label: "List",
          method: "GET",
          path: "/reassessments",
          fields: [
            t("assessmentId", "Assessment ID", { optional: true }),
            t("studentId", "Student ID", { optional: true }),
          ],
        },
        {
          label: "Cancel",
          method: "POST",
          path: "/reassessments/:id/cancel",
          fields: [t("id", "Sitting ID")],
        },
      ],
    },
    {
      title: "Supplementary exams",
      code: "EXM036",
      actions: [
        {
          label: "Request",
          method: "POST",
          path: "/assessments/:id/supplementary",
          fields: [
            t("id", "Original assessment ID"),
            t("studentId", "Student ID"),
            {
              name: "reasonCode",
              label: "Reason",
              type: "select",
              options: ["failed", "deferred", "illness"],
            },
            { name: "markCapPercent", label: "Mark cap %", type: "number", optional: true },
          ],
        },
        {
          label: "Decide",
          method: "POST",
          path: "/supplementary/:id/decide",
          fields: [
            t("id", "Request ID"),
            { name: "approve", label: "Approve", type: "checkbox" },
            t("supplementaryAssessmentId", "Supplementary paper ID", { optional: true }),
          ],
        },
        {
          label: "Capped result",
          method: "GET",
          path: "/supplementary/:id/final",
          fields: [t("id", "Request ID")],
        },
        {
          label: "List",
          method: "GET",
          path: "/supplementary",
          fields: [
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["requested", "approved", "refused"],
              optional: true,
            },
          ],
        },
      ],
    },
    {
      title: "Absence recording",
      code: "EXM037",
      actions: [
        {
          label: "Record absence",
          method: "POST",
          path: "/assessments/:id/absences",
          fields: [
            t("id", "Assessment ID"),
            t("studentId", "Student ID"),
            {
              name: "reasonCode",
              label: "Reason",
              type: "select",
              options: ["illness", "bereavement", "transport", "clash", "no_reason", "other"],
            },
            t("evidence", "Evidence seen", { optional: true }),
          ],
        },
        {
          label: "Log no-shows after the sitting",
          method: "POST",
          path: "/assessments/:id/absences/no-shows",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Excuse an absence",
          method: "POST",
          path: "/absences/:id/excuse",
          fields: [t("id", "Absence ID"), t("evidence", "Evidence", { type: "textarea" })],
        },
        {
          label: "List",
          method: "GET",
          path: "/assessments/:id/absences",
          fields: [t("id", "Assessment ID")],
        },
      ],
    },
    {
      title: "Secure documents",
      code: "EXM042",
      actions: [
        {
          label: "Store (encrypted)",
          method: "POST",
          path: "/assessments/:id/documents",
          fields: [
            t("id", "Assessment ID"),
            {
              name: "kind",
              label: "Kind",
              type: "select",
              options: [
                "paper",
                "marking_scheme",
                "answer_key",
                "script_scan_ref",
                "moderation_note",
              ],
            },
            t("title", "Title"),
            t("body", "Content", { type: "textarea" }),
          ],
        },
        {
          label: "List",
          method: "GET",
          path: "/assessments/:id/documents",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Read (logged)",
          method: "GET",
          path: "/documents/:id",
          fields: [t("id", "Document ID")],
        },
      ],
    },
    {
      title: "Archival",
      code: "EXM048",
      actions: [
        {
          label: "Archive an assessment",
          method: "POST",
          path: "/assessments/:id/archive",
          fields: [t("id", "Assessment ID"), when("legalHoldUntil", "Legal hold until")],
        },
        {
          label: "Verify an archive",
          method: "GET",
          path: "/assessments/:id/archive/verify",
          fields: [t("id", "Assessment ID")],
        },
        { label: "All archives", method: "GET", path: "/archives" },
      ],
    },
    {
      title: "Temporary learning access",
      code: "ENR016",
      actions: [
        {
          label: "Grant access",
          method: "POST",
          path: "/temporary-access",
          fields: [
            t("userId", "User ID"),
            t("courseId", "Course ID"),
            { name: "kind", label: "Kind", type: "select", options: ["guest", "preview"] },
            when("startsAt", "From"),
            when("endsAt", "Until"),
          ],
        },
        {
          label: "List",
          method: "GET",
          path: "/temporary-access",
          fields: [
            t("courseId", "Course ID", { optional: true }),
            { name: "active", label: "Only active (1)", type: "text", optional: true },
          ],
        },
        {
          label: "Revoke",
          method: "POST",
          path: "/temporary-access/:id/revoke",
          fields: [t("id", "Access ID")],
        },
      ],
    },
    {
      title: "Gradebook snapshots",
      code: "GRD045",
      actions: [
        {
          label: "Take a snapshot",
          method: "POST",
          path: "/courses/:id/snapshots",
          fields: [t("id", "Course ID"), t("label", "Label")],
        },
        {
          label: "List",
          method: "GET",
          path: "/courses/:id/snapshots",
          fields: [t("id", "Course ID")],
        },
        {
          label: "Open one",
          method: "GET",
          path: "/snapshots/:id",
          fields: [t("id", "Snapshot ID")],
        },
        {
          label: "Compare two",
          method: "GET",
          path: "/snapshots/:id/compare/:otherId",
          fields: [t("id", "Earlier snapshot ID"), t("otherId", "Later snapshot ID")],
        },
      ],
    },
  ],
};
export const examDelivery: OpsConfig = {
  base: "/registry-exam-ops",
  sections: [
    {
      title: "Exam scheduling",
      code: "EXM002",
      actions: [
        {
          label: "Schedule",
          method: "POST",
          path: "/assessments/:id/schedule",
          fields: [
            t("id", "Assessment ID"),
            when("startsAt", "Starts"),
            t("venue", "Venue"),
            t("section", "Section", { optional: true }),
            { name: "capacity", label: "Seats", type: "number", optional: true },
          ],
        },
        {
          label: "Reschedule",
          method: "POST",
          path: "/assessments/:id/reschedule",
          fields: [
            t("id", "Assessment ID"),
            when("startsAt", "New start"),
            t("venue", "Venue"),
            t("reason", "Reason", { type: "textarea" }),
          ],
        },
        {
          label: "Cancel",
          method: "POST",
          path: "/assessments/:id/schedule/cancel",
          fields: [t("id", "Assessment ID"), t("reason", "Reason")],
        },
        {
          label: "Schedule list",
          method: "GET",
          path: "/schedule",
          fields: [t("venue", "Venue", { optional: true })],
        },
        {
          label: "Move history",
          method: "GET",
          path: "/assessments/:id/schedule/history",
          fields: [t("id", "Assessment ID")],
        },
      ],
    },
    {
      title: "Eligibility",
      code: "EXM004",
      actions: [
        { label: "Show policy", method: "GET", path: "/eligibility/policy" },
        {
          label: "Set policy",
          method: "PUT",
          path: "/eligibility/policy",
          fields: [
            { name: "requireFeeClearance", label: "Require fee clearance", type: "checkbox" },
            { name: "maxOutstanding", label: "Max overdue balance", type: "number" },
            { name: "requireEnrolment", label: "Require active enrolment", type: "checkbox" },
          ],
        },
        {
          label: "Run roll for an exam",
          method: "POST",
          path: "/assessments/:id/eligibility/roll",
          fields: [t("id", "Assessment ID")],
        },
      ],
    },
    {
      title: "Registrations",
      code: "EXM005",
      actions: [
        {
          label: "Sync from enrolment",
          method: "POST",
          path: "/assessments/:id/registrations/sync",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Roster",
          method: "GET",
          path: "/assessments/:id/registrations",
          fields: [t("id", "Assessment ID")],
        },
      ],
    },
    {
      title: "Timetable",
      code: "EXM006",
      actions: [
        {
          label: "Staff timetable",
          method: "GET",
          path: "/timetable",
          fields: [
            t("courseId", "Course ID", { optional: true }),
            t("venue", "Venue", { optional: true }),
          ],
        },
        { label: "My timetable (students)", method: "GET", path: "/timetable/mine" },
      ],
    },
    {
      title: "Candidate question sets",
      code: "EXM013",
      actions: [
        {
          label: "Generate balanced sets",
          method: "POST",
          path: "/assessments/:id/sets/generate",
          fields: [
            t("id", "Assessment ID"),
            { name: "size", label: "Questions per candidate", type: "number" },
            t("seed", "Seed word"),
          ],
        },
        {
          label: "Set one candidate by hand",
          method: "POST",
          path: "/assessments/:id/sets/:userId",
          fields: [
            t("id", "Assessment ID"),
            t("userId", "Candidate user ID"),
            t("questionIds", "Question IDs", { type: "list", hint: "comma separated" }),
          ],
        },
        {
          label: "List sets",
          method: "GET",
          path: "/assessments/:id/sets",
          fields: [t("id", "Assessment ID")],
        },
        {
          label: "Clear sets",
          method: "DELETE",
          path: "/assessments/:id/sets",
          fields: [t("id", "Assessment ID")],
        },
      ],
    },
    {
      title: "Auto-submit at deadline",
      code: "EXM016",
      actions: [
        { label: "Sweep now", method: "POST", path: "/auto-submit/run" },
        { label: "History", method: "GET", path: "/auto-submit/history" },
      ],
    },
    {
      title: "Marking allocation",
      code: "EXM026",
      actions: [
        {
          label: "Allocate scripts",
          method: "POST",
          path: "/assessments/:id/marking/allocate",
          fields: [
            t("id", "Assessment ID"),
            t("markers", "Marker user IDs", { type: "list" }),
            { name: "secondMarkPercent", label: "Second-marked %", type: "number" },
          ],
        },
        {
          label: "Reallocate one script",
          method: "POST",
          path: "/marking/:id/reallocate",
          fields: [
            t("id", "Submission ID"),
            { name: "role", label: "Role", type: "select", options: ["first", "second"] },
            t("toMarkerId", "New marker user ID"),
          ],
        },
        {
          label: "Summary",
          method: "GET",
          path: "/assessments/:id/marking/summary",
          fields: [t("id", "Assessment ID")],
        },
        { label: "My scripts", method: "GET", path: "/marking/mine" },
      ],
    },
    {
      title: "Grade sync failures",
      code: "GRD042",
      actions: [
        { label: "Open failures", method: "GET", path: "/grade-sync/failures" },
        { label: "Retry due grades", method: "POST", path: "/grade-sync/retry" },
        {
          label: "Mark fixed by hand",
          method: "POST",
          path: "/grade-sync/failures/:id/resolve",
          fields: [t("id", "Failure ID"), t("note", "What was done")],
        },
      ],
    },
  ],
};
