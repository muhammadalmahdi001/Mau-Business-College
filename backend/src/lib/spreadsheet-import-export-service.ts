// A45 INTG035 — spreadsheet import and export: calendar events and academic terms can be imported from a CSV and exported to one; imports check the headers, every row and the 2,000-row limit and default to a dry run that lists each problem by line, and exports neutralise cells that spreadsheet programs would run as formulas.
import { prisma } from "./prisma.js";
import {
  csvToObjects,
  headerProblems,
  eventRowProblems,
  MAX_SHEET_ROWS,
  SHEET_EXPORTS,
  SHEET_IMPORTS,
  safeCell,
  type TermIn,
} from "./a45-intg-rules.js";
import { sync as syncTerms } from "./academic-term-synchronization-service.js";
import {
  fail,
  audit,
  bounded,
  mustViewIntg,
  mustRegistryIntg,
  type Actor,
} from "./a45-intg-kit.js";

const cell = (v: string) => `"${safeCell(v).replace(/"/g, '""')}"`;
export const toCsv = (cols: string[], rows: Record<string, unknown>[]) =>
  [
    cols.join(","),
    ...rows.map((r) =>
      cols
        .map((c) =>
          cell(
            r[c] instanceof Date ? (r[c] as Date).toISOString().slice(0, 10) : String(r[c] ?? ""),
          ),
        )
        .join(","),
    ),
  ].join("\r\n") + "\r\n";
export async function importCsv(actor: Actor, entity: string, text: string, dryRun = true) {
  mustRegistryIntg(actor);
  if (!SHEET_IMPORTS[entity])
    return fail(400, `Choose a sheet: ${Object.keys(SHEET_IMPORTS).join(", ")}.`);
  if (text.length > 2_000_000) fail(413, "The file is too large (2 MB limit).");
  const { header, rows } = csvToObjects(text.replace(/^﻿/, ""));
  const hp = headerProblems(entity, header);
  if (hp.length) fail(400, hp[0]);
  if (!rows.length) fail(400, "The sheet has no rows.");
  if (rows.length > MAX_SHEET_ROWS) fail(400, `At most ${MAX_SHEET_ROWS} rows per import.`);
  const errors: { line: number; problems: string[] }[] = [];
  let accepted = 0;
  if (entity === "calendar-events") {
    const good: {
      title: string;
      type: string;
      startDate: Date;
      endDate: Date;
      description: string | null;
      createdById: string;
    }[] = [];
    rows.forEach((r, i) => {
      const p = eventRowProblems(r);
      if (p.length) errors.push({ line: i + 2, problems: p });
      else
        good.push({
          title: r.title.trim(),
          type: r.type,
          startDate: new Date(r.startdate),
          endDate: new Date(r.enddate),
          description: r.description?.trim() || null,
          createdById: actor.id,
        });
    });
    accepted = good.length;
    if (!dryRun && !errors.length) await prisma.academicCalendarEvent.createMany({ data: good });
  } else {
    const terms: TermIn[] = rows.map((r) => ({
      programmeId: r.programmeid,
      semesterNumber: Number(r.semesternumber),
      academicYear: r.academicyear,
      startDate: r.startdate,
      endDate: r.enddate,
    }));
    const r = await syncTerms(actor, terms, { dryRun: dryRun || false, source: "sheet" });
    r.results.forEach((x) => {
      if (x.action === "rejected") errors.push({ line: x.row + 1, problems: x.problems ?? [] });
    });
    accepted = r.created + r.updated + r.unchanged;
  }
  const blocked = !dryRun && errors.length > 0 && entity === "calendar-events";
  await prisma.a45IntgSheetJob.create({
    data: {
      kind: "import",
      entity,
      actorId: actor.id,
      rows: rows.length,
      accepted: blocked ? 0 : accepted,
      rejected: errors.length,
      dryRun,
      errors: errors.slice(0, 100) as never,
    },
  });
  await audit(actor.id, "intg.sheet.import", "A45IntgSheetJob", entity, {
    rows: rows.length,
    errors: errors.length,
    dryRun,
  });
  return {
    entity,
    dryRun,
    rows: rows.length,
    accepted,
    rejected: errors.length,
    applied: !dryRun && !blocked,
    errors: errors.slice(0, 100),
    note: blocked
      ? "Nothing was imported because some rows have problems. Fix them and upload again."
      : null,
  };
}
export async function exportCsv(actor: Actor, entity: string) {
  const spec = SHEET_EXPORTS[entity];
  if (!spec) return fail(400, `Choose a sheet: ${Object.keys(SHEET_EXPORTS).join(", ")}.`);
  if (!spec.roles.includes(actor.role)) return fail(403, "You cannot export this sheet.");
  const rows =
    entity === "calendar-events"
      ? await prisma.academicCalendarEvent.findMany({ orderBy: { startDate: "asc" }, take: 5000 })
      : entity === "terms"
        ? await prisma.semesterConfig.findMany({
            orderBy: [{ academicYear: "asc" }, { semesterNumber: "asc" }],
            take: 5000,
          })
        : await prisma.a45IntgTimetableSlot.findMany({
            where: { status: "active" },
            orderBy: { startsAt: "asc" },
            take: 5000,
          });
  await prisma.a45IntgSheetJob.create({
    data: {
      kind: "export",
      entity,
      actorId: actor.id,
      rows: rows.length,
      accepted: rows.length,
      errors: [] as never,
    },
  });
  await audit(actor.id, "intg.sheet.export", "A45IntgSheetJob", entity, { rows: rows.length });
  return {
    fileName: `${entity}-${new Date().toISOString().slice(0, 10)}.csv`,
    csv: toCsv(spec.columns, rows as unknown as Record<string, unknown>[]),
  };
}
export function template(entity: string) {
  const s = SHEET_IMPORTS[entity];
  return s
    ? { fileName: `${entity}-template.csv`, csv: s.columns.join(",") + "\r\n" }
    : fail(400, "Unknown sheet.");
}
export async function jobs(actor: Actor, limit = 50) {
  mustViewIntg(actor);
  return prisma.a45IntgSheetJob.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 50, 1, 200),
  });
}
