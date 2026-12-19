// A40 RPT036 — report version history. Each time a report is generated for someone's records, `snapshot` stores the parameters, row count and a content hash as the next version (identical content is not re-versioned); `compare` says whether two versions differ and by how many rows, so an auditor can show what a report looked like when it was issued.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { contentHash, versionDiff, type ReportTable } from "./a40-rpt-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER", "REGISTRAR"];
export async function snapshot(
  actor: { id: string },
  t: ReportTable,
  params: Record<string, unknown>,
  now = new Date(),
) {
  const hash = contentHash(t),
    last = await prisma.reportVersion.findFirst({
      where: { reportKey: t.key },
      orderBy: { version: "desc" },
    });
  if (last && last.contentHash === hash && JSON.stringify(last.params) === JSON.stringify(params))
    return { version: last.version, created: false };
  const row = await prisma.reportVersion.create({
    data: {
      reportKey: t.key,
      version: (last?.version ?? 0) + 1,
      params: params as never,
      contentHash: hash,
      rowCount: t.rows.length,
      createdById: actor.id,
      createdAt: now,
    },
  });
  return { version: row.version, created: true };
}
export const list = (actor: { role: string }, key: string) =>
  READ.includes(actor.role)
    ? prisma.reportVersion.findMany({
        where: { reportKey: key },
        orderBy: { version: "desc" },
        take: 100,
      })
    : fail(403, "Not allowed.");
export async function compare(actor: { role: string }, key: string, a: number, b: number) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.reportVersion.findMany({
      where: { reportKey: key, version: { in: [a, b] } },
    }),
    va = rows.find((r) => r.version === a),
    vb = rows.find((r) => r.version === b);
  if (!va || !vb) return fail(404, "One of those versions does not exist.");
  return versionDiff(va, vb);
}
