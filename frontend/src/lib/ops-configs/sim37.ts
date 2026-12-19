// A37 SIM — staff side of the virtual labs: labs, deadlines, problem reports, alerts, audit trail, evidence.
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
const dt = (name: string, label: string, optional = false): OpsField => ({
  name,
  label,
  type: "datetime",
  optional,
});
const id = (label = "ID") => t("id", label);
export const virtualLabOps: OpsConfig = {
  base: "/registry-sim37",
  sections: [
    {
      title: "Labs and alerts",
      code: "SIM023 · SIM028",
      actions: [
        { label: "Registered labs", method: "GET", path: "/labs" },
        {
          label: "Register a lab (e.g. the ICT lab)",
          method: "POST",
          path: "/labs",
          help: "Name the environment variables for the lab's address and shared secret, not the values.",
          fields: [
            t("code", "Code, e.g. ict-lab"),
            t("name", "Name"),
            {
              name: "family",
              label: "Family",
              type: "select",
              options: ["business", "ict", "accounting", "other"],
            },
            t("baseUrlEnv", "Address variable, e.g. ICT_LAB_URL"),
            t("ssoSecretEnv", "Secret variable, e.g. ICT_LAB_SSO_SECRET"),
          ],
        },
        {
          label: "Check a lab is reachable",
          method: "POST",
          path: "/labs/:id/health",
          fields: [id("Lab code")],
        },
        {
          label: "Switch a lab on or off",
          method: "POST",
          path: "/labs/:id/enabled",
          fields: [id("Lab code"), cb("enabled", "Enabled")],
        },
        { label: "Integration alerts", method: "GET", path: "/alerts" },
        {
          label: "Acknowledge an alert",
          method: "POST",
          path: "/alerts/:id/ack",
          fields: [id("Alert ID")],
        },
        { label: "Check the integration now", method: "POST", path: "/alerts/sweep" },
      ],
    },
    {
      title: "Deadlines",
      code: "SIM013",
      actions: [
        {
          label: "Deadlines for a unit",
          method: "GET",
          path: "/units/:id/deadlines",
          fields: [id("Unit ID")],
        },
        {
          label: "Set a lab lesson's deadline",
          method: "POST",
          path: "/lessons/:id/deadline",
          fields: [
            id("Lesson ID"),
            o("title", "Title"),
            dt("opensAt", "Opens", true),
            dt("dueAt", "Due"),
            dt("lateUntil", "Accept late work until", true),
          ],
        },
        {
          label: "Extend for one learner",
          method: "POST",
          path: "/lessons/:id/extension",
          help: "Up to 14 days, twice per learner per task.",
          fields: [
            id("Lesson ID"),
            t("studentId", "Learner ID"),
            dt("newDueAt", "New due date"),
            t("reason", "Reason"),
          ],
        },
        { label: "Send due-soon reminders now", method: "POST", path: "/deadline-reminders/send" },
      ],
    },
    {
      title: "Problem reports",
      code: "SIM017",
      actions: [
        { label: "Open problems", method: "GET", path: "/failures" },
        {
          label: "Move a report on",
          method: "POST",
          path: "/failures/:id/move",
          fields: [
            id("Report ID"),
            {
              name: "to",
              label: "Status",
              type: "select",
              options: ["open", "triaged", "resolved"],
            },
            o("resolution", "What was done (to resolve)"),
          ],
        },
      ],
    },
    {
      title: "Audit trail and evidence",
      code: "SIM020 · SIM009",
      actions: [
        { label: "Who accessed what", method: "GET", path: "/access-log" },
        { label: "Suspicious access (24 h)", method: "GET", path: "/access-log/suspicious" },
        {
          label: "Export a learner's lab evidence",
          method: "POST",
          path: "/evidence",
          fields: [
            t("studentId", "Learner ID"),
            t("unitId", "Unit ID"),
            { name: "format", label: "Format", type: "select", options: ["json", "csv"] },
          ],
        },
        {
          label: "Past exports for a learner",
          method: "GET",
          path: "/evidence/:id/history",
          fields: [id("Learner ID")],
        },
      ],
    },
  ],
};
