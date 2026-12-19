// A38 LMS038 — institution-specific academic terminology. The college may call a "course" a "module" or a "unit" a "subject": staff set the label (and plural) for each core term per language;
// screens and messages call `labels(locale)` or `apply(text)` with {term:unit} / {term:unit|plural} tokens. Unknown keys are refused so labels never drift from the core vocabulary.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cached, invalidateTag } from "./response-cache-service.js";
import { applyTerms, TERM_KEYS } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR"];
export const labels = (locale = "en") =>
  cached(
    `terms:${locale}`,
    30_000,
    async () => {
      const rows = await prisma.terminologyEntry.findMany({
        where: { locale: { in: locale === "en" ? ["en"] : ["en", locale] } },
        take: 200,
      });
      const out: Record<string, { label: string; plural: string | null }> = {};
      for (const r of rows.sort((a) => (a.locale === "en" ? -1 : 1)))
        out[r.key] = { label: r.label, plural: r.plural };
      return out;
    },
    ["terms"],
  );
export async function set(
  actor: { id: string; role: string },
  o: { key: string; locale?: string; label: string; plural?: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!TERM_KEYS.includes(o.key))
    return fail(400, `Terms you can rename: ${TERM_KEYS.join(", ")}.`);
  const label = o.label.trim(),
    locale = o.locale ?? "en";
  if (label.length < 2 || label.length > 40) return fail(400, "Labels are 2-40 characters.");
  if (locale !== "en" && !(await prisma.localeConfig.findUnique({ where: { code: locale } })))
    return fail(400, "Add the language before its wording.");
  const row = await prisma.terminologyEntry.upsert({
    where: { key_locale: { key: o.key, locale } },
    create: { key: o.key, locale, label, plural: o.plural?.trim() || null, updatedById: actor.id },
    update: {
      label,
      plural: o.plural?.trim() || null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  invalidateTag("terms");
  await audit(actor.id, "TERMINOLOGY_SET", "TerminologyEntry", row.id, {
    key: o.key,
    locale,
    label,
  });
  return row;
}
export async function remove(actor: { id: string; role: string }, key: string, locale = "en") {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.terminologyEntry.deleteMany({ where: { key, locale } });
  if (!r.count) return fail(404, "No such label.");
  invalidateTag("terms");
  return { removed: key };
}
export const apply = async (text: string, locale = "en") => applyTerms(text, await labels(locale));
export const vocabulary = () => TERM_KEYS;
