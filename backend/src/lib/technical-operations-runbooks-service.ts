// A44 DEV030 — technical operations runbooks: a checked set of incident runbooks (database down, bad deploy, queue backlog, expired certificate, leaked secret, mass lockout) with steps, verification and rollback, rendered as Markdown and linked to live error groups.
import { prisma } from "./prisma.js";
import { runbookProblems, runbookMarkdown, type Runbook } from "./a44-dev-rules.js";
import { fail, mustBeDev, type Actor } from "./a44-kit.js";

export const RUNBOOKS: Runbook[] = [
  {
    id: "RB-DB-DOWN",
    title: "Database unreachable",
    severity: "sev1",
    when: "API returns 500 on every route, /health fails, logs show connection refused.",
    owner: "ICT_ADMIN",
    steps: [
      "Check the postgres container or managed instance status and disk space.",
      "Restart postgres; wait for pg_isready.",
      "Restart the API container so the connection pool is rebuilt.",
      "Confirm no migration is half-applied: look at _prisma_migrations for rows with finished_at NULL.",
    ],
    verify: "GET /api/health returns 200 and a learner can open a course.",
    rollback:
      "If a disk is full, restore the last backup to a new volume and repoint DATABASE_URL.",
  },
  {
    id: "RB-BAD-DEPLOY",
    title: "Bad deployment",
    severity: "sev1",
    when: "Error rate jumps right after a release.",
    owner: "ICT_ADMIN",
    steps: [
      "Open the API usage report and the error monitor to confirm the new release is the cause.",
      "Preview the rollback with GET /api/registry-dev44/releases/rollback/preview?target=<last good version>.",
      "Run the generated rollback script if migrations must be undone, then redeploy the previous images.",
      "Record the rollback with a reason.",
    ],
    verify: "Error rate returns to its normal level within 10 minutes.",
    rollback: "Redeploy the bad version only after the fix is tested on staging.",
  },
  {
    id: "RB-LEAKED-SECRET",
    title: "Leaked secret or key",
    severity: "sev1",
    when: "Secret scan reports a high finding, or a key appears in a public place.",
    owner: "SUPER_ADMIN",
    steps: [
      "Revoke the key at the provider and create a new one.",
      "Set the new value in the environment and restart the API.",
      "Run the secret scan again and confirm the file is clean.",
      "Rotate JWT_SECRET only if tokens may be forged; this signs everyone out.",
    ],
    verify: "Secret scan passes and the integration still works with the new key.",
    rollback: "None: a leaked key must never be put back.",
  },
  {
    id: "RB-LOCKOUT",
    title: "Mass sign-in failures",
    severity: "sev2",
    when: "Many learners cannot sign in at the same time.",
    owner: "ICT_ADMIN",
    steps: [
      "Check the failed-login log for one IP range or a single error.",
      "Check whether the identity provider or e-mail service is down.",
      "If a rate limiter is blocking a campus gateway, add that address to the allow list.",
      "Tell learners through the announcement banner.",
    ],
    verify: "A test learner can sign in from the affected network.",
    rollback: "Remove the temporary allow-list entry when the incident is closed.",
  },
  {
    id: "RB-QUEUE",
    title: "Notification or job backlog",
    severity: "sev2",
    when: "Reminders and digests arrive hours late.",
    owner: "ICT_ADMIN",
    steps: [
      "Check the sweep log for the last successful run time.",
      "Restart the API so the sweeps start again.",
      "Run the digest and expiry sweeps by hand from the admin console.",
      "Look for a single failing job in the error monitor.",
    ],
    verify: "Notifications are created within a minute of the event.",
  },
  {
    id: "RB-CERT",
    title: "TLS certificate expiring",
    severity: "sev3",
    when: "Certificate has fewer than 14 days left.",
    owner: "ICT_ADMIN",
    steps: [
      "Renew the certificate with the provider or certbot.",
      "Reload the web server without dropping connections.",
    ],
    verify: "Browsers show the new expiry date.",
  },
];
export async function list(actor: Actor) {
  mustBeDev(actor);
  const problems = runbookProblems(RUNBOOKS);
  const open = await prisma.a44ErrorEvent.count({ where: { status: "open" } }).catch(() => 0);
  return {
    problems,
    openErrorGroups: open,
    runbooks: RUNBOOKS.map((r) => ({
      id: r.id,
      title: r.title,
      severity: r.severity,
      owner: r.owner,
      when: r.when,
    })),
  };
}
export async function one(actor: Actor, id: string) {
  mustBeDev(actor);
  const r = RUNBOOKS.find((x) => x.id === id);
  return r ?? fail(404, "Runbook not found.");
}
export async function markdown(actor: Actor) {
  mustBeDev(actor);
  return { markdown: `# Operations runbooks\n\n${runbookMarkdown(RUNBOOKS)}` };
}
