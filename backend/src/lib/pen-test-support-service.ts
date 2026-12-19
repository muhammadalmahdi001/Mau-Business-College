// A36 SEC034 — penetration-testing support. ICT plans a test (firm, scope, window ≤ 90 days), moves it planned → in progress → reported → closed; findings from the firm are logged as vulnerabilities tagged to the engagement; closing needs every finding fixed or formally accepted, and a retest is scheduled 60 days after the report.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { penProblem, penTransition, retestDue } from "./a36-sec-rules.js";
import { recordVulnerability } from "./vulnerability-management-service.js";
const TEAM = ["ICT_ADMIN", "SUPER_ADMIN"];
const need = (a: { role: string }) => {
  if (!TEAM.includes(a.role)) fail(403, "Only the ICT office can run penetration tests.");
};
const tag = (id: string) => `[pentest ${id}]`;
export async function plan(
  actor: { id: string; role: string },
  p: { title: string; vendor: string; scope: string; startsOn: Date; endsOn: Date },
  now = new Date(),
) {
  need(actor);
  const bad = penProblem(p, now);
  if (bad) return fail(400, bad);
  const row = await prisma.penTestEngagement.create({
    data: {
      ...p,
      title: p.title.trim(),
      vendor: p.vendor.trim(),
      scope: p.scope.trim(),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "PENTEST_PLANNED", "PenTestEngagement", row.id);
  for (const u of await activeUsersWithRole("PRINCIPAL", 3))
    await notify(
      u,
      "Penetration test planned",
      `${row.vendor} will test: ${row.title} (${row.startsOn.toISOString().slice(0, 10)}–${row.endsOn.toISOString().slice(0, 10)}).`,
    );
  return row;
}
export async function openFindingsOf(id: string) {
  return prisma.vulnerabilityRecord.count({
    where: {
      source: "pentest",
      description: { contains: tag(id) },
      status: { in: ["open", "in_progress"] },
    },
  });
}
export async function advance(
  actor: { id: string; role: string },
  id: string,
  to: string,
  summary?: string,
  now = new Date(),
) {
  need(actor);
  const p =
    (await prisma.penTestEngagement.findUnique({ where: { id } })) ??
    fail(404, "Engagement not found.");
  const bad = penTransition(p.status, to, to === "closed" ? await openFindingsOf(id) : 0);
  if (bad) return fail(400, bad);
  if (to === "reported" && (summary ?? "").trim().length < 20)
    return fail(400, "Add a summary of the report (at least 20 characters).");
  const data: Record<string, unknown> = { status: to };
  if (to === "reported") {
    data.summary = summary!.trim();
    data.retestDueAt = retestDue(now);
  }
  const row = await prisma.penTestEngagement.update({ where: { id }, data });
  await audit(actor.id, `PENTEST_${to.toUpperCase()}`, "PenTestEngagement", id);
  return row;
}
export async function addFinding(
  actor: { id: string; role: string },
  id: string,
  f: {
    title: string;
    component: string;
    severity: string;
    cvss?: number | null;
    description?: string;
  },
) {
  need(actor);
  const p =
    (await prisma.penTestEngagement.findUnique({ where: { id } })) ??
    fail(404, "Engagement not found.");
  if (!["in_progress", "reported"].includes(p.status))
    return fail(400, "Findings can be added while the test is running or after the report.");
  const v = await recordVulnerability(actor, {
    title: f.title,
    component: f.component,
    source: "pentest",
    severity: f.cvss ? undefined : f.severity,
    cvss: f.cvss ?? null,
    description: `${tag(id)} ${f.description ?? ""}`.trim(),
  });
  await prisma.penTestEngagement.update({
    where: { id },
    data: { findingsCount: { increment: 1 } },
  });
  return v;
}
export async function markRetested(
  actor: { id: string; role: string },
  id: string,
  now = new Date(),
) {
  need(actor);
  const p = await prisma.penTestEngagement.findUnique({ where: { id } });
  if (!p || !["reported", "closed"].includes(p.status))
    return fail(400, "Only a reported test can be retested.");
  return prisma.penTestEngagement.update({ where: { id }, data: { retestedAt: now } });
}
export async function list(actor: { role: string }, now = new Date()) {
  if (![...TEAM, "AUDITOR", "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.penTestEngagement.findMany({ orderBy: { startsOn: "desc" }, take: 50 });
  return Promise.all(
    rows.map(async (p) => ({
      ...p,
      openFindings: await openFindingsOf(p.id),
      retestOverdue: !!p.retestDueAt && !p.retestedAt && p.retestDueAt < now,
    })),
  );
}
