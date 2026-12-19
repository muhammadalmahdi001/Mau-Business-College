// A37 — data governance (DATA012, DATA019–DATA021, DATA034, DATA035). Imports themselves are run on the Data import page.
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const cb = (name: string, label: string): OpsField => ({ name, label, type: "checkbox" });
const id = (label = "ID") => t("id", label);
export const dataGovernanceOps: OpsConfig = {
  base: "/registry-data37",
  sections: [
    {
      title: "Import sessions: resume and roll back",
      code: "DATA019 · DATA020",
      actions: [
        {
          label: "What can be done with an import",
          method: "GET",
          path: "/sessions/:id",
          fields: [id("Import session ID")],
        },
        {
          label: "Rows to fix and upload again",
          method: "GET",
          path: "/sessions/:id/resume.csv",
          fields: [id("Import session ID")],
        },
        {
          label: "Can it be rolled back?",
          method: "GET",
          path: "/sessions/:id/rollback-status",
          fields: [id("Import session ID")],
        },
        {
          label: "Roll the import back",
          method: "POST",
          path: "/sessions/:id/rollback",
          help: "Allowed for 7 days, and only while nothing the import created has been used.",
          fields: [id("Import session ID")],
        },
      ],
    },
    {
      title: "Approval of sensitive imports",
      code: "DATA021",
      actions: [
        { label: "Imports waiting for approval", method: "GET", path: "/approvals/pending" },
        { label: "My imports waiting or rejected", method: "GET", path: "/approvals/mine" },
        {
          label: "Approve or reject",
          method: "POST",
          path: "/approvals/:id/decide",
          help: "You cannot approve a file you uploaded.",
          fields: [
            id("Import session ID"),
            cb("approve", "Approve"),
            t("note", "Reason (needed to reject)", { optional: true }),
          ],
        },
        {
          label: "Require approval for grade and account imports",
          method: "POST",
          path: "/approvals/switch",
          fields: [cb("on", "Switch on")],
        },
      ],
    },
    {
      title: "Migration checks",
      code: "DATA034 · DATA035",
      actions: [
        {
          label: "Validate a migration",
          method: "POST",
          path: "/migration/validate",
          help: 'Row counts in the old system, e.g. {"students":1200,"units":85}. Entities: students, trainers, units, courses, enrollments, attendance, competencyRecords.',
          fields: [
            t("sourceLabel", "Old system / extract name"),
            { name: "sourceCounts", label: "Source counts", type: "json" },
          ],
        },
        { label: "Past validations", method: "GET", path: "/migration/validations" },
        {
          label: "Reconcile against an extract",
          method: "POST",
          path: "/migration/reconcile",
          help: 'Extract per entity, e.g. {"students":[{"admissionNumber":"B13/1","studentNumber":"S1","fullName":"Jane","intake":"2026","studyMode":"FULL_TIME"}]}. Entities: students, units, trainers, courses.',
          fields: [
            t("sourceLabel", "Old system / extract name"),
            { name: "extracts", label: "Extracts", type: "json" },
          ],
        },
        { label: "Past reconciliations", method: "GET", path: "/migration/reconciliations" },
      ],
    },
  ],
};
