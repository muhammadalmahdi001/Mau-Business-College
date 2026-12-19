// A40 RPT035 — report calculation documentation. Each report carries a plain-language note saying how every figure is calculated and which tables feed it. Built-in text exists for the five A40 reports; QA officers can refine it (version number goes up, who changed it is recorded), and every export can cite it.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { CALC_DOCS, isReportKey } from "./a40-rpt-rules.js";
const EDIT = ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"];
export async function get(key: string) {
  const row = await prisma.reportCalcDoc.findUnique({ where: { reportKey: key } });
  if (row)
    return {
      key,
      formula: row.formula,
      sources: row.sources as string[],
      version: row.version,
      custom: true,
      updatedAt: row.updatedAt,
    };
  if (isReportKey(key))
    return { key, ...CALC_DOCS[key], version: 0, custom: false, updatedAt: null };
  return fail(404, "No calculation note for that report.");
}
export async function save(
  actor: { id: string; role: string },
  key: string,
  formula: string,
  sources: string[],
) {
  if (!EDIT.includes(actor.role)) return fail(403, "Not allowed.");
  if (!isReportKey(key)) return fail(404, "Unknown report.");
  if (formula.trim().length < 30 || formula.length > 4000)
    return fail(400, "Explain the calculation in 30 to 4000 characters.");
  if (!sources.length || sources.length > 15) return fail(400, "List 1 to 15 source tables.");
  const ex = await prisma.reportCalcDoc.findUnique({ where: { reportKey: key } }),
    row = await prisma.reportCalcDoc.upsert({
      where: { reportKey: key },
      create: {
        reportKey: key,
        formula: formula.trim(),
        sources: sources as never,
        version: 1,
        updatedById: actor.id,
      },
      update: {
        formula: formula.trim(),
        sources: sources as never,
        version: (ex?.version ?? 0) + 1,
        updatedById: actor.id,
        updatedAt: new Date(),
      },
    });
  await audit(actor.id, "REPORT_CALC_DOC_SAVED", "ReportCalcDoc", row.id, {
    key,
    version: row.version,
  });
  return row;
}
export const all = async () => Promise.all(Object.keys(CALC_DOCS).map((k) => get(k)));
