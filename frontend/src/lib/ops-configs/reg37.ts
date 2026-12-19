// A37 REG — compliance register depth: citations, versions, applicability, mapping, owners, reviews, sign-off, evidence.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const o = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField =>
  t(name, label, { optional: true, ...extra });
const cb = (name: string, label: string): OpsField => ({ name, label, type: "checkbox" });
const n = (name: string, label: string, optional = false): OpsField => ({
  name,
  label,
  type: "number",
  optional,
});
const dt = (name: string, label: string): OpsField => ({ name, label, type: "datetime" });
const id = (label = "ID") => t("id", label);
const list = (name: string, label: string): OpsField => ({ name, label, type: "list" });
const sev = [
  n("critical", "Critical findings"),
  n("high", "High findings"),
  n("medium", "Medium findings"),
  n("low", "Low findings"),
];
export const complianceDepthOps: OpsConfig = {
  base: "/registry-reg37",
  sections: [
    {
      title: "Source citations and versions",
      code: "REG002 · REG003",
      actions: [
        {
          label: "Citations for a requirement",
          method: "GET",
          path: "/requirements/:id/citations",
          fields: [id("Requirement ID")],
        },
        {
          label: "Add a citation",
          method: "POST",
          path: "/requirements/:id/citations",
          fields: [
            id("Requirement ID"),
            {
              name: "kind",
              label: "Kind",
              type: "select",
              options: ["clause", "section", "page", "url"],
            },
            t("reference", "Clause / section / page"),
            t("document", "Regulation or standard"),
            t("version", "Edition or version"),
            o("quote", "Short quote"),
            o("url", "https link"),
          ],
        },
        {
          label: "Verify a citation (second person)",
          method: "POST",
          path: "/citations/:id/verify",
          fields: [id("Citation ID")],
        },
        {
          label: "Mapped requirements with no verified citation",
          method: "GET",
          path: "/citations/gaps",
        },
        {
          label: "Version history",
          method: "GET",
          path: "/requirements/:id/versions",
          fields: [id("Requirement ID")],
        },
        {
          label: "Record a version now",
          method: "POST",
          path: "/requirements/:id/versions",
          fields: [id("Requirement ID"), t("note", "What changed and why")],
        },
      ],
    },
    {
      title: "Applicability and mapping",
      code: "REG004 · REG005 · REG006 · REG007",
      actions: [
        { label: "Applicability overview", method: "GET", path: "/applicability" },
        {
          label: "Decide applicability",
          method: "POST",
          path: "/requirements/:id/applicability",
          fields: [
            id("Requirement ID"),
            {
              name: "status",
              label: "Status",
              type: "select",
              options: ["applicable", "not_applicable", "conditional", "under_review"],
            },
            o("reason", "Reason"),
            list("appliesTo", "Applies to (if conditional)"),
          ],
        },
        {
          label: "Feature codes behind a requirement",
          method: "GET",
          path: "/requirements/:id/features",
          fields: [id("Requirement ID")],
        },
        {
          label: "Map to a feature",
          method: "POST",
          path: "/requirements/:id/features",
          fields: [
            id("Requirement ID"),
            t("featureCode", "Feature code, e.g. SEC044"),
            o("note", "Note"),
          ],
        },
        { label: "Feature coverage", method: "GET", path: "/feature-coverage" },
        {
          label: "Map requirements to many courses",
          method: "POST",
          path: "/courses/bulk-map",
          fields: [list("courseIds", "Course IDs"), list("requirementIds", "Requirement IDs")],
        },
        {
          label: "A course's compliance card",
          method: "GET",
          path: "/courses/:id/card",
          fields: [id("Course ID")],
        },
        { label: "Courses with no requirement", method: "GET", path: "/course-coverage" },
        {
          label: "Map an assessment",
          method: "POST",
          path: "/assessments/:id/map",
          fields: [id("Assessment ID"), t("requirementId", "Requirement ID")],
        },
        {
          label: "Assessment coverage for a unit",
          method: "GET",
          path: "/units/:id/assessment-coverage",
          fields: [id("Unit ID")],
        },
      ],
    },
    {
      title: "Responsibility, review dates, history, sign-off",
      code: "REG011 · REG012 · REG023 · REG030",
      actions: [
        {
          label: "Assign owner, reviewer or backup",
          method: "POST",
          path: "/requirements/:id/owners",
          fields: [
            id("Requirement ID"),
            t("userId", "Staff user ID"),
            {
              name: "kind",
              label: "Role",
              type: "select",
              options: ["owner", "reviewer", "backup"],
            },
          ],
        },
        {
          label: "Transfer ownership",
          method: "POST",
          path: "/requirements/:id/owner/transfer",
          fields: [id("Requirement ID"), t("userId", "New owner user ID")],
        },
        { label: "Requirements with no owner", method: "GET", path: "/owner-gaps" },
        { label: "My requirements", method: "GET", path: "/my-requirements" },
        { label: "Review schedule", method: "GET", path: "/review-schedule" },
        {
          label: "Set next review",
          method: "POST",
          path: "/requirements/:id/next-review",
          fields: [id("Requirement ID"), dt("next", "Next review")],
        },
        { label: "Send reminders now", method: "POST", path: "/review-reminders/send" },
        {
          label: "Record a review",
          method: "POST",
          path: "/requirements/:id/reviews",
          fields: [
            id("Requirement ID"),
            {
              name: "outcome",
              label: "Outcome",
              type: "select",
              options: ["confirmed", "updated", "issue_found"],
            },
            t("notes", "What you checked"),
          ],
        },
        {
          label: "Review history",
          method: "GET",
          path: "/requirements/:id/reviews",
          fields: [id("Requirement ID")],
        },
        { label: "Reviews awaiting sign-off", method: "GET", path: "/reviews/awaiting-sign-off" },
        {
          label: "Sign off a review",
          method: "POST",
          path: "/reviews/:id/sign-off",
          fields: [id("Review ID"), t("statement", "Statement")],
        },
        {
          label: "Withdraw a sign-off",
          method: "POST",
          path: "/reviews/:id/revoke-sign-off",
          fields: [id("Review ID"), t("reason", "Reason")],
        },
      ],
    },
    {
      title: "Evidence: retention, access, security, accessibility",
      code: "REG026 · REG027 · REG028 · REG029",
      actions: [
        {
          label: "Link a requirement to a record class",
          method: "POST",
          path: "/requirements/:id/retention",
          fields: [
            id("Requirement ID"),
            t("recordClass", "Record class"),
            n("minDays", "At least (days)", true),
            n("maxDays", "At most (days)", true),
          ],
        },
        { label: "Check retention against the rules", method: "GET", path: "/retention-check" },
        {
          label: "Generate access-control evidence",
          method: "POST",
          path: "/evidence/access-control",
          fields: [o("requirementId", "Requirement ID")],
        },
        { label: "Past access-control evidence", method: "GET", path: "/evidence/access-control" },
        {
          label: "Attest evidence (second person)",
          method: "POST",
          path: "/evidence/:id/attest",
          fields: [id("Snapshot ID")],
        },
        { label: "Security-test evidence", method: "GET", path: "/evidence/security" },
        {
          label: "Record a security test",
          method: "POST",
          path: "/evidence/security",
          fields: [
            {
              name: "kind",
              label: "Kind",
              type: "select",
              options: [
                "pentest",
                "vulnerability_scan",
                "acceptance",
                "restore_test",
                "code_review",
              ],
            },
            t("area", "What was tested"),
            t("performedBy", "Done by"),
            dt("performedAt", "Date"),
            {
              name: "findings",
              label: "Findings",
              type: "json",
              hint: '{"critical":0,"high":0,"medium":1,"low":3}',
            },
            cb("passed", "Passed"),
            t("reportRef", "Report reference"),
          ],
        },
        { label: "Accessibility evidence", method: "GET", path: "/evidence/accessibility" },
        {
          label: "Record an accessibility test",
          method: "POST",
          path: "/evidence/accessibility",
          fields: [
            {
              name: "kind",
              label: "Kind",
              type: "select",
              options: ["automated", "manual", "screen_reader", "keyboard", "colour_contrast"],
            },
            t("area", "Page or area"),
            t("standard", "Standard, e.g. WCAG 2.1 AA"),
            t("performedBy", "Done by"),
            dt("performedAt", "Date"),
            {
              name: "findings",
              label: "Findings",
              type: "json",
              hint: '{"critical":0,"high":0,"medium":1,"low":3}',
            },
            cb("passed", "Passed"),
            t("reportRef", "Report reference"),
          ],
        },
      ],
    },
  ],
};
void sev;
