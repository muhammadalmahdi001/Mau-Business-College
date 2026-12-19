// A35 — security operations (SEC026/028/029/030/036/037). Anyone can report an incident; the rest is the ICT office.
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
const num = (name: string, label: string, optional = false): OpsField =>
  ({ name, label, type: "number", optional }) as OpsField;
const ck = (name: string, label: string): OpsField =>
  ({ name, label, type: "checkbox" }) as OpsField;
const SEV = ["low", "medium", "high", "critical"];
export const securityOps: OpsConfig = {
  base: "/registry-sec",
  sections: [
    {
      title: "Audit-log tamper check",
      code: "SEC026",
      actions: [
        { label: "Seal status", method: "GET", path: "/audit-seal/status" },
        {
          label: "Verify the chain",
          method: "GET",
          path: "/audit-seal/verify",
          fields: [num("last", "How many recent seals", true)],
        },
        { label: "Seal now", method: "POST", path: "/audit-seal/seal-now" },
      ],
    },
    {
      title: "Security incidents",
      code: "SEC028 · SEC029",
      actions: [
        {
          label: "Report an incident",
          method: "POST",
          path: "/incidents",
          fields: [
            t("title", "Title"),
            t("description", "What happened", { type: "textarea" }),
            sel("category", "Kind", [
              "unauthorised_access",
              "data_exposure",
              "malware",
              "phishing",
              "account_compromise",
              "denial_of_service",
              "lost_device",
              "misconfiguration",
              "insider",
              "other",
            ]),
            sel("severity", "How serious", SEV),
            dt("detectedAt", "When you noticed it", true),
            ck("affectsPersonalData", "Personal data may be involved"),
          ],
        },
        { label: "My reports", method: "GET", path: "/incidents/mine" },
        {
          label: "Incident register",
          method: "GET",
          path: "/incidents",
          fields: [
            sel(
              "status",
              "Status",
              ["reported", "triaged", "contained", "eradicated", "recovered", "closed"],
              true,
            ),
            sel("severity", "Severity", SEV, true),
          ],
        },
        {
          label: "One incident and its timeline",
          method: "GET",
          path: "/incidents/:id",
          fields: [id("Incident ID")],
        },
        {
          label: "Assign",
          method: "POST",
          path: "/incidents/:id/assign",
          fields: [id("Incident ID"), t("assigneeId", "Assignee user ID")],
        },
        {
          label: "Move to the next stage",
          method: "POST",
          path: "/incidents/:id/advance",
          fields: [
            id("Incident ID"),
            sel("to", "Next stage", ["triaged", "contained", "eradicated", "recovered", "closed"]),
            t("note", "What was done", { type: "textarea" }),
            t("rootCause", "Root cause (to close)", { optional: true }),
            t("lessons", "Lessons learnt (to close)", { optional: true }),
          ],
        },
        {
          label: "Record that the regulator was told",
          method: "POST",
          path: "/incidents/:id/regulator-notified",
          fields: [id("Incident ID"), t("note", "Who, when and how")],
        },
        { label: "Check response times now", method: "POST", path: "/incidents/sweep" },
      ],
    },
    {
      title: "Vulnerabilities",
      code: "SEC030",
      actions: [
        {
          label: "Record a vulnerability",
          method: "POST",
          path: "/vulnerabilities",
          fields: [
            t("title", "Title"),
            t("component", "Component"),
            sel("source", "Found by", [
              "manual",
              "dependency",
              "sast",
              "dast",
              "pentest",
              "vendor",
              "report",
            ]),
            sel("severity", "Severity (or give CVSS)", SEV, true),
            num("cvss", "CVSS 0–10", true),
            t("ownerId", "Owner user ID", { optional: true }),
          ],
        },
        {
          label: "Register",
          method: "GET",
          path: "/vulnerabilities",
          fields: [
            sel(
              "status",
              "Status",
              ["open", "in_progress", "fixed", "accepted", "false_positive"],
              true,
            ),
            sel("severity", "Severity", SEV, true),
            sel("overdueOnly", "Overdue only", ["true", "false"], true),
          ],
        },
        {
          label: "Assign an owner",
          method: "POST",
          path: "/vulnerabilities/:id/owner",
          fields: [id("Vulnerability ID"), t("ownerId", "Owner user ID")],
        },
        {
          label: "Mark fixed",
          method: "POST",
          path: "/vulnerabilities/:id/fixed",
          fields: [id("Vulnerability ID"), t("note", "How it was fixed", { type: "textarea" })],
        },
        {
          label: "Not a real vulnerability",
          method: "POST",
          path: "/vulnerabilities/:id/false-positive",
          fields: [id("Vulnerability ID"), t("note", "Why", { type: "textarea" })],
        },
        {
          label: "Accept the risk for now",
          method: "POST",
          path: "/vulnerabilities/:id/accept-risk",
          fields: [
            id("Vulnerability ID"),
            t("reason", "Why", { type: "textarea" }),
            dt("until", "Review again on"),
          ],
        },
        { label: "Check overdue now", method: "POST", path: "/vulnerabilities/sweep" },
      ],
    },
    {
      title: "Backup restore tests and disaster recovery",
      code: "SEC036 · SEC037",
      actions: [
        {
          label: "Plan a restore test",
          method: "POST",
          path: "/restore-tests",
          fields: [
            t("scope", "Which backup"),
            dt("scheduledFor", "When"),
            num("targetMinutes", "Target minutes"),
          ],
        },
        {
          label: "Record restore result",
          method: "POST",
          path: "/restore-tests/:id/result",
          fields: [
            id("Test ID"),
            num("actualMinutes", "Minutes it took"),
            ck("checksumVerified", "Checksum matched"),
            t("findings", "Findings", { type: "textarea", optional: true }),
          ],
        },
        { label: "Restore tests", method: "GET", path: "/restore-tests" },
        { label: "Is a restore test due?", method: "GET", path: "/restore-tests/due" },
        {
          label: "Plan a DR exercise",
          method: "POST",
          path: "/dr-exercises",
          fields: [
            t("scope", "Scenario"),
            dt("scheduledFor", "When"),
            num("targetMinutes", "Recovery target (minutes)"),
            num("dataLossMinutesTarget", "Data-loss limit (minutes)"),
          ],
        },
        {
          label: "Record DR result",
          method: "POST",
          path: "/dr-exercises/:id/result",
          fields: [
            id("Exercise ID"),
            num("actualMinutes", "Minutes to recover"),
            num("dataLossMinutesActual", "Minutes of data lost"),
            t("findings", "Findings", { type: "textarea", optional: true }),
          ],
        },
        { label: "DR exercises", method: "GET", path: "/dr-exercises" },
        { label: "Is a DR exercise due?", method: "GET", path: "/dr-exercises/due" },
      ],
    },
  ],
};
