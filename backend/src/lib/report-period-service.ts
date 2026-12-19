// A40 RPT027 — configurable reporting periods. Built-in presets (last 30 days, this month, this quarter, Kenyan financial year 1 July–30 June…) plus the college's own named periods (terms, intakes, audit windows). `resolve` turns either kind into a from/to range; one custom period can be marked current.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { PERIOD_PRESETS, periodProblem, presetRange, type Range } from "./a40-rpt-rules.js";
const ADMINS = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "QA_OFFICER", "ICT_ADMIN"];
type Actor = { id: string; role: string };
export const presets = (now = new Date()) =>
  PERIOD_PRESETS.map((p) => ({ code: p, ...(presetRange(p, now) as Range) }));
export const list = () =>
  prisma.reportPeriod.findMany({ orderBy: { startsOn: "desc" }, take: 100 });
export async function create(
  actor: Actor,
  p: { code: string; label: string; startsOn: Date; endsOn: Date; isCurrent?: boolean },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = periodProblem(p);
  if (bad) return fail(400, bad);
  if (await prisma.reportPeriod.findUnique({ where: { code: p.code } }))
    return fail(409, "That code is already used.");
  if (p.isCurrent)
    await prisma.reportPeriod.updateMany({
      where: { isCurrent: true },
      data: { isCurrent: false },
    });
  const row = await prisma.reportPeriod.create({
    data: {
      code: p.code,
      label: p.label.trim(),
      startsOn: p.startsOn,
      endsOn: p.endsOn,
      isCurrent: !!p.isCurrent,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "REPORT_PERIOD_CREATED", "ReportPeriod", row.id, { code: p.code });
  return row;
}
export async function remove(actor: Actor, code: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.reportPeriod.deleteMany({ where: { code } });
  return r.count ? { removed: true } : fail(404, "Period not found.");
}
export async function resolve(code: string | undefined, now = new Date()): Promise<Range> {
  if (!code) return presetRange("last_30_days", now) as Range;
  const pre = presetRange(code, now);
  if (pre) return pre;
  const p = await prisma.reportPeriod.findUnique({ where: { code } });
  if (!p) return fail(404, `Unknown period "${code}".`);
  return { from: p.startsOn, to: p.endsOn, label: p.label };
}
export async function current(now = new Date()) {
  const p = await prisma.reportPeriod.findFirst({ where: { isCurrent: true } });
  return p
    ? { code: p.code, label: p.label, from: p.startsOn, to: p.endsOn }
    : { code: "last_30_days", ...(presetRange("last_30_days", now) as Range) };
}
