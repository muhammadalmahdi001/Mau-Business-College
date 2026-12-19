// A44 EXTN019 — future language expansion: new languages are registered with direction, number format and currency, move from planned to live only when enough text is translated (60% beta, 95% live), and live ones are added to the platform's locale list.
import { prisma } from "./prisma.js";
import {
  localeProblems,
  localeCodeOk,
  coverageOf,
  EXTRA_LOCALES,
  RTL_LANGS,
} from "./a44-extn-rules.js";
import { LOCALES } from "./a43-cnt-rules.js";
import { fail, audit, mustBeAdmin, bounded, type Actor } from "./a44-kit.js";

export async function add(
  actor: Actor,
  l: {
    code: string;
    name: string;
    rtl?: boolean;
    decimal?: string;
    currency?: string;
    dateFormat?: string;
  },
) {
  mustBeAdmin(actor);
  if (!localeCodeOk(l.code)) fail(400, "Code must look like sw or pt-BR.");
  if (l.name.trim().length < 2) fail(400, "Give the language a name.");
  if (await prisma.a44Locale.findUnique({ where: { code: l.code } }))
    fail(409, "That language is already registered.");
  const row = await prisma.a44Locale.create({
    data: {
      code: l.code,
      name: l.name.trim(),
      rtl: l.rtl ?? RTL_LANGS.has(l.code.split("-")[0]),
      decimal: l.decimal ?? ".",
      currency: l.currency ?? "KES",
      dateFormat: l.dateFormat ?? "dd/MM/yyyy",
    },
  });
  await audit(actor.id, "extn.locale.add", "A44Locale", row.id, { code: l.code });
  return row;
}
export async function seedCandidates(actor: Actor) {
  mustBeAdmin(actor);
  let n = 0;
  for (const c of EXTRA_LOCALES) {
    if (!(await prisma.a44Locale.findUnique({ where: { code: c.code } }))) {
      await prisma.a44Locale.create({
        data: { code: c.code, name: c.name, rtl: c.rtl, decimal: c.decimal, currency: c.currency },
      });
      n++;
    }
  }
  return { added: n };
}
/** Coverage is the share of base keys that have non-empty translated text. */
export async function updateCoverage(
  actor: Actor,
  code: string,
  baseKeys: string[],
  translated: Record<string, string>,
) {
  mustBeAdmin(actor);
  const l = await prisma.a44Locale.findUnique({ where: { code } });
  if (!l) return fail(404, "Language not found.");
  const coverage = coverageOf(baseKeys, translated);
  const status = l.status === "planned" && coverage > 0 ? "in_progress" : l.status;
  await prisma.a44Locale.update({ where: { code }, data: { coverage, status } });
  return { code, coverage, status };
}
export async function setStatus(actor: Actor, code: string, status: string) {
  mustBeAdmin(actor);
  const l = await prisma.a44Locale.findUnique({ where: { code } });
  if (!l) return fail(404, "Language not found.");
  const p = localeProblems({ code, name: l.name, status, coverage: l.coverage });
  if (p.length) fail(409, p[0]);
  await prisma.a44Locale.update({ where: { code }, data: { status } });
  if (status === "live") activate(l);
  await audit(actor.id, "extn.locale.status", "A44Locale", l.id, { status });
  return { code, status };
}
function activate(l: {
  code: string;
  name: string;
  rtl: boolean;
  decimal: string;
  currency: string;
  dateFormat: string;
}) {
  LOCALES[l.code] = {
    name: l.name,
    rtl: l.rtl,
    decimal: l.decimal,
    currency: l.currency,
    date: l.dateFormat,
  };
}
/** Called at start-up so live languages survive a restart. */
export async function boot() {
  const live = await prisma.a44Locale.findMany({ where: { status: "live" } });
  live.forEach(activate);
  return { live: live.length };
}
export async function list(limit = 100) {
  return prisma.a44Locale.findMany({
    orderBy: [{ status: "asc" }, { name: "asc" }],
    take: bounded(limit, 100, 1, 300),
  });
}
