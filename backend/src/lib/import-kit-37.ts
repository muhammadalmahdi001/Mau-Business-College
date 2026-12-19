// A37 DATA — shared types for the per-entity importer services. Each importer exposes existing() (rows already in the system, nothing written)
// and commit() (writes through the domain tables / services and reports what it created so the import can be rolled back).
import { prisma } from "./prisma.js";
import type { Change } from "./a37-data-rules.js";
export type Row = Record<string, string>;
export type Actor = { id: string; role: string };
export type Line = { line: number; r: Row };
export type Created = { type: string; id: string };
export type CommitResult = {
  successRows: number;
  errors: { row: number; error: string; message: string }[];
  createdIds: Created[];
  changes?: Change[];
};
export type Importer = {
  existing: (rows: Row[]) => Promise<Map<number, string>>;
  commit: (actor: Actor, rows: Line[]) => Promise<CommitResult>;
};
export const chunk = <T>(a: T[], n = 500): T[][] =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
export const uniq = (a: (string | undefined)[]) => [...new Set(a.filter((x): x is string => !!x))];
export const lc = (s: string | undefined) => (s ?? "").trim().toLowerCase();
export const emptyResult = (): CommitResult => ({ successRows: 0, errors: [], createdIds: [] });
export const bad = (
  res: CommitResult,
  line: number,
  e: unknown,
  fallback = "Could not import this row",
) => {
  const m = e instanceof Error ? e.message : fallback;
  res.errors.push({ row: line, error: m, message: m });
};
export const toDate = (v: string) =>
  new Date(v.includes("T") || v.includes(" ") ? v : `${v}T00:00:00Z`);
export const studentsByNumber = async (numbers: string[]) =>
  new Map(
    (
      await prisma.student.findMany({
        where: { studentNumber: { in: uniq(numbers) } },
        select: { id: true, userId: true, studentNumber: true, programmeId: true },
      })
    ).map((s) => [lc(s.studentNumber), s]),
  );
export const unitsByCode = async (codes: string[]) =>
  new Map(
    (
      await prisma.unit.findMany({
        where: { code: { in: uniq(codes) } },
        select: { id: true, code: true, programmeId: true },
      })
    ).map((u) => [lc(u.code), u]),
  );
