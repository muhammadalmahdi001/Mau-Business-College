// A40 RPT030 — report distribution permissions. Each report has built-in defaults per role (view / export / email); administrators can override a role. `require` is called by every report before it runs, exports or is emailed, and every refusal is logged. Recipients of an emailed report must be valid addresses at allowed domains.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  REPORT_DEFAULT_ROLES,
  distributionProblem,
  emailRecipientProblem,
  permitted,
  type Action,
  type Rule,
} from "./a40-rpt-rules.js";
import { logAccess } from "./report-access-log-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
type Actor = { id: string; role: string };
export const rulesFor = async (key: string): Promise<Rule[]> =>
  (await prisma.reportDistributionRule.findMany({ where: { reportKey: key }, take: 50 })).map(
    (r) => ({ role: r.role, canView: r.canView, canExport: r.canExport, canEmail: r.canEmail }),
  );
export async function can(actor: Actor, key: string, action: Action) {
  return permitted(key, actor.role, action, await rulesFor(key));
}
export async function require(actor: Actor, key: string, action: Action) {
  if (await can(actor, key, action)) return true;
  await logAccess(actor, key, "denied", action).catch(() => undefined);
  return fail(403, `Your role may not ${action} this report.`);
}
export async function setRule(
  actor: Actor,
  key: string,
  role: string,
  r: { canView: boolean; canExport: boolean; canEmail: boolean },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!REPORT_DEFAULT_ROLES[key]) return fail(404, "Unknown report.");
  const bad = distributionProblem(r);
  if (bad) return fail(400, bad);
  const row = await prisma.reportDistributionRule.upsert({
    where: { reportKey_role: { reportKey: key, role } },
    create: { reportKey: key, role, ...r, updatedById: actor.id },
    update: { ...r, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "REPORT_DISTRIBUTION_SET", "ReportDistributionRule", row.id, {
    key,
    role,
    ...r,
  });
  return row;
}
export async function removeRule(actor: Actor, key: string, role: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.reportDistributionRule.deleteMany({ where: { reportKey: key, role } });
  return { removed: r.count };
}
export async function matrix(actor: Actor) {
  if (!ADMINS.includes(actor.role) && !["AUDITOR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const custom = await prisma.reportDistributionRule.findMany({ take: 500 });
  return Object.entries(REPORT_DEFAULT_ROLES).map(([key, d]) => ({
    key,
    defaults: d,
    overrides: custom
      .filter((c) => c.reportKey === key)
      .map((c) => ({
        role: c.role,
        canView: c.canView,
        canExport: c.canExport,
        canEmail: c.canEmail,
      })),
  }));
}
export async function checkRecipients(actor: Actor, key: string, emails: string[]) {
  const ok = await require(actor, key, "email");
  if (ok !== true) return ok;
  const domains = (process.env.REPORT_EMAIL_DOMAINS ?? "")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    bad = emailRecipientProblem(emails, domains);
  return bad ? fail(400, bad) : { ok: true, recipients: emails.length };
}
