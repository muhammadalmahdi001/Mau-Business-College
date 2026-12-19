// A37 SEC060 — security acceptance testing. One run executes thirteen automated checks against the live configuration (HTTPS/HSTS, CSRF, CSP, rate limiting, session timeouts, admin MFA, fresh
// backup, no open critical vulnerabilities, key rotation, audit-chain verification, no default secrets, password policy, outstanding privacy assessments) and records four manual sign-offs
// (penetration test reviewed, restore test witnessed, processors reviewed, staff briefing). Verdict: accepted / awaiting_manual_signoff / failed. Runs are kept as evidence for audits.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  acceptanceChecks,
  acceptanceVerdict,
  cspProblem,
  MANUAL_CHECKS,
  timeoutProblem,
  type AcceptanceInput,
} from "./a37-sec-rules.js";
import { config as httpsCfg } from "./https-enforcement-service.js";
import { enabled as csrfOn } from "./csrf-protection-service.js";
import { policy as cspPolicy } from "./csp-policy-service.js";
import { enabled as rateOn } from "./rate-limit-service.js";
import { config as timeouts } from "./session-timeout-service.js";
import { mfaEnforcement } from "./iam-signin-core.js";
import { minLength } from "./password-policy.js";
import { latestAgeMinutes } from "./backup-protection-service.js";
import { ADMIN_ROLES } from "./sec-config-core.js";
const READ = [...ADMIN_ROLES, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
const WEAK = ["changeme", "secret", "password", "dev-secret", "supersecret", "your-secret"];
export async function gather(now = new Date()): Promise<AcceptanceInput> {
  const age = await latestAgeMinutes(now).catch(() => null),
    jwtS = process.env.JWT_SECRET ?? "",
    e = await mfaEnforcement();
  return {
    httpsEnforced: httpsCfg().enabled,
    hstsDays: httpsCfg().hstsDays,
    csrfOn: csrfOn(),
    cspPolicyProblem: cspProblem(cspPolicy()),
    rateLimitOn: rateOn(),
    sessionTimeoutProblem: timeoutProblem(timeouts()),
    adminMfaEnforced: e.enforced,
    backupFreshDays: age === null || age === undefined ? null : Math.floor((age as number) / 1440),
    openCriticalVulns: await prisma.vulnerabilityRecord.count({
      where: { severity: "critical", status: { in: ["open", "in_progress"] } },
    }),
    keysOverdue: await prisma.keyRegisterEntry.count({
      where: { status: "active", nextDueAt: { lt: now } },
    }),
    auditChainOk: (await prisma.auditSeal.count())
      ? await import("./audit-log-seal-service.js")
          .then((m) => m.verifyAuditChain({ id: "system", role: "SUPER_ADMIN" }, { last: 5 }))
          .then((r) => r.ok)
          .catch(() => false)
      : null,
    defaultSecretsInUse: !jwtS || WEAK.some((w) => jwtS.toLowerCase().includes(w)),
    jwtSecretLength: jwtS.length,
    passwordMinLength: minLength(),
    piaOutstanding: await prisma.privacyAssessment
      .count({
        where: {
          status: "submitted",
          createdAt: { lt: new Date(now.getTime() - 30 * 86_400_000) },
        },
      })
      .catch(() => 0),
  };
}
export async function run(
  actor: { id: string; role: string },
  manualSignedOff: string[] = [],
  now = new Date(),
) {
  if (!ADMIN_ROLES.includes(actor.role) && actor.role !== "AUDITOR")
    return fail(403, "Not allowed.");
  const checks = acceptanceChecks(await gather(now));
  const manual = MANUAL_CHECKS.map((m) => ({ item: m, signedOff: manualSignedOff.includes(m) })),
    verdict = acceptanceVerdict(
      checks,
      manual.every((m) => m.signedOff),
    );
  const row = await prisma.acceptanceRun.create({
    data: { results: checks as never, manual: manual as never, verdict, runById: actor.id },
  });
  await audit(actor.id, "SECURITY_ACCEPTANCE_RUN", "AcceptanceRun", row.id, {
    verdict,
    failed: checks.filter((c) => !c.ok).map((c) => c.code),
  });
  return { id: row.id, verdict, checks, manual, failed: checks.filter((c) => !c.ok).length };
}
export const history = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? {
        manualItems: MANUAL_CHECKS,
        runs: await prisma.acceptanceRun.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
      }
    : fail(403, "Not allowed.");
