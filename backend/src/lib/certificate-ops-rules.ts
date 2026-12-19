// A32 CER001,005,006,014,016,019-023,025 — pure certificate operations rules (no prisma import).
export const TEMPLATE_FIELDS = [
  "student",
  "studentNumber",
  "course",
  "grade",
  "date",
  "code",
  "institution",
  "signatory",
] as const;
export const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// CER005 — templates
export function templateProblem(i: {
  name: string;
  bodyText: string;
  kind?: string;
}): string | null {
  if ((i.name ?? "").trim().length < 3 || i.name.trim().length > 80)
    return "A template name is 3 to 80 characters.";
  if ((i.bodyText ?? "").trim().length < 20 || i.bodyText.length > 2000)
    return "The certificate wording must be 20 to 2000 characters.";
  if (i.kind && !["course", "programme", "award"].includes(i.kind))
    return "Pick course, programme or award.";
  const unknown = [...i.bodyText.matchAll(/\{\{\s*([A-Za-z]+)\s*\}\}/g)]
    .map((m) => m[1])
    .filter((f) => !(TEMPLATE_FIELDS as readonly string[]).includes(f));
  if (unknown.length)
    return `Unknown placeholder: ${[...new Set(unknown)].map((u) => `{{${u}}}`).join(", ")}. Use ${TEMPLATE_FIELDS.map((f) => `{{${f}}}`).join(", ")}.`;
  if (!/\{\{\s*student\s*\}\}/.test(i.bodyText)) return "The wording must include {{student}}.";
  if (!/\{\{\s*(course|code)\s*\}\}/.test(i.bodyText))
    return "The wording must include {{course}} or {{code}}.";
  return null;
}
/** Fills placeholders; values are plain text (escaping happens when the document is built). */
export function renderTemplate(
  body: string,
  vars: Partial<Record<(typeof TEMPLATE_FIELDS)[number], string>>,
): string {
  return body.replace(
    /\{\{\s*([A-Za-z]+)\s*\}\}/g,
    (_m, f: string) => vars[f as (typeof TEMPLATE_FIELDS)[number]] ?? "",
  );
}
export const DEFAULT_TEMPLATE_BODY =
  "This certifies that {{student}} ({{studentNumber}}) has successfully completed {{course}} with a result of {{grade}} on {{date}}. Verification code: {{code}}.";

// CER006 — eligibility
export type CertRule = {
  requireCompletion: boolean;
  minGradePercent: number | null;
  minAttendancePercent: number | null;
  blockOnHold: boolean;
};
export const DEFAULT_CERT_RULE: CertRule = {
  requireCompletion: false, // off by default so existing issuing is unchanged; courses opt in
  minGradePercent: null,
  minAttendancePercent: null,
  blockOnHold: true,
};
export function certRuleProblem(r: {
  minGradePercent?: number | null;
  minAttendancePercent?: number | null;
}): string | null {
  for (const [k, v] of [
    ["grade", r.minGradePercent],
    ["attendance", r.minAttendancePercent],
  ] as const)
    if (v !== null && v !== undefined && (!Number.isInteger(v) || v < 0 || v > 100))
      return `The minimum ${k} must be a whole percent from 0 to 100.`;
  return null;
}
export function eligibilityReasons(i: {
  rule: CertRule;
  enrollmentStatus: string | null;
  percent: number | null;
  attendanceRate: number | null;
  hasHold: boolean;
  resultsWithheld: boolean;
}): string[] {
  const out: string[] = [];
  if (!i.enrollmentStatus || i.enrollmentStatus === "withdrawn")
    out.push("The student is not enrolled in this course.");
  else if (i.rule.requireCompletion && i.enrollmentStatus !== "completed")
    out.push("The course is not marked completed for this student.");
  if (i.rule.minGradePercent !== null) {
    if (i.percent === null) out.push("There is no course grade yet.");
    else if (i.percent < i.rule.minGradePercent)
      out.push(`The course grade is ${i.percent}% but ${i.rule.minGradePercent}% is required.`);
  }
  if (i.rule.minAttendancePercent !== null) {
    if (i.attendanceRate === null) out.push("There is no attendance record yet.");
    else if (i.attendanceRate < i.rule.minAttendancePercent)
      out.push(
        `Attendance is ${i.attendanceRate}% but ${i.rule.minAttendancePercent}% is required.`,
      );
  }
  if (i.rule.blockOnHold && i.hasHold)
    out.push("There is an active access restriction on this enrolment.");
  if (i.resultsWithheld) out.push("A result for this student is being withheld.");
  return out;
}

// CER025 — who may issue
export type CertPolicy = {
  autoIssue: boolean;
  directIssuerRoles: string[];
  requireApprovalForOthers: boolean;
};
export const DEFAULT_CERT_POLICY: CertPolicy = {
  autoIssue: false,
  directIssuerRoles: ["REGISTRAR", "SUPER_ADMIN", "PRINCIPAL"],
  requireApprovalForOthers: true,
};
export function normaliseCertPolicy(raw: unknown): CertPolicy {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const roles = Array.isArray(o.directIssuerRoles)
    ? (o.directIssuerRoles as unknown[]).filter(
        (r): r is string => typeof r === "string" && /^[A-Z_]{3,40}$/.test(r),
      )
    : DEFAULT_CERT_POLICY.directIssuerRoles;
  return {
    autoIssue: typeof o.autoIssue === "boolean" ? o.autoIssue : false,
    directIssuerRoles: roles.length ? roles : DEFAULT_CERT_POLICY.directIssuerRoles,
    requireApprovalForOthers:
      typeof o.requireApprovalForOthers === "boolean" ? o.requireApprovalForOthers : true,
  };
}
export function issuePath(p: CertPolicy, role: string): "direct" | "request" | "denied" {
  if (["STUDENT", "PARENT"].includes(role)) return "denied";
  if (p.directIssuerRoles.includes(role)) return "direct";
  return p.requireApprovalForOthers ? "request" : "direct";
}
export function issueRequestDecisionProblem(
  r: { status: string; requestedById: string },
  approverId: string,
  approverRole: string,
  p: CertPolicy,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (r.status !== "pending") return "This request has already been decided.";
  if (r.requestedById === approverId)
    return "A different person must approve a certificate you asked for.";
  if (!p.directIssuerRoles.includes(approverRole))
    return "Your role cannot approve certificate issuance.";
  if (!approve && !(note ?? "").trim()) return "Say why it was refused.";
  return null;
}

// CER019/020 — badges
export const BADGE_CRITERIA_KINDS = [
  "course_completion",
  "grade_at_least",
  "attendance_at_least",
  "manual",
] as const;
export function badgeCriteriaProblem(i: {
  kind: string;
  threshold?: number | null;
  courseId?: string | null;
}): string | null {
  if (!(BADGE_CRITERIA_KINDS as readonly string[]).includes(i.kind))
    return "Pick how the badge is earned.";
  if (i.kind !== "manual" && !i.courseId) return "Choose the course the badge is earned in.";
  if (
    (i.kind === "grade_at_least" || i.kind === "attendance_at_least") &&
    (i.threshold === null ||
      i.threshold === undefined ||
      !Number.isInteger(i.threshold) ||
      i.threshold < 1 ||
      i.threshold > 100)
  )
    return "Give the percentage needed (1 to 100).";
  return null;
}
export function badgeCriteriaMet(
  c: { kind: string; threshold: number | null },
  s: { completed: boolean; percent: number | null; attendanceRate: number | null },
): boolean {
  if (c.kind === "course_completion") return s.completed;
  if (c.kind === "grade_at_least")
    return s.percent !== null && c.threshold !== null && s.percent >= c.threshold;
  if (c.kind === "attendance_at_least")
    return s.attendanceRate !== null && c.threshold !== null && s.attendanceRate >= c.threshold;
  return false;
}
export const EVIDENCE_TYPES = [
  "certificate",
  "assessment",
  "attendance",
  "portfolio",
  "instructor_observation",
  "external",
] as const;
export function evidenceProblem(i: { evidenceType: string; reference: string }): string | null {
  if (!(EVIDENCE_TYPES as readonly string[]).includes(i.evidenceType))
    return "Pick the kind of evidence.";
  if ((i.reference ?? "").trim().length < 3 || i.reference.length > 300)
    return "Say what the evidence is (3 to 300 characters).";
  return null;
}

// CER014/016 — the document itself, built to be read by screen readers and printed
export type CertDoc = {
  institution: string;
  title: string;
  body: string;
  code: string | null;
  verifyUrl: string | null;
  issuedOn: string;
  footer?: string | null;
  signatory?: string | null;
  signatoryTitle?: string | null;
  revoked?: boolean;
};
export function certificateHtml(d: CertDoc, lang = "en"): string {
  const e = escapeHtml;
  return `<!doctype html>
<html lang="${e(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(d.title)} — ${e(d.institution)}</title>
<style>
body{margin:0;padding:2rem;font-family:Georgia,'Times New Roman',serif;color:#111;background:#fff;line-height:1.6}
main{max-width:46rem;margin:0 auto;border:4px double #111;padding:2.5rem;text-align:center}
h1{font-size:2rem;margin:.5rem 0 1.5rem}
p.body{font-size:1.2rem}
dl{margin:2rem 0 0;text-align:left;display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem}
dt{font-weight:bold}
.revoked{border:2px solid #900;color:#900;padding:.5rem;margin:1rem 0;font-weight:bold}
a{color:#00408a}
@media print{body{padding:0}}
</style>
</head>
<body>
<main role="document" aria-labelledby="cert-title">
<p>${e(d.institution)}</p>
<h1 id="cert-title">${e(d.title)}</h1>
${d.revoked ? '<p class="revoked" role="alert">This certificate has been withdrawn and is no longer valid.</p>' : ""}
<p class="body">${e(d.body)}</p>
<dl>
<dt>Issued on</dt><dd>${e(d.issuedOn)}</dd>
${d.code ? `<dt>Verification code</dt><dd>${e(d.code)}</dd>` : ""}
${d.signatory ? `<dt>Signed</dt><dd>${e(d.signatory)}${d.signatoryTitle ? `, ${e(d.signatoryTitle)}` : ""}</dd>` : ""}
</dl>
${d.verifyUrl ? `<p><a href="${e(d.verifyUrl)}">Verify this certificate online</a></p>` : ""}
${d.footer ? `<p><small>${e(d.footer)}</small></p>` : ""}
</main>
</body>
</html>`;
}
export function certificateText(d: CertDoc): string {
  return [
    d.institution,
    "",
    d.title,
    d.revoked ? "THIS CERTIFICATE HAS BEEN WITHDRAWN AND IS NO LONGER VALID." : "",
    d.body,
    "",
    `Issued on: ${d.issuedOn}`,
    d.code ? `Verification code: ${d.code}` : "",
    d.signatory ? `Signed: ${d.signatory}${d.signatoryTitle ? `, ${d.signatoryTitle}` : ""}` : "",
    d.verifyUrl ? `Verify: ${d.verifyUrl}` : "",
    d.footer ?? "",
  ]
    .filter((l, i, a) => l !== "" || (a[i - 1] ?? "x") !== "")
    .join("\n");
}

// CER023 — export
export const CERT_EXPORT_HEADER = [
  "Certificate code",
  "Student number",
  "Student",
  "Course",
  "Grade",
  "Issued on",
  "Status",
];
const csvCell = (v: string | number | null) => {
  let s = v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function certificateCsv(
  rows: {
    code: string | null;
    studentNumber: string;
    studentName: string;
    course: string;
    grade: string | null;
    issuedAt: Date;
    revoked: boolean;
  }[],
): string {
  return (
    [
      CERT_EXPORT_HEADER,
      ...rows.map((r) => [
        r.code,
        r.studentNumber,
        r.studentName,
        r.course,
        r.grade,
        r.issuedAt.toISOString().slice(0, 10),
        r.revoked ? "Withdrawn" : "Valid",
      ]),
    ]
      .map((l) => l.map((c) => csvCell(c as string | null)).join(","))
      .join("\n") + "\n"
  );
}

// CER022 — audit trail wording
export const EVENT_LABELS: Record<string, string> = {
  issued: "Issued",
  reissued: "Re-issued",
  revoked: "Withdrawn",
  downloaded: "Downloaded",
  exported: "Included in an export",
  auto_issued: "Issued automatically",
  request_approved: "Issue approved",
  blocked: "Issue refused",
  template_changed: "Template changed",
};
export const eventLabel = (k: string) => EVENT_LABELS[k] ?? k.replace(/_/g, " ");
