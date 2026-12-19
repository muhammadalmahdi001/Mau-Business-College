// A19 — database side of bulk import: which rows already exist, and the question-bank importer. Rules: data-import-rules.ts.
import { prisma } from "./prisma.js";
import { createBankQuestion } from "./question-bank-service.js";
import type { Entity } from "./data-import-rules.js";
import { isNewEntity } from "./a37-data-rules.js";
import { IMPORTERS37 } from "./import-registry-37.js"; // A37

type Row = Record<string, string>;
const chunk = <T>(a: T[], n = 500): T[][] =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** File lines (header = line 1) whose record already exists, with a reason. Nothing is written. */
export async function existingLines(e: Entity, rows: Row[]): Promise<Map<number, string>> {
  if (isNewEntity(e)) return IMPORTERS37[e].existing(rows); // A37
  const out = new Map<number, string>();
  const line = (i: number) => i + 2;
  if (e === "students") {
    const adm = new Set<string>();
    const withRecord = new Set<string>();
    for (const part of chunk(rows)) {
      (
        await prisma.student.findMany({
          where: { admissionNumber: { in: part.map((r) => r.admissionNumber).filter(Boolean) } },
          select: { admissionNumber: true },
        })
      ).forEach((s) => adm.add(s.admissionNumber.toLowerCase()));
      (
        await prisma.student.findMany({
          where: { user: { email: { in: part.map((r) => r.email).filter(Boolean) } } },
          select: { user: { select: { email: true } } },
        })
      ).forEach((s) => withRecord.add(s.user.email.toLowerCase()));
    }
    rows.forEach((r, i) => {
      if (adm.has(r.admissionNumber?.toLowerCase()))
        out.set(line(i), "A student with this admission number already exists");
      else if (withRecord.has(r.email?.toLowerCase()))
        out.set(line(i), "This account already has a student record");
    });
  }
  if (e === "courses") {
    const units = await prisma.unit.findMany({
      where: { code: { in: [...new Set(rows.map((r) => r.unitCode).filter(Boolean))] } },
      select: { id: true, code: true },
    });
    const byCode = new Map(units.map((u) => [u.code.toLowerCase(), u.id]));
    const have = await prisma.course.findMany({
      where: { unitId: { in: units.map((u) => u.id) } },
      select: { unitId: true, title: true },
    });
    const keys = new Set(have.map((c) => `${c.unitId}|${c.title.trim().toLowerCase()}`));
    rows.forEach((r, i) => {
      const id = byCode.get(r.unitCode?.toLowerCase());
      if (id && keys.has(`${id}|${r.title?.trim().toLowerCase()}`))
        out.set(line(i), "A course with this title already exists for the unit");
    });
  }
  if (e === "questions") {
    const units = await prisma.unit.findMany({
      where: { code: { in: [...new Set(rows.map((r) => r.unitCode).filter(Boolean))] } },
      select: { id: true, code: true },
    });
    const byCode = new Map(units.map((u) => [u.code.toLowerCase(), u.id]));
    const have = await prisma.question.findMany({
      where: { unitId: { in: units.map((u) => u.id) } },
      select: { unitId: true, prompt: true },
      take: 50_000,
    });
    const keys = new Set(
      have.map((q) => `${q.unitId}|${q.prompt.trim().toLowerCase().replace(/\s+/g, " ")}`),
    );
    rows.forEach((r, i) => {
      const id = byCode.get(r.unitCode?.toLowerCase());
      if (id && keys.has(`${id}|${r.prompt.trim().toLowerCase().replace(/\s+/g, " ")}`))
        out.set(line(i), "This question is already in the unit's bank");
    });
  }
  return out;
}

/** Staff rows that would change an existing account's role — shown in the preview and audit-logged on commit. */
export async function roleChanges(
  rows: Row[],
): Promise<{ line: number; email: string; from: string; to: string }[]> {
  const users = await prisma.user.findMany({
    where: { email: { in: rows.map((r) => r.email).filter(Boolean) } },
    select: { email: true, role: true },
  });
  const by = new Map(users.map((u) => [u.email.toLowerCase(), u.role as string]));
  return rows.flatMap((r, i) => {
    const cur = by.get(r.email?.toLowerCase());
    return cur && cur !== r.role ? [{ line: i + 2, email: r.email, from: cur, to: r.role }] : [];
  });
}

/** QBN import: rows go through createBankQuestion, so every bank rule (and author access) applies. Questions arrive unapproved. */
export async function importQuestions(
  actor: { id: string; role: string },
  rows: { line: number; r: Row }[],
) {
  const errors: { row: number; error: string; message: string }[] = [];
  let successRows = 0;
  const units = await prisma.unit.findMany({
    where: { code: { in: [...new Set(rows.map((x) => x.r.unitCode))] } },
    select: { id: true, code: true },
  });
  const byCode = new Map(units.map((u) => [u.code.toLowerCase(), u.id]));
  for (const { line, r } of rows) {
    try {
      const unitId = byCode.get(r.unitCode.toLowerCase());
      if (!unitId) throw new Error(`Unit ${r.unitCode} not found`);
      const type = r.type.toLowerCase();
      await createBankQuestion(actor as never, {
        unitId,
        type,
        prompt: r.prompt,
        marks: r.marks ? Number(r.marks) : undefined,
        difficulty: r.difficulty?.toLowerCase() || undefined,
        topic: r.topic || null,
        options:
          type === "mcq"
            ? r.options
                .split("|")
                .map((o) => o.trim())
                .filter(Boolean)
            : undefined,
        correctAnswer:
          type === "mcq" || type === "true_false"
            ? type === "true_false"
              ? r.correctAnswer.toLowerCase() === "true"
                ? "True"
                : "False"
              : r.options
                  .split("|")
                  .map((o) => o.trim())
                  .find((o) => o.toLowerCase() === r.correctAnswer.toLowerCase())
            : r.correctAnswer || undefined,
      });
      successRows++;
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not import this question";
      errors.push({ row: line, error: m, message: m });
    }
  }
  return { successRows, errors };
}
