#!/usr/bin/env node
// @ts-check
// INT-203 (PRD-SEC-13): the secrets rotation runbook as DATA, plus a checker.
//   node tools/ops/rotation.mjs plan                 print every secret: who shares it, how to rotate it, the impact, how to verify
//   node tools/ops/rotation.mjs runbook              write documentation/security/SECRET_ROTATION_RUNBOOK.md
//   node tools/ops/rotation.mjs check [--env FILE]   strength, uniqueness and "must be equal in two places" checks (exit 1 on a problem); never prints a value
//   node tools/ops/rotation.mjs new                  print a fresh 64-hex-character secret
// Rotation of the "hot" secrets is exercised end to end by tests/integration/batch2-monitoring.test.mjs (live reload of a running gateway).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { parseEnvFile } from "../../integration/ops/envfile.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SECRETS = [
  {
    name: "MAU_EVENT_SECRET_VBL",
    shared: "VBL event sender",
    how: "hot",
    steps:
      "Set the new value in the env file, `systemctl reload mau-gateway` (or SIGHUP), then give the new value to the sender within the replay window. Events signed with the old value are refused with 401 until the sender is updated; senders retry.",
    impact: "seconds of refused events from that source; nothing lost (sender retries)",
    verify: 'POST a signed test event; `mau_event_rejected_total{reason="signature"}` stops rising',
  },
  {
    name: "MAU_EVENT_SECRET_VTL",
    shared: "VTL event sender",
    how: "hot",
    steps: "As for MAU_EVENT_SECRET_VBL.",
    impact: "as above",
    verify: "as above",
  },
  {
    name: "MAU_EVENT_SECRET_PORTAL",
    shared: "main portal",
    how: "hot",
    steps: "As for MAU_EVENT_SECRET_VBL; coordinate the moment with the portal team.",
    impact: "as above",
    verify: "portal contract kit: `node tools/contract-kit/validate.mjs`",
  },
  {
    name: "MAU_VBL_WEBHOOK_SECRET",
    shared: "VBL webhook subscription",
    how: "hot",
    steps:
      "Register the new secret in VBL's webhook subscription and in the gateway (reload) together; per-institution secrets are replaced with PUT /ingest/vbl-secret (step-up).",
    impact: "webhooks signed with the old secret are refused until VBL is updated; VBL redelivers",
    verify: "next VBL webhook is 202",
  },
  {
    name: "MAU_PORTAL_SSO_SECRET",
    shared: "VBL (PORTAL_SSO_SECRET) and the portal",
    how: "coordinated",
    steps:
      "Change on the gateway (reload) and on VBL (restart VBL with the new PORTAL_SSO_SECRET) and on the portal in the same maintenance window.",
    impact:
      "portal sign-in unavailable for the minutes between the first and last change; password sign-in unaffected",
    verify: "sign in through the portal simulator or OIDC",
  },
  {
    name: "MAU_STEPUP_SECRET",
    shared: "all gateway replicas",
    how: "hot",
    steps: "Put the same new value on every replica and reload.",
    impact:
      "outstanding step-up grants (5 minutes) stop working; administrators confirm their password again",
    verify: "POST /auth/step-up then a protected action",
  },
  {
    name: "MAU_VTL_PORTAL_JWT_SECRET",
    shared: "VTL (VTL_PORTAL_JWT_SECRET)",
    how: "coordinated",
    steps:
      "Change on the gateway (reload) and on VTL (restart VTL) together; keep the two values identical.",
    impact:
      "every VTL session ends; learners are signed in again by the gateway automatically on next sign-in",
    verify: "sign in; open /vtl/",
  },
  {
    name: "MAU_VTL_PORTAL_SECRET",
    shared: "VTL (VTL_PORTAL_SECRET)",
    how: "coordinated",
    steps: "Change on the gateway (reload) and on VTL (restart) together.",
    impact:
      "VTL portal feed/roster calls fail between the two changes; the poller backs off and resumes",
    verify: "`mau_vtl_poller_consecutive_failures` returns to 0",
  },
  {
    name: "VBL_SECRET",
    shared: "VBL only",
    how: "restart",
    steps: "Change and restart VBL. VBL signs its session tokens with it.",
    impact: "every VBL session ends; everyone signs in again",
    verify: "sign in",
  },
  {
    name: "VBL_DATA_KEY",
    shared: "VBL database encryption",
    how: "rewrap",
    steps:
      "Use VBL's own `tools/rewrap_secrets.py` (re-encrypts stored secrets) with the old and new key, then restart VBL with the new key. Take a backup first (tools/ops/backup.mjs).",
    impact: "planned downtime of VBL",
    verify: "VBL starts and reads existing data",
  },
  {
    name: "MAU_SECRETS_KEY",
    shared: "gateway database (subscriber and webhook secrets at rest)",
    how: "rewrap",
    steps:
      "Stop the gateway; `MAU_SECRETS_KEY_OLD=<old> MAU_SECRETS_KEY=<new> node tools/ops/secrets.mjs rotate` (atomic); start with the new key.",
    impact: "gateway restart",
    verify: "`node tools/ops/secrets.mjs inspect` shows zero plaintext",
  },
  {
    name: "MAU_AUDIT_SIGNING_KEY",
    shared: "reviewers hold the public key",
    how: "keypair",
    steps:
      "Generate a new pair (`audit-export.mjs keygen`), switch the gateway, publish the new public key. KEEP the old public key: exports signed with it must still verify.",
    impact: "none",
    verify: "export, then verify with the new public key",
  },
  {
    name: "MAU_RELEASE_KEY",
    shared: "release verifiers hold the public key",
    how: "keypair",
    steps:
      "Generate a new pair, sign the next release, publish the new public key; keep the old one for older releases.",
    impact: "none",
    verify: "build-release.mjs verify",
  },
  {
    name: "MAU_BACKUP_KEY",
    shared: "backup operators",
    how: "keypair",
    steps: "Change for new backups; old backups need the old key to verify, so store it with them.",
    impact: "none",
    verify: "backup.mjs verify",
  },
  {
    name: "MAU_OIDC_CLIENT_SECRET",
    shared: "the identity provider",
    how: "coordinated",
    steps:
      "Create the new secret at the provider, set it here and reload, then delete the old one at the provider.",
    impact: "none if the provider allows two secrets at once",
    verify: "Sign in with the portal",
  },
  {
    name: "MAU_METRICS_TOKEN",
    shared: "Prometheus",
    how: "hot",
    steps: "Change in the env file and in the scrape credentials file; reload.",
    impact: "scrapes fail between the two changes",
    verify: '`curl -H "Authorization: Bearer …" /metrics`',
  },
];
export const EQUAL_PAIRS = [
  ["VTL_PORTAL_JWT_SECRET", "MAU_VTL_PORTAL_JWT_SECRET"],
  ["VTL_PORTAL_SECRET", "MAU_VTL_PORTAL_SECRET"],
  ["PORTAL_SSO_SECRET", "MAU_PORTAL_SSO_SECRET"],
];
const weak = (v) =>
  v.length < 32 ||
  new Set(v).size < 10 ||
  /change.?me|password|secret|example|xxxx|0000|1234/i.test(v) ||
  /^(.{1,8})\1+$/.test(v);
export function check(env) {
  const problems = [],
    present = SECRETS.filter((s) => env[s.name]),
    seen = new Map();
  for (const s of present) {
    const v = env[s.name];
    if (weak(v))
      problems.push(`${s.name} is weak (under 32 characters, repetitive, or a placeholder)`);
    if (seen.has(v))
      problems.push(
        `${s.name} has the same value as ${seen.get(v)}: every secret must be different`,
      );
    else seen.set(v, s.name);
  }
  for (const [a, b] of EQUAL_PAIRS)
    if ((env[a] || env[b]) && env[a] !== env[b])
      problems.push(
        `${a} and ${b} must be set and identical (they are one secret known to two systems)`,
      );
  return { ok: problems.length === 0, checked: present.length, problems };
}
export function runbook() {
  return [
    "# Secret rotation runbook",
    "",
    "Generated by `node tools/ops/rotation.mjs runbook` from the table in `tools/ops/rotation.mjs`. Never put a secret in a ticket, chat or log; `rotation.mjs check` never prints one.",
    "",
    "How: **hot** = reload the running gateway (no restart); **coordinated** = change in more than one place in one window; **restart** = restart the process; **rewrap** = a tool re-encrypts stored data; **keypair** = new key pair, keep the old public key.",
    "",
    "Always: take a backup first (`node tools/ops/backup.mjs backup --out …`), rotate one secret at a time, and write the time in the change log.",
    "",
    ...SECRETS.flatMap((s) => [
      `## ${s.name}`,
      "",
      `- Shared with: ${s.shared}`,
      `- How: **${s.how}**`,
      `- Steps: ${s.steps}`,
      `- Impact: ${s.impact}`,
      `- Verify: ${s.verify}`,
      "",
    ]),
  ].join("\n");
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === "plan")
    for (const s of SECRETS) console.log(`${s.name.padEnd(30)} ${s.how.padEnd(12)} ${s.shared}`);
  else if (cmd === "runbook") {
    writeFileSync(join(ROOT, "documentation/security/SECRET_ROTATION_RUNBOOK.md"), runbook());
    console.log("wrote documentation/security/SECRET_ROTATION_RUNBOOK.md");
  } else if (cmd === "check") {
    const f = a[a.indexOf("--env") + 1];
    const env = f && existsSync(f) ? parseEnvFile(readFileSync(f, "utf8")) : process.env;
    const r = check(env);
    for (const p of r.problems) console.log("PROBLEM " + p);
    console.log(`${r.checked} secrets checked, ${r.problems.length} problems`);
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === "new") console.log(randomBytes(32).toString("hex"));
  else {
    console.error("usage: rotation.mjs plan | runbook | check [--env FILE] | new");
    process.exit(2);
  }
}
