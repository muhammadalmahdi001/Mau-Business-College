// A36 — security governance (SEC021, SEC031–SEC035, SEC045–SEC048, SEC059).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const o = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField =>
  t(name, label, { optional: true, ...extra });
const n = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "number",
  ...extra,
});
const cb = (name: string, label: string): OpsField => ({ name, label, type: "checkbox" });
const dt = (name: string, label: string, optional = false): OpsField => ({
  name,
  label,
  type: "datetime",
  optional,
});
const id = (label = "ID") => t("id", label);
const area = (name: string, label: string): OpsField => ({ name, label, type: "textarea" });
const list = (name: string, label: string): OpsField => ({ name, label, type: "list" });
export const securityGovernanceOps: OpsConfig = {
  base: "/registry-sec36",
  sections: [
    {
      title: "Keys, backups, recovery objectives",
      code: "SEC021 · SEC035 · SEC059",
      actions: [
        { label: "Key register", method: "GET", path: "/keys" },
        {
          label: "Register a key",
          method: "POST",
          path: "/keys",
          help: "Use the environment-variable name, for example JWT_SECRET. Never type the value.",
          fields: [
            t("name", "Name"),
            t("purpose", "What it protects"),
            n("rotateEveryDays", "Rotate every (days)"),
            dt("lastRotatedAt", "Last rotated", true),
          ],
        },
        {
          label: "Record a rotation",
          method: "POST",
          path: "/keys/:id/rotated",
          fields: [id("Key ID"), dt("rotatedAt", "Rotated on", true)],
        },
        { label: "Retire a key", method: "POST", path: "/keys/:id/retire", fields: [id("Key ID")] },
        { label: "Send due reminders", method: "POST", path: "/keys/sweep" },
        { label: "Backup protection report", method: "GET", path: "/backups" },
        {
          label: "Record a backup",
          method: "POST",
          path: "/backups",
          fields: [
            t("name", "Name"),
            dt("takenAt", "Taken"),
            t("location", "Where it is kept"),
            t("sha256", "SHA-256 checksum"),
            n("sizeBytes", "Size (bytes)", { optional: true }),
            cb("encrypted", "Encrypted"),
            cb("offsite", "Off-site copy exists"),
          ],
        },
        {
          label: "Verify a backup's checksum",
          method: "POST",
          path: "/backups/:id/verify",
          fields: [id("Backup ID"), t("sha256", "Checksum of the stored copy")],
        },
        { label: "Check for a stale backup", method: "POST", path: "/backups/stale-check" },
        { label: "Recovery objectives and status", method: "GET", path: "/objectives" },
        {
          label: "Set an objective",
          method: "POST",
          path: "/objectives",
          fields: [
            t("systemName", "System"),
            {
              name: "tier",
              label: "Tier",
              type: "select",
              options: ["critical", "standard", "low"],
            },
            n("rpoMinutes", "RPO (minutes of data)"),
            n("rtoMinutes", "RTO (minutes down)"),
          ],
        },
        {
          label: "Approve an objective",
          method: "POST",
          path: "/objectives/:id/approve",
          fields: [id("Objective ID")],
        },
      ],
    },
    {
      title: "Security testing",
      code: "SEC031 · SEC032 · SEC033 · SEC034",
      actions: [
        {
          label: "Import npm audit report",
          method: "POST",
          path: "/scans/dependency",
          help: "Paste the output of: npm audit --json",
          fields: [area("report", "Report")],
        },
        { label: "Dependency scan history", method: "GET", path: "/scans/dependency" },
        {
          label: "Import SARIF report",
          method: "POST",
          path: "/scans/sast",
          fields: [o("tool", "Tool (CodeQL, Semgrep…)"), area("report", "SARIF JSON")],
        },
        { label: "Static scan history", method: "GET", path: "/scans/sast" },
        {
          label: "Import OWASP ZAP report",
          method: "POST",
          path: "/scans/dast",
          fields: [area("report", "ZAP JSON")],
        },
        { label: "Dynamic scan history", method: "GET", path: "/scans/dast" },
        { label: "Penetration tests", method: "GET", path: "/pentests" },
        {
          label: "Plan a test",
          method: "POST",
          path: "/pentests",
          fields: [
            t("title", "Title"),
            t("vendor", "Testing firm"),
            area("scope", "Scope: what is and isn't tested"),
            dt("startsOn", "Starts"),
            dt("endsOn", "Ends"),
          ],
        },
        {
          label: "Move a test along",
          method: "POST",
          path: "/pentests/:id/advance",
          help: "planned → in_progress → reported → closed. A summary is needed to report.",
          fields: [
            id("Test ID"),
            {
              name: "to",
              label: "To",
              type: "select",
              options: ["in_progress", "reported", "closed"],
            },
            o("summary", "Summary"),
          ],
        },
        {
          label: "Log a finding",
          method: "POST",
          path: "/pentests/:id/findings",
          fields: [
            id("Test ID"),
            t("title", "Finding"),
            t("component", "Where"),
            {
              name: "severity",
              label: "Severity",
              type: "select",
              options: ["low", "medium", "high", "critical"],
            },
            n("cvss", "CVSS", { optional: true }),
            o("description", "Details"),
          ],
        },
        {
          label: "Mark retested",
          method: "POST",
          path: "/pentests/:id/retested",
          fields: [id("Test ID")],
        },
      ],
    },
    {
      title: "Privacy and data protection",
      code: "SEC045 · SEC046 · SEC047 · SEC048",
      actions: [
        {
          label: "Privacy-impact assessments",
          method: "GET",
          path: "/pia",
          fields: [o("status", "Status")],
        },
        { label: "Open one", method: "GET", path: "/pia/:id", fields: [id("Assessment ID")] },
        {
          label: "Write an assessment",
          method: "POST",
          path: "/pia",
          help: 'Risks: [{"risk":"…","likelihood":1-5,"impact":1-5,"mitigation":"…"}]',
          fields: [
            t("title", "Title"),
            t("systemName", "System"),
            area("purpose", "Purpose of processing"),
            list("dataCategories", "Data categories (comma-separated)"),
            cb("specialCategory", "Includes special-category data"),
            { name: "risks", label: "Risks", type: "json" },
          ],
        },
        {
          label: "Submit for review",
          method: "POST",
          path: "/pia/:id/submit",
          fields: [id("Assessment ID")],
        },
        {
          label: "Approve / reject",
          method: "POST",
          path: "/pia/:id/decide",
          fields: [id("Assessment ID"), cb("approve", "Approve"), t("note", "Reason")],
        },
        { label: "Breach response board", method: "GET", path: "/breach" },
        {
          label: "Draft a breach notice",
          method: "POST",
          path: "/breach/notices",
          help: "Regulator notices are pre-filled from the incident. For affected people, list their user IDs.",
          fields: [
            t("incidentId", "Incident ID"),
            {
              name: "audience",
              label: "Audience",
              type: "select",
              options: ["regulator", "data_subjects"],
            },
            o("body", "Wording (leave blank for the standard text)"),
            list("recipients", "Affected user IDs"),
            n("affected", "People affected", { optional: true }),
          ],
        },
        {
          label: "Approve a notice (second person)",
          method: "POST",
          path: "/breach/notices/:id/approve",
          fields: [id("Notice ID")],
        },
        {
          label: "Send / record as sent",
          method: "POST",
          path: "/breach/notices/:id/send",
          fields: [id("Notice ID")],
        },
        { label: "Check 72-hour deadlines", method: "POST", path: "/breach/deadline-check" },
        { label: "Processor inventory", method: "GET", path: "/processors" },
        {
          label: "Add a processor",
          method: "POST",
          path: "/processors",
          fields: [
            t("name", "Name"),
            t("service", "What it does"),
            list("dataCategories", "Personal data it handles"),
            t("country", "Where it processes"),
            {
              name: "riskTier",
              label: "Risk",
              type: "select",
              options: ["low", "medium", "high"],
              optional: true,
            },
            o("contactEmail", "Contact e-mail"),
            n("reviewEveryDays", "Review every (days)", { optional: true }),
          ],
        },
        {
          label: "Record the agreement",
          method: "POST",
          path: "/processors/:id/agreement",
          fields: [id("Processor ID"), dt("signedOn", "Signed"), dt("expiresOn", "Expires", true)],
        },
        {
          label: "Record a review",
          method: "POST",
          path: "/processors/:id/reviewed",
          fields: [id("Processor ID")],
        },
        {
          label: "Retire a processor",
          method: "POST",
          path: "/processors/:id/retire",
          fields: [id("Processor ID")],
        },
        { label: "Transfer reviews", method: "GET", path: "/transfers" },
        { label: "Abroad with no approved review", method: "GET", path: "/transfers/unreviewed" },
        {
          label: "Request a transfer review",
          method: "POST",
          path: "/transfers",
          fields: [
            t("processorId", "Processor ID"),
            t("country", "Destination country"),
            {
              name: "mechanism",
              label: "Legal mechanism",
              type: "select",
              options: ["adequacy", "standard_clauses", "binding_rules", "consent", "none"],
            },
            area("safeguards", "Safeguards"),
          ],
        },
        {
          label: "Decide a transfer",
          method: "POST",
          path: "/transfers/:id/decide",
          fields: [id("Review ID"), cb("approve", "Approve"), t("note", "Reason")],
        },
      ],
    },
  ],
};
