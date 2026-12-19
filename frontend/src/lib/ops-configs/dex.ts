// A35 — data exports (DATA024/026/028/030/032/033).
import type { OpsConfig, OpsField } from "../../components/portal/OpsConsole";
const t = (name: string, label: string, extra: Partial<OpsField> = {}): OpsField => ({
  name,
  label,
  type: "text",
  ...extra,
});
const id = (label: string) => t("id", label);
export const dataExportStaffOps: OpsConfig = {
  base: "/registry-dex",
  sections: [
    {
      title: "Ask for an export",
      code: "DATA024 · DATA026 · DATA028 · DATA032",
      actions: [
        { label: "What can I export?", method: "GET", path: "/kinds" },
        {
          label: "Start an export",
          method: "POST",
          path: "/jobs",
          help: 'Example parameters: {"programmeId":"…","from":"2026-01-01T00:00:00Z","to":"2026-06-30T00:00:00Z"}. Attendance needs a course, programme or date range.',
          fields: [
            {
              name: "kind",
              label: "What",
              type: "select",
              options: ["courses", "attendance", "assessments"],
            },
            { name: "params", label: "Filters (JSON)", type: "json", optional: true },
          ],
        },
        {
          label: "My exports",
          method: "GET",
          path: "/jobs",
          fields: [
            {
              name: "all",
              label: "Everyone's (admins)",
              type: "select",
              options: ["true", "false"],
              optional: true,
            },
          ],
        },
        { label: "One export", method: "GET", path: "/jobs/:id", fields: [id("Export ID")] },
        {
          label: "Cancel an export",
          method: "POST",
          path: "/jobs/:id/cancel",
          fields: [id("Export ID")],
        },
      ],
    },
    {
      title: "Download and expiry",
      code: "DATA033",
      actions: [
        {
          label: "Download (needs the token)",
          method: "POST",
          path: "/jobs/:id/download",
          fields: [id("Export ID"), t("token", "Download token")],
        },
        {
          label: "Remove the file now",
          method: "POST",
          path: "/jobs/:id/revoke",
          fields: [id("Export ID")],
        },
        {
          label: "Who downloaded it",
          method: "GET",
          path: "/jobs/:id/downloads",
          fields: [id("Export ID")],
        },
      ],
    },
  ],
};
export const myDataOps: OpsConfig = {
  base: "/registry-dex",
  sections: [
    {
      title: "Take my data with me",
      code: "DATA030",
      actions: [
        { label: "What is included", method: "GET", path: "/my-data/sections" },
        { label: "When I last asked", method: "GET", path: "/my-data/last" },
        {
          label: "Download my data (JSON)",
          method: "POST",
          path: "/my-data",
          fields: [
            {
              name: "sections",
              label: "Sections",
              type: "list",
              hint: "profile, enrolments, results, attendance, submissions, feedback, notifications",
            } as OpsField,
          ],
        },
      ],
    },
  ],
};
