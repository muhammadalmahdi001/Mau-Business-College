// A30 TST003 (API) — contract rules every endpoint must satisfy, checked over the generated OpenAPI document.
// Run: cd backend && npx --no-install tsx --test tests/lms-a30-api-guards.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Op = {
  "x-guard"?: string;
  security?: unknown[];
  responses?: Record<string, unknown>;
  "x-source"?: string;
};
const spec = JSON.parse(
  readFileSync(new URL("../../docs/openapi.json", import.meta.url), "utf8"),
) as { paths: Record<string, Record<string, Op>> };
const ops = Object.entries(spec.paths).flatMap(([path, m]) =>
  Object.entries(m).map(([method, op]) => ({ path, method: method.toUpperCase(), op })),
);

// Endpoints deliberately open at the bearer-auth layer (checked by hand): public application/complaint forms,
// provider callbacks, integration endpoints authenticated inside their handlers, and the RPL applicant tracker.
// Adding a new open endpoint means adding it here on purpose. NOTE: POST /api/finance/mpesa/callback has no
// signature (M-Pesa does not sign callbacks); it should be checked against a pending CheckoutRequestID.
const PUBLIC_OK = new Set([
  "POST /api/applications",
  "POST /api/applications/{refNumber}/documents",
  "POST /api/applications/{refNumber}/files",
  "POST /api/complaints",
  "GET /api/compliance/public-status",
  "GET /api/credentials/verify/{documentId}",
  "GET /api/credentials/verify-student/{studentNumber}",
  "GET /api/employers/postings",
  "GET /api/exams/admit-cards/verify/{documentId}",
  "POST /api/finance/mpesa/callback",
  "POST /api/registry-com/webhooks/bounce", // A35 COM031: provider callback, authenticated by BOUNCE_WEBHOOK_SECRET inside the handler
  "GET /api/notices/active",
  "GET /api/settings/public",
  "GET /api/registry-lms38/public-config",
  "POST /api/registry-lms38/backups/report", // A38: maintenance/wording for the signed-out page; the backup job authenticates with BACKUP_HOOK_TOKEN inside the handler
  // sign-in and password reset; public programme catalogue; RPL applicant flow (tracking code); HMAC-signed bridge;
  // media and SCORM bytes are authorised by a signed token checked inside the handler.
  "POST /api/auth/login",
  "POST /api/auth/forgot-password",
  "POST /api/auth/reset-password",
  "GET /api/programmes",
  "GET /api/programmes/{slug}",
  "POST /api/rpl/apply",
  "POST /api/rpl/track/{code}/evidence",
  "GET /api/rpl/track/{code}",
  "POST /api/support-kb/bridge/inbound",
  "GET /api/registry-certificates/share/{token}", // A33 CER015: expiring, view-limited token link; the token hash is checked in the handler
  "GET /api/calendar-feed/{token}.ics", // A34 CAL015: private subscription link; only the token hash is stored and checked in the handler, revocable
  "GET /api/media/file/{id}",
  "GET /api/scorm/content/{packageId}/{file}",
  // A37: invitation link (hashed single-use token), OIDC sign-in (state + PKCE verified in the handler), browser CSP reports (stored capped), service-token check (the token is the credential); all throttled per network
  "POST /api/registry-iam37/invitations/accept",
  "GET /api/registry-iam37/sso/providers",
  "POST /api/registry-iam37/sso/start",
  "POST /api/registry-iam37/sso/callback",
  // A43: installable-app files a browser fetches before sign-in (static, no user data); the live calendar feed is a private token link checked in the handler; the caption webhook is HMAC-signed inside the handler
  "GET /api/registry-mob43/pwa/manifest.webmanifest",
  "GET /api/registry-mob43/pwa/sw.js",
  "GET /api/registry-mob43/pwa/offline.html",
  "GET /api/registry-mob43/pwa/checklist",
  "GET /api/registry-mob43/app/version",
  "GET /api/registry-live43/calendar/feed/{token}.ics",
  "POST /api/registry-live43/sessions/{id}/captions/webhook",
  // A42 (found while checking A43): certificate verification by public code, and the code-runner callback signed inside the handler
  "GET /api/registry-path42/certificates/verify/{code}",
  "POST /api/registry-skl42/runner/callback",
  // A45: payment webhook (HMAC-signed in handler), helpdesk status webhook (signed), SSO start/callback (state-checked)
  "POST /api/intg45-public/payments/webhook",
  "POST /api/intg45-public/helpdesk/status",
  "GET /api/intg45-public/sso/providers",
  "POST /api/intg45-public/sso/{id}/start",
  "POST /api/intg45-public/sso/{id}/callback",
  "POST /api/registry-sec37/csp-report",
  "POST /api/registry-sec37/service-accounts/verify",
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

test("TST003: an unguarded endpoint is either on the public allow-list or it is a bug", () => {
  const open = ops
    .filter((o) => o.op["x-guard"] === "NONE")
    .filter((o) => !PUBLIC_OK.has(`${o.method} ${o.path}`));
  assert.deepEqual(
    open.map((o) => `${o.method} ${o.path}`),
    [],
  );
});
test("TST003: guarded endpoints declare bearer security and a 401 response", () => {
  const bad = ops
    .filter((o) => o.op["x-guard"] === "auth" || o.op["x-guard"] === "role")
    .filter((o) => !o.op.security?.length || !o.op.responses?.["401"]);
  assert.deepEqual(
    bad.map((o) => `${o.method} ${o.path}`),
    [],
  );
});
test("TST003: every endpoint documents at least one success response", () => {
  const bad = ops.filter((o) => !Object.keys(o.op.responses ?? {}).some((c) => c.startsWith("2")));
  assert.deepEqual(
    bad.map((o) => `${o.method} ${o.path}`),
    [],
  );
});
test("TST003: path parameters use {name} form and no path has a trailing slash", () => {
  assert.deepEqual(
    Object.keys(spec.paths).filter((p) => p.includes(":") || (p.length > 1 && p.endsWith("/"))),
    [],
  );
});
