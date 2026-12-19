// A35 SEC028 — security incident reporting: any signed-in person can report an incident (what, when noticed, category, how bad, whether personal data may be involved). It gets a reference (INC-2026-0001), the ICT administrators are told at once (principal too for critical), and if personal data may be involved the 72-hour regulator-notification deadline starts from the time it was noticed. Reporters see their own reports; the response team sees all.
import { prisma } from "./prisma.js";
import { incidentProblem, incidentRef, notifyBy } from "./a35-sec-rules.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const RESPONSE_TEAM = ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"];
export async function reportIncident(
  actor: Actor,
  input: {
    title: string;
    description: string;
    category: string;
    severity: string;
    detectedAt?: Date | null;
    affectsPersonalData?: boolean;
  },
) {
  const bad = incidentProblem(input);
  if (bad) fail(400, bad);
  const now = new Date();
  const detected = input.detectedAt ?? now;
  if (detected.getTime() > now.getTime() + 60_000)
    fail(400, "The time you noticed it can't be in the future.");
  if (now.getTime() - detected.getTime() > 90 * 86_400_000)
    fail(400, "Give the date you noticed it (within the last 90 days), or contact the ICT office.");
  const recent = await prisma.securityIncident.count({
    where: { reportedById: actor.id, createdAt: { gt: new Date(now.getTime() - 3_600_000) } },
  });
  if (recent >= 10)
    fail(429, "You have reported many incidents this hour. Contact the ICT office directly.");
  const pd = input.affectsPersonalData === true;
  let row = null;
  for (let attempt = 0; attempt < 4 && !row; attempt++) {
    const n =
      (await prisma.securityIncident.count({
        where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } },
      })) +
      1 +
      attempt;
    try {
      row = await prisma.securityIncident.create({
        data: {
          ref: incidentRef(n, now),
          title: input.title.trim(),
          description: input.description.trim(),
          category: input.category,
          severity: input.severity,
          reportedById: actor.id,
          detectedAt: detected,
          affectsPersonalData: pd,
          notifyRegulatorBy: notifyBy(detected, pd),
        },
      });
    } catch {
      /* reference taken: try the next number */
    }
  }
  if (!row) return fail(503, "Couldn't file the report. Please try again.");
  await prisma.securityIncidentEvent.create({
    data: { incidentId: row.id, actorId: actor.id, kind: "reported", note: "Incident reported." },
  });
  const team = new Set(await activeUsersWithRole("ICT_ADMIN", 10));
  if (input.severity === "critical" || input.severity === "high" || pd)
    for (const r of ["PRINCIPAL", "SUPER_ADMIN"])
      (await activeUsersWithRole(r, 3)).forEach((u) => team.add(u));
  for (const u of team)
    await notify(
      u,
      `${input.severity === "critical" ? "CRITICAL — " : ""}Security incident ${row.ref}`,
      `${row.title}${pd ? ` Personal data may be involved: regulator deadline ${row.notifyRegulatorBy!.toISOString().slice(0, 16).replace("T", " ")} UTC.` : ""}`,
    );
  await audit(actor.id, "SECURITY_INCIDENT_REPORTED", "SecurityIncident", row.id, {
    ref: row.ref,
    severity: row.severity,
  });
  return row;
}
export async function myIncidentReports(actor: Actor) {
  return prisma.securityIncident.findMany({
    where: { reportedById: actor.id },
    select: { id: true, ref: true, title: true, severity: true, status: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function incidentRegister(
  actor: Actor,
  filter: { status?: string; severity?: string } = {},
) {
  if (![...RESPONSE_TEAM, "AUDITOR"].includes(actor.role))
    fail(403, "You can't read the incident register.");
  return prisma.securityIncident.findMany({
    where: {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.severity ? { severity: filter.severity } : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    take: 300,
  });
}
