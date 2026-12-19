// A38 LMS037 — configurable date, time, currency and number formats. Each language carries its own format set (date pattern, 12/24-hour clock, currency, separators). Admins change them;
// `preview()` shows a sample before saving; `formatters()` hands the frontend what it needs. The formatting rules are pure (a38-lms-rules) and tested.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { invalidateTag } from "./response-cache-service.js";
import { active } from "./locale-service.js";
import { institutionZone } from "./institution-time-service.js";
import {
  DATE_FORMATS,
  formatDate,
  formatMoney,
  formatNumber,
  localeProblem,
  type Fmt,
} from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"];
const sample = (f: Fmt, tz: string, at = new Date(Date.UTC(2027, 0, 9, 14, 5))) => ({
  date: formatDate(at, f, tz),
  dateTime: formatDate(at, f, tz, true),
  number: formatNumber(1234567.891, f, 2),
  integer: formatNumber(1234567, f),
  money: formatMoney(35000, f),
  percent: formatNumber(72.5, f, 1) + "%",
});
export async function formatters(code?: string) {
  const rows = await active(),
    l = rows.find((r) => r.code === code) ?? rows.find((r) => r.isDefault) ?? rows[0];
  if (!l) return fail(404, "No languages are set up.");
  const tz = await institutionZone();
  return {
    locale: l.code,
    rtl: l.rtl,
    timeZone: tz,
    dateFormats: DATE_FORMATS,
    format: {
      dateFormat: l.dateFormat,
      timeFormat: l.timeFormat,
      currency: l.currency,
      currencyDisplay: l.currencyDisplay,
      decimalSeparator: l.decimalSeparator,
      thousandSeparator: l.thousandSeparator,
    },
    sample: sample(l as Fmt, tz),
  };
}
export async function preview(f: Fmt & { code?: string }) {
  const bad = localeProblem({ code: f.code ?? "en", ...f });
  if (bad) return fail(400, bad);
  return sample(f, await institutionZone());
}
export async function save(actor: { id: string; role: string }, code: string, f: Fmt) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = localeProblem({ code, ...f });
  if (bad) return fail(400, bad);
  const r = await prisma.localeConfig.updateMany({
    where: { code },
    data: {
      dateFormat: f.dateFormat,
      timeFormat: f.timeFormat,
      currency: f.currency,
      currencyDisplay: f.currencyDisplay,
      decimalSeparator: f.decimalSeparator,
      thousandSeparator: f.thousandSeparator,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  if (!r.count) return fail(404, "Add the language first.");
  invalidateTag("locales");
  await audit(actor.id, "FORMATS_SAVED", "LocaleConfig", code, f);
  return formatters(code);
}
