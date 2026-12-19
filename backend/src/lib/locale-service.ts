// A38 LMS035 — localization and language configuration. Admins turn languages on and choose the default; each person may pick their own; the server answers with the best match for the
// Accept-Language header when nothing is chosen. Labels come from terminology (LMS038); there is no machine translation: a language is only offered once staff supply its wording.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cached, invalidateTag } from "./response-cache-service.js";
import { localeProblem, negotiateLocale } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL"];
const SEED = {
  name: "English",
  dateFormat: "dd/MM/yyyy",
  timeFormat: "24h",
  currency: "KES",
  currencyDisplay: "symbol",
  decimalSeparator: ".",
  thousandSeparator: ",",
  updatedById: "system",
};
export const active = () =>
  cached(
    "locales",
    30_000,
    async () => {
      let rows = await prisma.localeConfig.findMany({
        where: { active: true },
        orderBy: { code: "asc" },
        take: 50,
      });
      if (!rows.length) {
        await prisma.localeConfig
          .upsert({
            where: { code: "en" },
            create: { code: "en", isDefault: true, ...SEED },
            update: {},
          })
          .catch(() => null);
        rows = await prisma.localeConfig.findMany({ where: { active: true }, take: 50 });
      }
      return rows;
    },
    ["locales"],
  );
export async function defaultCode() {
  const rows = await active();
  return rows.find((r) => r.isDefault)?.code ?? rows[0]?.code ?? "en";
}
export async function save(
  actor: { id: string; role: string },
  c: { code: string; name: string; rtl?: boolean; active?: boolean },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const prev = await prisma.localeConfig.findUnique({ where: { code: c.code } }),
    base = prev ?? { ...SEED, isDefault: false },
    bad = localeProblem({
      code: c.code,
      currency: base.currency,
      dateFormat: base.dateFormat,
      decimalSeparator: base.decimalSeparator,
      thousandSeparator: base.thousandSeparator,
      timeFormat: base.timeFormat,
    });
  if (bad) return fail(400, bad);
  if (c.name.trim().length < 2) return fail(400, "Give the language a name.");
  if (c.active === false && prev?.isDefault)
    return fail(400, "Choose another default before switching this language off.");
  if (
    c.code !== "en" &&
    c.active !== false &&
    !(await prisma.terminologyEntry.count({ where: { locale: c.code } }))
  )
    return fail(400, "Add the wording for this language (terminology) before turning it on.");
  const row = await prisma.localeConfig.upsert({
    where: { code: c.code },
    create: {
      code: c.code,
      name: c.name.trim(),
      rtl: c.rtl ?? false,
      active: c.active ?? true,
      isDefault: false,
      ...(({ name: _n, ...rest }) => rest)(SEED),
    },
    update: {
      name: c.name.trim(),
      rtl: c.rtl ?? prev?.rtl ?? false,
      active: c.active ?? prev?.active ?? true,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  invalidateTag("locales");
  await audit(actor.id, "LOCALE_SAVED", "LocaleConfig", row.id, { code: c.code });
  return row;
}
export async function setDefault(actor: { id: string; role: string }, code: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const l = await prisma.localeConfig.findUnique({ where: { code } });
  if (!l || !l.active) return fail(404, "That language is not on.");
  await prisma.$transaction([
    prisma.localeConfig.updateMany({ where: { isDefault: true }, data: { isDefault: false } }),
    prisma.localeConfig.update({ where: { code }, data: { isDefault: true } }),
  ]);
  invalidateTag("locales");
  await audit(actor.id, "LOCALE_DEFAULT", "LocaleConfig", code);
  return { default: code };
}
export async function choose(userId: string, locale: string | null) {
  if (locale && !(await active()).some((l) => l.code === locale))
    return fail(400, "That language is not available.");
  await prisma.userLocaleSetting.upsert({
    where: { userId },
    create: { userId, locale },
    update: { locale, updatedAt: new Date() },
  });
  return { locale };
}
export async function resolve(userId: string | null, acceptLanguage?: string) {
  const codes = (await active()).map((l) => l.code),
    def = await defaultCode();
  if (userId) {
    const s = await prisma.userLocaleSetting.findUnique({ where: { userId } });
    if (s?.locale && codes.includes(s.locale)) return s.locale;
  }
  return negotiateLocale(acceptLanguage, codes, def);
}
