// A38 LMS005 — academic year and term context. The college runs continuous 8-week terms from an anchor date (setting lms.termAnchor); everything that needs "which term is it" asks here
// instead of inventing its own calendar. Admins set the anchor and term length; any date can be labelled.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { termContext } from "./a38-lms-rules.js";
import { record } from "./setting-change-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"],
  ANCHOR = "lms.termAnchor",
  WEEKS = "lms.termWeeks";
async function cfg() {
  const [a, w] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: ANCHOR } }),
    prisma.systemSetting.findUnique({ where: { key: WEEKS } }),
  ]);
  const anchor =
    typeof a?.value === "string" ? new Date(a.value) : new Date("2026-01-05T00:00:00Z");
  return {
    anchor: Number.isNaN(anchor.getTime()) ? new Date("2026-01-05T00:00:00Z") : anchor,
    weeks: typeof w?.value === "number" ? w.value : 8,
  };
}
export async function current(now = new Date()) {
  const c = await cfg();
  return {
    ...termContext(c.anchor, now, c.weeks),
    anchor: c.anchor,
    weeksPerTerm: c.weeks,
    label: labelOf(termContext(c.anchor, now, c.weeks)),
  };
}
const labelOf = (t: ReturnType<typeof termContext>) =>
  `${t.academicYear} · Term ${t.termNumber}${t.upcoming ? " (not started)" : ` · week ${t.weekOfTerm}`}`;
export async function labelFor(date: Date) {
  const c = await cfg();
  return labelOf(termContext(c.anchor, date, c.weeks));
}
export async function upcoming(count = 4, now = new Date()) {
  const c = await cfg(),
    out = [];
  let t = termContext(c.anchor, now, c.weeks);
  for (let i = 0; i < Math.min(count, 12); i++) {
    out.push({ ...t, label: labelOf(t) });
    t = termContext(c.anchor, new Date(t.endsOn.getTime() + 86_400_000), c.weeks);
  }
  return out;
}
export async function configure(
  actor: { id: string; role: string },
  o: { anchor?: string; weeks?: number },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (o.anchor !== undefined) {
    const d = new Date(o.anchor);
    if (Number.isNaN(d.getTime())) return fail(400, "Use a date such as 2027-01-04.");
    if (d.getUTCDay() !== 1) return fail(400, "Terms start on a Monday.");
    await record(actor.id, ANCHOR, o.anchor, "term anchor");
  }
  if (o.weeks !== undefined) {
    if (!Number.isInteger(o.weeks) || o.weeks < 4 || o.weeks > 16)
      return fail(400, "Terms run 4 to 16 weeks.");
    await record(actor.id, WEEKS, o.weeks, "term length");
  }
  await audit(actor.id, "TERM_CONTEXT_CONFIGURED", "SystemSetting", ANCHOR, o);
  return current();
}
