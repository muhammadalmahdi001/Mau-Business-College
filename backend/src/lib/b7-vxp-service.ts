// B7 ATT-003 expiry watch: employers whose verification or insurance lapses soon, with how many students are placed with them.
import { prisma } from "./prisma.js";
import { audit, notify, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-vxp-rules.js";

export const READ = [
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "AUDITOR",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "SUPER_ADMIN",
] as const;
export const WORK = ["ATTACHMENT_OFFICER", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SUPER_ADMIN"] as const;

export async function watch(actor: Actor) {
  may(READ, actor, "The expiry watch is for attachment and quality staff.");
  const now = new Date();
  const vers = R.latest(
    await prisma.b7EmployerVerification.findMany({ orderBy: { createdAt: "desc" }, take: 2000 }),
  );
  const emps = await prisma.employer.findMany({
    where: { id: { in: vers.map((v) => v.employerId) } },
    select: { id: true, name: true },
  });
  const placements = await prisma.attachmentPlacement.findMany({
    where: {
      employerId: { in: vers.map((v) => v.employerId) },
      status: { in: ["pending", "active"] },
    },
    select: { employerId: true, status: true, endDate: true },
  });
  const items = vers
    .map((v) => {
      const f = R.findings(
        {
          employerId: v.employerId,
          status: v.status,
          validUntil: v.validUntil,
          insuranceUntil: v.insuranceUntil,
          maxStudents: v.maxStudents,
        },
        now,
      );
      const mine = placements.filter((p) => p.employerId === v.employerId);
      const lastEnd = mine.reduce<Date | null>(
        (m, p) => (!m || p.endDate > m ? p.endDate : m),
        null,
      );
      const first = [...f].sort((a, b) => a.days - b.days)[0];
      return {
        employerId: v.employerId,
        employer: emps.find((e) => e.id === v.employerId)?.name ?? "",
        status: v.status,
        findings: f.map((x) => ({ kind: x.kind, on: x.on, days: x.days, state: x.state })),
        severity: R.severity(f),
        capacity: R.capacity(mine.length, v.maxStudents),
        // A lapse matters most when it lands before a placement ends.
        coversPlacements: !first || !lastEnd ? true : first.on >= lastEnd,
      };
    })
    .filter((i) => i.severity > 0)
    .sort(
      (a, b) => b.severity - a.severity || (a.findings[0]?.days ?? 0) - (b.findings[0]?.days ?? 0),
    );
  return {
    canNotify: (WORK as readonly string[]).includes(actor.role),
    warnDays: R.WARN_DAYS,
    summary: {
      expired: items.filter((i) => i.severity === 2).length,
      soon: items.filter((i) => i.severity === 1).length,
      verified: vers.filter((v) => v.status === "verified").length,
    },
    items,
  };
}
export async function notifyOfficers(actor: Actor) {
  may(WORK, actor, "Only attachment leads send expiry reminders.");
  const w = await watch(actor);
  const officers = await prisma.user.findMany({
    where: { role: "ATTACHMENT_OFFICER", isActive: true },
    select: { id: true },
  });
  if (!w.items.length) return { sent: 0, employers: 0 };
  const lines = w.items
    .slice(0, 10)
    .map(
      (i) =>
        `${i.employer}: ${i.findings.map((f) => `${f.kind} ${f.state === "expired" ? "expired" : `in ${f.days} days`}`).join(", ")}`,
    );
  await notify(
    officers.map((o) => o.id),
    "Employer checks about to lapse",
    lines.join("\n"),
  );
  await audit(actor, "b7.employer.expiry_notice", "B7EmployerVerification", "watch", {
    employers: w.items.length,
  });
  return { sent: officers.length, employers: w.items.length };
}
