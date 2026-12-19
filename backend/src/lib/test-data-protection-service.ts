// A37 SEC051 — protection of production data in testing. Outside production (APP_ENV / NODE_ENV not "production") the platform refuses to run with real personal data: assertSafe() checks the
// database for accounts whose e-mail is not on a reserved test domain and raises a security alert; maskedExport() produces a masked copy of an entity (names, e-mails, phones and ID numbers
// replaced with stable pseudonyms, password hashes removed) that is the only form of production data allowed into a test or staging environment.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { isProdLike, isSafeTestEmail, maskedRow, realDataProblem } from "./a37-sec-rules.js";
import { ADMIN_ROLES } from "./sec-config-core.js";
export const appEnv = () =>
  (process.env.APP_ENV ?? process.env.NODE_ENV ?? "production").toLowerCase();
export async function scan(actor: { role: string } | null) {
  if (actor && ![...ADMIN_ROLES, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  const emails = (await prisma.user.findMany({ select: { email: true }, take: 50_000 })).map(
    (u) => u.email,
  );
  const real = emails.filter((e) => !isSafeTestEmail(e)).length;
  return {
    environment: appEnv(),
    totalAccounts: emails.length,
    realLooking: real,
    problem: realDataProblem(appEnv(), real, emails.length),
  };
}
/** Start-up guard: logs and alerts when a non-production database holds real-looking data. */
export async function assertSafe() {
  if (isProdLike(appEnv())) return { checked: false };
  const r = await scan(null);
  if (r.problem) {
    await prisma.securityAlert
      .createMany({
        data: [
          {
            kind: "real_data_in_test",
            severity: "high",
            dedupeKey: `realdata:${appEnv()}:${new Date().toISOString().slice(0, 10)}`,
            detail: r.problem,
          },
        ],
        skipDuplicates: true,
      })
      .catch(() => undefined);
    console.warn(`[security] ${r.problem}`);
  }
  return { checked: true, ...r };
}
const ENTITIES: Record<string, (take: number) => Promise<Record<string, unknown>[]>> = {
  users: (n) =>
    prisma.user.findMany({
      select: { id: true, email: true, role: true, phone: true, isActive: true, createdAt: true },
      take: n,
    }) as never,
  students: (n) =>
    prisma.student.findMany({
      select: {
        id: true,
        studentNumber: true,
        admissionNumber: true,
        fullName: true,
        intake: true,
        studyMode: true,
        programmeId: true,
      },
      take: n,
    }) as never,
  trainers: (n) =>
    prisma.trainer.findMany({
      select: { id: true, fullName: true, staffNumber: true, department: true },
      take: n,
    }) as never,
};
export async function maskedExport(
  actor: { id: string; role: string },
  entity: string,
  take = 1000,
) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const load = ENTITIES[entity];
  if (!load) return fail(400, `Choose one of: ${Object.keys(ENTITIES).join(", ")}.`);
  const salt = process.env.MASK_SALT ?? "measur-test-mask";
  const rows = (await load(Math.min(Math.max(take, 1), 5000))).map((r) => maskedRow(r, salt));
  await audit(actor.id, "MASKED_EXPORT", "Export", entity, { rows: rows.length });
  return { entity, rows, masked: ["email", "phone", "name", "ID numbers", "password hashes"] };
}
export const status = async (actor: { role: string }) => ({
  ...(await scan(actor)),
  environment: appEnv(),
  production: isProdLike(appEnv()),
});
