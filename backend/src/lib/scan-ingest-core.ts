// A36 SEC031/032/033 — shared by the three scanner services: parse a report, skip one already imported (same SHA-256), record each new finding in the vulnerability register (severity → fix deadline), and keep a log of imports.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { recordVulnerability } from "./vulnerability-management-service.js";
import { dedupe, reportProblem, sha256, type Finding } from "./a36-sec-rules.js";
const TEAM = ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"];
export async function ingest(
  actor: { id: string; role: string },
  kind: "dependency" | "sast" | "dast",
  tool: string,
  text: string,
  parse: (j: unknown) => Finding[],
) {
  if (!TEAM.includes(actor.role)) return fail(403, "Only the ICT office can import scan reports.");
  const bad = reportProblem(text);
  if (bad) return fail(400, bad);
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return fail(400, "That isn't a JSON report.");
  }
  const hash = sha256(`${kind}:${text}`);
  if (await prisma.scanReport.findUnique({ where: { reportHash: hash } }))
    return fail(409, "This exact report was already imported.");
  const findings = dedupe(parse(j));
  let created = 0,
    skipped = 0;
  for (const f of findings.slice(0, 500)) {
    try {
      await recordVulnerability(actor, {
        title: f.title,
        component: f.component,
        source: kind,
        severity: f.cvss ? undefined : f.severity,
        cvss: f.cvss ?? null,
        description: f.description ?? null,
      });
      created++;
    } catch (e) {
      if ((e as { status?: number }).status === 409) skipped++;
      else throw e;
    }
  }
  const rep = await prisma.scanReport.create({
    data: {
      kind,
      tool,
      reportHash: hash,
      findingsTotal: findings.length,
      newFindings: created,
      skipped,
      importedById: actor.id,
    },
  });
  await audit(actor.id, "SCAN_REPORT_IMPORTED", "ScanReport", rep.id, { kind, created, skipped });
  return { ...rep, note: findings.length ? undefined : "No findings in this report." };
}
export async function history(actor: { role: string }, kind?: string) {
  if (![...TEAM, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.scanReport.findMany({
    where: kind ? { kind } : {},
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
