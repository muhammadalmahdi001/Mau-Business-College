// KSEC-009 / KSEC-007 / KAPI-001 — static route audit.
//   node scripts/audit-routes.mjs               guard summary; exit 1 on a NEW unguarded route (CI)
//   node scripts/audit-routes.mjs --md          markdown table of every route
//   node scripts/audit-routes.mjs --ownership   auth-only routes taking an :id whose handler never looks at req.user (IDOR candidates)
import { inventory } from "./route-inventory.mjs";
const rows = inventory();
// A1 review (SG-007): POST /api/applications/:refNumber/files is public by design (applicants have no account); it is gated by refNumber+email possession and MIME/size/signature checks. Follow-up: rate limit + move email out of the query string.
// Reviewed: public forms, credential verification, payment callback, token-signed file routes, public settings.
const PUBLIC_OK = new Set([
  "POST /api/applications",
  "POST /api/applications/:refNumber/documents",
  "POST /api/applications/:refNumber/files",
  "POST /api/auth/login",
  "POST /api/auth/forgot-password",
  "POST /api/auth/reset-password",
  "POST /api/complaints",
  "GET /api/compliance/public-status",
  "GET /api/credentials/verify/:documentId",
  "GET /api/credentials/verify-student/:studentNumber",
  "GET /api/employers/postings",
  "GET /api/exams/admit-cards/verify/:documentId",
  "POST /api/finance/mpesa/callback",
  "GET /api/media/file/:id",
  "GET /api/programmes",
  "GET /api/programmes/:slug",
  "POST /api/rpl/apply",
  "GET /api/scorm/content/:packageId/*",
  "GET /api/settings/public",
  "GET /api/notices/active",
]);
// Reviewed (pre-deployment pass): each of these authenticates inside the handler (HMAC signature, shared secret, signed/opaque token, or capability code) or is public by nature (SSO entry points, browser CSP reports, certificate verification, public config).
const PUBLIC_REVIEWED_OK = new Set([
  "GET /api/calendar-feed/:token.ics",
  "GET /api/registry-certificates/share/:token",
  "POST /api/registry-iam37/invitations/accept",
  "GET /api/registry-iam37/sso/providers",
  "POST /api/registry-iam37/sso/start",
  "POST /api/registry-iam37/sso/callback",
  "POST /api/intg45-public/helpdesk/status",
  "GET /api/intg45-public/sso/providers",
  "POST /api/intg45-public/sso/:id/start",
  "POST /api/intg45-public/sso/:id/callback",
  "GET /api/registry-lms38/public-config",
  "POST /api/registry-lms38/backups/report",
  "GET /api/registry-path42/certificates/verify/:code",
  "POST /api/registry-sec37/csp-report",
  "POST /api/registry-sec37/service-accounts/verify",
  "POST /api/registry-skl42/runner/callback",
  "POST /api/rpl/track/:code/evidence",
  "GET /api/rpl/track/:code",
  "POST /api/support-kb/bridge/inbound",
  "POST /api/sync/live/auth",
  "GET /api/sync/live/sync",
  "POST /api/sync/live/timetable-update",
  "POST /api/sync/live/results",
  "POST /api/sync/live/attendance-batch",
  "POST /api/sync/live/labs/launch",
  "GET /api/sync/live/oidc/.well-known/openid-configuration",
  "GET /api/sync/live/oidc/jwks.json",
  "POST /api/sync/live/oidc/token",
  "GET /api/sync/live/oidc/userinfo",
  "POST /api/sync/poe/auth",
  "GET /api/sync/poe/oidc/.well-known/openid-configuration",
  "GET /api/sync/poe/oidc/jwks.json",
  "POST /api/sync/poe/oidc/token",
  "GET /api/sync/poe/oidc/userinfo",
]);
const none = rows.filter((r) => r.guard === "NONE" && !PUBLIC_OK.has(`${r.method} ${r.path}`) && !PUBLIC_REVIEWED_OK.has(`${r.method} ${r.path}`));
// Reviewed batch 70: catalogue-style reads whose response is identical for every signed-in user and holds no personal data.
const CATALOGUE_OK = new Set([
  "GET /api/career/roles/:programmeSlug",
  "GET /api/competency/programme/:programmeId",
  "GET /api/competency/programme/:programmeId/matrix",
  "GET /api/content/courses/:courseId/completion-rule",
  "GET /api/knowledge-base/sources/:id",
  "GET /api/learning-paths/:id",
  "GET /api/rubrics/:assessmentId",
  "GET /api/trainer-self/office-hours/:trainerId",
  "GET /api/fee-structure/:programmeId",
]);
const OWNER_HINT =
  /req\.user|courseGate|staffGuard|projectGate|canTeachCourse|hasPermission|assertCanAccess|requireOwner/;
if (process.argv.includes("--ownership")) {
  const sus = rows.filter(
    (r) =>
      r.guard === "auth" &&
      r.params.length &&
      !OWNER_HINT.test(r.text) &&
      !CATALOGUE_OK.has(`${r.method} ${r.path}`),
  );
  console.log(
    `auth-only routes with an id parameter: ${rows.filter((r) => r.guard === "auth" && r.params.length).length}; handler never references the caller: ${sus.length}`,
  );
  for (const r of sus) console.log(`  ${r.method.padEnd(6)} ${r.path}  (${r.file})`);
  process.exit(process.argv.includes("--strict") && sus.length ? 1 : 0);
}
if (process.argv.includes("--md")) {
  console.log("| Method | Path | File | Guard |\n|---|---|---|---|");
  for (const r of [...rows].sort((a, b) => a.path.localeCompare(b.path)))
    console.log(`| ${r.method} | ${r.path} | ${r.file} | ${r.guard} |`);
} else {
  const by = rows.reduce((a, r) => ((a[r.guard] = (a[r.guard] ?? 0) + 1), a), {});
  console.log(`routes: ${rows.length}`, by);
  if (none.length) {
    console.log("\nNew route(s) with no guard and not on the reviewed public list:");
    for (const r of none) console.log(`  ${r.method.padEnd(6)} ${r.path}  (${r.file})`);
  }
}
process.exit(none.length ? 1 : 0);
