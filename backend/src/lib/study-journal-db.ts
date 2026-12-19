// A9 (STU018) — database side of the study journal.
import { prisma } from "./prisma.js";
import {
  filterJournal,
  journalCreateSchema,
  journalFull,
  journalUpdateSchema,
  JOURNAL_INVALID,
  JOURNAL_MAX_ENTRIES,
} from "./study-journal.js";

type Result<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

/** A unit tag must be a real unit; a journal is private, so it need not be one the student is registered for. */
async function unitProblem(unitId: string | null | undefined): Promise<string | null> {
  if (!unitId) return null;
  return (await prisma.unit.findUnique({ where: { id: unitId }, select: { id: true } }))
    ? null
    : "That unit does not exist.";
}

export async function listJournal(userId: string, q?: string, unitId?: string) {
  const rows = await prisma.notebookEntry.findMany({
    where: { studentUserId: userId, ...(unitId ? { unitId } : {}) },
    orderBy: { createdAt: "desc" },
    take: JOURNAL_MAX_ENTRIES,
  });
  return filterJournal(rows, q, unitId);
}

export async function addJournalEntry(userId: string, body: unknown): Promise<Result<unknown>> {
  const p = journalCreateSchema.safeParse(body);
  if (!p.success) return { ok: false, status: 400, message: JOURNAL_INVALID };
  if (journalFull(await prisma.notebookEntry.count({ where: { studentUserId: userId } })))
    return {
      ok: false,
      status: 409,
      message: `Your journal is full (${JOURNAL_MAX_ENTRIES} entries). Delete some to add more.`,
    };
  const bad = await unitProblem(p.data.unitId);
  if (bad) return { ok: false, status: 400, message: bad };
  return {
    ok: true,
    value: await prisma.notebookEntry.create({
      data: { ...p.data, unitId: p.data.unitId ?? null, studentUserId: userId },
    }),
  };
}

export async function editJournalEntry(
  userId: string,
  id: string,
  body: unknown,
): Promise<Result<unknown>> {
  const p = journalUpdateSchema.safeParse(body);
  if (!p.success) return { ok: false, status: 400, message: JOURNAL_INVALID };
  const entry = await prisma.notebookEntry.findUnique({ where: { id } });
  if (!entry || entry.studentUserId !== userId)
    return { ok: false, status: 404, message: "Notebook entry not found." };
  const bad = await unitProblem(p.data.unitId);
  if (bad) return { ok: false, status: 400, message: bad };
  return { ok: true, value: await prisma.notebookEntry.update({ where: { id }, data: p.data }) };
}
