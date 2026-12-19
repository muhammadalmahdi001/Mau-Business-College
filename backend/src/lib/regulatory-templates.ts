// A26 (REG022) — the regulatory return templates the system can generate. One list drives the template picker on
// /admin/regulatory-reports, so the screen no longer hard-codes its cards. Pure data + helpers.
// `fields` are the exact CSV columns the matching endpoint in routes/regulatory-reports.ts writes (tests/lms-a26-regulatory-templates.test.ts checks this).
// Period: every return is a snapshot of current records at generation time; no template invents a reporting period the data cannot back.
export interface ReportTemplate {
  id: string;
  regulator: "TVETA" | "KNQA";
  reportType: string;
  title: string;
  description: string;
  fields: string[];
  path: string;
  filename: string;
  period: "snapshot";
}

export const REPORT_TEMPLATES: ReportTemplate[] = [
  {
    id: "tveta-trainer-credentials",
    regulator: "TVETA",
    reportType: "trainer_credentials",
    title: "Trainer credentials return",
    description:
      "Every trainer's TVETA licence number, expiry and qualifications, with missing or expired licences flagged.",
    fields: [
      "trainer_email",
      "department",
      "tveta_licence_number",
      "licence_expiry",
      "licence_status",
      "qualifications",
    ],
    path: "/regulatory-reports/tveta/trainer-credentials",
    filename: "tveta-trainer-credentials.csv",
    period: "snapshot",
  },
  {
    id: "tveta-programme-enrolment",
    regulator: "TVETA",
    reportType: "programme_enrolment",
    title: "Programme and enrolment return",
    description:
      "One row per programme: qualification level, awarding body, delivery mode and current headcount.",
    fields: [
      "programme_name",
      "qualification_level",
      "approval_status",
      "awarding_body",
      "delivery_mode",
      "currently_enrolled",
      "total_ever_enrolled",
    ],
    path: "/regulatory-reports/tveta/programme-enrolment",
    filename: "tveta-programme-enrolment.csv",
    period: "snapshot",
  },
  {
    id: "knqa-qualification-outcomes",
    regulator: "KNQA",
    reportType: "qualification_outcomes",
    title: "Qualification outcomes return",
    description: "One row per programme: qualification level against graduated and active counts.",
    fields: [
      "programme_name",
      "qualification_level",
      "approval_status",
      "awarding_body",
      "graduated_count",
      "active_count",
    ],
    path: "/regulatory-reports/knqa/qualification-outcomes",
    filename: "knqa-qualification-outcomes.csv",
    period: "snapshot",
  },
];

export const templateById = (id: string) => REPORT_TEMPLATES.find((t) => t.id === id) ?? null;

/** Newest generation per template from the batch log (batches are newest-first or not; this does not assume order). */
export function lastGenerated(
  batches: {
    regulator: string;
    reportType: string;
    createdAt: Date | string;
    recordCount: number;
  }[],
) {
  const out: Record<string, { at: string; recordCount: number }> = {};
  for (const t of REPORT_TEMPLATES) {
    const mine = batches.filter(
      (b) => b.regulator === t.regulator && b.reportType === t.reportType,
    );
    if (!mine.length) continue;
    const newest = mine.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a));
    out[t.id] = { at: new Date(newest.createdAt).toISOString(), recordCount: newest.recordCount };
  }
  return out;
}
