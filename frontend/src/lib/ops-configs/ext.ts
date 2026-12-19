// A35 — external examiners (EXT001–EXT020). Office console + the examiner's own workspace tools.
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
const dt = (name: string, label: string): OpsField =>
  ({ name, label, type: "datetime" }) as OpsField;
const ck = (name: string, label: string): OpsField =>
  ({ name, label, type: "checkbox" }) as OpsField;
const KINDS = [
  "marking_inconsistent",
  "marks_total_wrong",
  "guide_unclear",
  "question_error",
  "grade_boundary",
  "other",
];
export const examinerOfficeOps: OpsConfig = {
  base: "/registry-ext",
  sections: [
    {
      title: "Accounts and identity",
      code: "EXT001 · EXT002",
      actions: [
        {
          label: "Create an examiner account",
          method: "POST",
          path: "/examiners",
          fields: [
            t("email", "Email"),
            t("fullName", "Full name"),
            t("institution", "Institution", { optional: true }),
          ],
        },
        { label: "Examiners", method: "GET", path: "/examiners" },
        {
          label: "New set-password link",
          method: "POST",
          path: "/examiners/:id/setup-link",
          fields: [id("Examiner user ID")],
        },
        {
          label: "Record ID document",
          method: "POST",
          path: "/appointments/:id/id-document",
          fields: [
            id("Appointment ID"),
            sel("kind", "Document", [
              "passport",
              "national_id",
              "staff_card",
              "letter_of_appointment",
            ]),
            t("reference", "Document number"),
          ],
        },
        {
          label: "Verify identity (needs two staff)",
          method: "POST",
          path: "/appointments/:id/verify-identity",
          fields: [id("Appointment ID")],
        },
        {
          label: "Verification status",
          method: "GET",
          path: "/appointments/:id/verification",
          fields: [id("Appointment ID")],
        },
        { label: "Not yet verified", method: "GET", path: "/appointments/unverified" },
        {
          label: "Require verified ID before papers open",
          method: "POST",
          path: "/settings/require-verified-id",
          fields: [ck("on", "Required")],
        },
      ],
    },
    {
      title: "Time-limited access, expiry and revocation",
      code: "EXT003 · EXT016 · EXT020",
      actions: [
        {
          label: "Extend an appointment",
          method: "POST",
          path: "/appointments/:id/extend",
          fields: [id("Appointment ID"), dt("newEnd", "New end"), t("reason", "Reason")],
        },
        {
          label: "Ending soon",
          method: "GET",
          path: "/appointments/expiring",
          fields: [t("withinDays", "Within days", { optional: true })],
        },
        { label: "Run expiry check now", method: "POST", path: "/sweeps/expiry" },
        {
          label: "What would ending leave unfinished?",
          method: "GET",
          path: "/appointments/:id/revocation-impact",
          fields: [id("Appointment ID")],
        },
        {
          label: "End an appointment",
          method: "POST",
          path: "/appointments/:id/revoke",
          fields: [id("Appointment ID"), t("reason", "Reason")],
        },
        { label: "Ended appointments", method: "GET", path: "/appointments/revoked" },
      ],
    },
    {
      title: "Reports, discrepancies, evidence",
      code: "EXT010 · EXT012 · EXT014",
      actions: [
        {
          label: "Discrepancies",
          method: "GET",
          path: "/discrepancies",
          fields: [sel("status", "Status", ["open", "acknowledged", "resolved", "disputed"], true)],
        },
        {
          label: "Respond to a discrepancy",
          method: "POST",
          path: "/discrepancies/:id/respond",
          fields: [
            id("Discrepancy ID"),
            sel("state", "Response", ["acknowledged", "resolved", "disputed"]),
            t("note", "Note", { type: "textarea", optional: true }),
          ],
        },
        { label: "Submitted examiner reports", method: "GET", path: "/reports" },
        {
          label: "Acknowledge a report",
          method: "POST",
          path: "/appointments/:id/report/acknowledge",
          fields: [id("Appointment ID")],
        },
        {
          label: "Evidence verdicts for a programme",
          method: "GET",
          path: "/programmes/:id/evidence-summary",
          fields: [id("Programme ID")],
        },
      ],
    },
    {
      title: "Activity trail, terms and conflicts",
      code: "EXT017 · EXT018 · EXT019",
      actions: [
        {
          label: "Examiner activity",
          method: "GET",
          path: "/trail",
          fields: [
            t("examinerUserId", "Examiner user ID", { optional: true }),
            t("scope", "Scope", { optional: true }),
            sel("allowed", "Result", ["true", "false"], true),
          ],
        },
        { label: "Activity summary", method: "GET", path: "/trail/summary" },
        {
          label: "Download activity (CSV)",
          method: "GET",
          path: "/trail/csv",
          fields: [t("examinerUserId", "Examiner user ID", { optional: true })],
        },
        { label: "Current confidentiality terms", method: "GET", path: "/confidentiality/terms" },
        {
          label: "Who hasn't accepted the current terms",
          method: "GET",
          path: "/confidentiality/behind",
        },
        { label: "Conflict register", method: "GET", path: "/conflicts" },
        {
          label: "Lift a conflict after review",
          method: "POST",
          path: "/conflicts/:id/lift",
          fields: [
            id("Conflict ID"),
            t("reason", "Why it no longer applies", { type: "textarea" }),
          ],
        },
      ],
    },
  ],
};
export const examinerSelfOps: OpsConfig = {
  base: "/registry-ext",
  sections: [
    {
      title: "My appointments",
      code: "EXT003 · EXT004 · EXT018",
      actions: [
        { label: "My access windows", method: "GET", path: "/my/access-windows" },
        { label: "My courses", method: "GET", path: "/my/courses" },
        { label: "Confidentiality terms", method: "GET", path: "/confidentiality/terms" },
        { label: "My acceptance status", method: "GET", path: "/my/confidentiality" },
        {
          label: "Accept the terms",
          method: "POST",
          path: "/appointments/:id/confidentiality",
          fields: [id("Appointment ID"), t("version", "Terms version"), ck("accepted", "I accept")],
        },
        {
          label: "Declare a conflict on a course",
          method: "POST",
          path: "/courses/:id/conflict",
          fields: [id("Course ID"), t("note", "Describe the conflict", { type: "textarea" })],
        },
        { label: "My declared conflicts", method: "GET", path: "/my/conflicts" },
      ],
    },
    {
      title: "Papers, scripts and marking",
      code: "EXT005 · EXT006 · EXT008 · EXT009",
      actions: [
        {
          label: "Open a paper",
          method: "GET",
          path: "/assessments/:id/paper",
          fields: [id("Assessment ID")],
        },
        {
          label: "My script sample",
          method: "GET",
          path: "/assessments/:id/sample",
          fields: [id("Assessment ID")],
        },
        {
          label: "Draw a different sample",
          method: "POST",
          path: "/assessments/:id/sample/redraw",
          fields: [id("Assessment ID")],
        },
        {
          label: "Grade sample against cohort",
          method: "GET",
          path: "/assessments/:id/grade-review",
          fields: [id("Assessment ID")],
        },
        {
          label: "Marking consistency",
          method: "GET",
          path: "/assessments/:id/marking-consistency",
          fields: [id("Assessment ID")],
        },
      ],
    },
    {
      title: "Evidence, discrepancies, report, export",
      code: "EXT010 · EXT012 · EXT014 · EXT015",
      actions: [
        {
          label: "Competency evidence cases",
          method: "GET",
          path: "/programmes/:id/evidence",
          fields: [id("Programme ID")],
        },
        {
          label: "Give an evidence verdict",
          method: "POST",
          path: "/evidence/:id/review",
          fields: [
            id("Evidence ID"),
            sel("verdict", "Verdict", ["sufficient", "insufficient", "needs_more"]),
            t("note", "Note", { type: "textarea", optional: true }),
          ],
        },
        {
          label: "Report a discrepancy",
          method: "POST",
          path: "/assessments/:id/discrepancies",
          fields: [
            id("Assessment ID"),
            sel("kind", "Kind", KINDS),
            t("detail", "What is wrong", { type: "textarea" }),
            t("candidateCode", "Script code", { optional: true }),
            t("questionId", "Question ID", { optional: true }),
          ],
        },
        { label: "My discrepancy reports", method: "GET", path: "/my/discrepancies" },
        {
          label: "My report",
          method: "GET",
          path: "/appointments/:id/report",
          fields: [id("Appointment ID")],
        },
        {
          label: "Save report draft",
          method: "PUT",
          path: "/appointments/:id/report",
          fields: [
            id("Appointment ID"),
            t("summary", "Summary", { type: "textarea" }),
            sel("recommendation", "Recommendation", [
              "confirm",
              "confirm_with_changes",
              "do_not_confirm",
            ]),
          ],
        },
        {
          label: "Submit report",
          method: "POST",
          path: "/appointments/:id/report/submit",
          fields: [
            id("Appointment ID"),
            ck("confirmOpenDiscrepancies", "Submit even with open discrepancies"),
          ],
        },
        {
          label: "Download (CSV)",
          method: "POST",
          path: "/assessments/:id/export",
          fields: [
            id("Assessment ID"),
            sel("scope", "What", ["paper", "sample", "discrepancies", "report"]),
          ],
        },
        { label: "My activity trail", method: "GET", path: "/trail" },
      ],
    },
  ],
};
