// A37 SEC — transport, request protection, secrets, retention, reviews and acceptance testing.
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
const n = (name: string, label: string): OpsField => ({ name, label, type: "number" });
const dt = (name: string, label: string): OpsField => ({ name, label, type: "datetime" });
const id = (label = "ID") => t("id", label);
const list = (name: string, label: string): OpsField => ({ name, label, type: "list" });
export const securityHardeningOps: OpsConfig = {
  base: "/registry-sec37",
  sections: [
    {
      title: "Transport and browser protection",
      code: "SEC001 · SEC006 · SEC008 · SEC009",
      actions: [
        { label: "What the server sees about this connection", method: "GET", path: "/transport" },
        {
          label: "HTTPS and HSTS",
          method: "POST",
          path: "/https",
          fields: [
            cb("enabled", "Redirect to HTTPS"),
            n("hstsDays", "HSTS days"),
            cb("subdomains", "Include subdomains"),
            cb("preload", "Preload"),
          ],
        },
        { label: "Cross-site request protection report", method: "GET", path: "/csrf" },
        {
          label: "Switch cross-site protection",
          method: "POST",
          path: "/csrf",
          fields: [cb("on", "On")],
        },
        { label: "Cookie policy self-test", method: "GET", path: "/cookies" },
        { label: "CSP violations summary", method: "GET", path: "/csp" },
        {
          label: "CSP settings",
          method: "POST",
          path: "/csp",
          fields: [
            cb("reportOnly", "Report only (do not enforce)"),
            list("extraConnect", "Extra connect sources"),
            list("extraImg", "Extra image sources"),
          ],
        },
      ],
    },
    {
      title: "Limits, abuse and resilience",
      code: "SEC015 · SEC017 · SEC055 · SEC058",
      actions: [
        { label: "Rate-limit status", method: "GET", path: "/rate-limit" },
        {
          label: "Switch rate limiting",
          method: "POST",
          path: "/rate-limit",
          fields: [cb("enabled", "On")],
        },
        { label: "Blocked clients and abuse events", method: "GET", path: "/abuse" },
        {
          label: "Switch abuse protection",
          method: "POST",
          path: "/abuse/switch",
          fields: [cb("on", "On")],
        },
        {
          label: "Lift a block",
          method: "POST",
          path: "/abuse/unblock",
          fields: [t("key", "Client key, e.g. u:abc or ip:1.2.3.4")],
        },
        { label: "Session timeouts", method: "GET", path: "/session-timeouts" },
        {
          label: "Set session timeouts",
          method: "POST",
          path: "/session-timeouts",
          fields: [
            n("absoluteMinutes", "Session length (min)"),
            n("idleMinutes", "Idle timeout (min, 0 = off)"),
            n("privilegedAbsoluteMinutes", "Privileged session length (min)"),
          ],
        },
        { label: "Load and timeout status", method: "GET", path: "/dos" },
        {
          label: "Set load limits",
          method: "POST",
          path: "/dos",
          fields: [
            n("maxInFlight", "Concurrent requests"),
            n("headersTimeoutMs", "Header timeout ms"),
            n("requestTimeoutMs", "Request timeout ms"),
            n("keepAliveTimeoutMs", "Keep-alive ms"),
            n("authBodyKb", "Sign-in body limit KB"),
            n("defaultBodyMb", "Body limit MB"),
          ],
        },
      ],
    },
    {
      title: "Monitoring and alerts",
      code: "SEC057",
      actions: [
        { label: "Open alerts", method: "GET", path: "/alerts" },
        {
          label: "Acknowledge or close",
          method: "POST",
          path: "/alerts/:id/ack",
          fields: [id("Alert ID"), cb("close", "Close it")],
        },
        { label: "Check now", method: "POST", path: "/alerts/sweep" },
      ],
    },
    {
      title: "Encryption, keys and service accounts",
      code: "SEC019 · SEC020 · SEC022",
      actions: [
        { label: "Key versions", method: "GET", path: "/encryption" },
        {
          label: "Rotate to a new key",
          method: "POST",
          path: "/encryption/rotate",
          help: "Name an environment variable holding a 32+ character random key.",
          fields: [t("envName", "Variable name, e.g. FIELD_KEY_V2")],
        },
        {
          label: "Re-encrypt records to the active key",
          method: "POST",
          path: "/encryption/reencrypt",
        },
        {
          label: "Mark an old key compromised",
          method: "POST",
          path: "/encryption/compromised",
          fields: [n("version", "Key version")],
        },
        {
          label: "Store a sensitive number encrypted",
          method: "POST",
          path: "/fields",
          fields: [
            t("entityType", "Record type, e.g. StaffProfile"),
            t("entityId", "Record ID"),
            t("kind", "nationalId, passport, kraPin, bankAccount or guardianId"),
            t("value", "Number"),
          ],
        },
        {
          label: "Reveal a stored number (audited)",
          method: "POST",
          path: "/fields/reveal",
          fields: [
            t("entityType", "Record type"),
            t("entityId", "Record ID"),
            t("kind", "Kind"),
            t("reason", "Why you need it"),
          ],
        },
        {
          label: "Masked numbers for a record",
          method: "GET",
          path: "/fields/:id/masked",
          fields: [id("Record ID")],
        },
        {
          label: "Is a number already registered?",
          method: "POST",
          path: "/fields/exists",
          fields: [t("kind", "Kind"), t("value", "Number")],
        },
        {
          label: "Move existing staff ID numbers into encrypted storage",
          method: "POST",
          path: "/fields/migrate-staff",
        },
        { label: "Service accounts", method: "GET", path: "/service-accounts" },
        {
          label: "Create a service account",
          method: "POST",
          path: "/service-accounts",
          help: "Name like svc-moodle-sync, up to 5 scopes. The token is shown once.",
          fields: [
            t("name", "Name"),
            t("purpose", "What it is for"),
            list("scopes", "Scopes"),
            dt("expiresAt", "Expires"),
          ],
        },
        {
          label: "Disable or enable",
          method: "POST",
          path: "/service-accounts/:id/status",
          fields: [
            id("Account ID"),
            { name: "status", label: "Status", type: "select", options: ["active", "disabled"] },
          ],
        },
        {
          label: "Issue a new token",
          method: "POST",
          path: "/service-accounts/:id/rotate",
          fields: [id("Account ID")],
        },
      ],
    },
    {
      title: "Retention, minimisation and holds",
      code: "SEC027 · SEC038 · SEC044",
      actions: [
        { label: "Audit-log retention", method: "GET", path: "/audit-retention" },
        {
          label: "Set audit retention (days)",
          method: "POST",
          path: "/audit-retention",
          fields: [n("days", "Days (at least 2555)")],
        },
        {
          label: "Purge sealed, expired audit logs",
          method: "POST",
          path: "/audit-retention/purge",
          fields: [t("confirm", 'Type "PURGE AUDIT LOGS"')],
        },
        { label: "Data-minimisation report", method: "GET", path: "/minimisation" },
        { label: "Field inventory", method: "GET", path: "/minimisation/inventory" },
        {
          label: "Record why a field is collected",
          method: "POST",
          path: "/minimisation/inventory",
          fields: [
            t("model", "Model, e.g. Student"),
            t("field", "Field, e.g. dateOfBirth"),
            t("purpose", "Purpose"),
            t("legalBasis", "Legal basis"),
            cb("required", "Required"),
          ],
        },
        { label: "Retention rules", method: "GET", path: "/retention/rules" },
        {
          label: "Set a retention rule",
          method: "POST",
          path: "/retention/rules",
          fields: [
            t("recordClass", "Record class, e.g. failed_logins"),
            n("retainDays", "Keep (days)"),
            { name: "action", label: "Action", type: "select", options: ["delete", "review"] },
            t("basis", "Basis"),
            cb("enabled", "Enabled"),
          ],
        },
        { label: "Legal holds", method: "GET", path: "/retention/holds" },
        {
          label: "Place a hold",
          method: "POST",
          path: "/retention/holds",
          fields: [
            t("recordClass", "Record class"),
            t("reference", "Case reference"),
            t("reason", "Reason"),
          ],
        },
        {
          label: "Release a hold",
          method: "POST",
          path: "/retention/holds/:id/release",
          fields: [id("Hold ID")],
        },
        {
          label: "Run retention (dry run by default)",
          method: "POST",
          path: "/retention/run",
          fields: [cb("dryRun", "Dry run only")],
        },
      ],
    },
    {
      title: "Access reviews, test data, acceptance",
      code: "SEC049 · SEC053 · SEC051 · SEC060",
      actions: [
        {
          label: "Open a data-access review",
          method: "POST",
          path: "/reviews/data/open",
          fields: [t("title", "Title"), dt("dueAt", "Due")],
        },
        { label: "Data-access review", method: "GET", path: "/reviews/data" },
        {
          label: "Open a privileged-access review",
          method: "POST",
          path: "/reviews/privileged/open",
          fields: [t("title", "Title"), dt("dueAt", "Due")],
        },
        { label: "Privileged-access review", method: "GET", path: "/reviews/privileged" },
        {
          label: "Decide on an account",
          method: "POST",
          path: "/reviews/items/:id/decide",
          fields: [
            id("Item ID"),
            {
              name: "decision",
              label: "Decision",
              type: "select",
              options: ["keep", "reduce", "remove"],
            },
            o("note", "Note (required unless keep)"),
          ],
        },
        {
          label: "Sign the review off",
          method: "POST",
          path: "/reviews/:id/sign-off",
          fields: [id("Review ID")],
        },
        { label: "Is this environment safe for testing?", method: "GET", path: "/test-data" },
        {
          label: "Masked copy of a table",
          method: "POST",
          path: "/test-data/masked-export",
          fields: [
            {
              name: "entity",
              label: "Table",
              type: "select",
              options: ["users", "students", "trainers"],
            },
          ],
        },
        { label: "Acceptance history", method: "GET", path: "/acceptance" },
        {
          label: "Run security acceptance tests",
          method: "POST",
          path: "/acceptance/run",
          help: "List the manual items already signed off, e.g. Penetration test report reviewed.",
          fields: [list("manualSignedOff", "Manual items signed off")],
        },
      ],
    },
  ],
};
