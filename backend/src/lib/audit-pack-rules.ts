// A31 REG014-021 — audit-ready record packs: what can be exported, by whom, and how its integrity is proven. Pure rules.
import { createHash } from "node:crypto";

export const KINDS = [
  "learning",
  "assessment",
  "moderation",
  "grade_change",
  "competency",
  "trainer_activity",
] as const;
export type Kind = (typeof KINDS)[number];

/** REG020 — who may export which kind of evidence. Auditors and inspectors read everything; nobody else sees records outside their remit. */
export const EXPORT_PERMISSIONS: Record<string, Kind[]> = {
  SUPER_ADMIN: [...KINDS],
  PRINCIPAL: [...KINDS],
  QA_OFFICER: [...KINDS],
  AUDITOR: [...KINDS],
  REGULATORY_INSPECTOR: [...KINDS],
  REGISTRAR: ["learning", "assessment", "grade_change", "competency"],
  EXAMINATION_OFFICER: ["assessment", "moderation", "grade_change"],
  HR_OFFICER: ["trainer_activity"],
};
export const allowedKinds = (role: string): Kind[] => EXPORT_PERMISSIONS[role] ?? [];

export type PackRequest = { kinds: string[]; from: Date; to: Date; purpose: string };
export function requestProblem(req: PackRequest, role: string, now = new Date()): string | null {
  const allowed = allowedKinds(role);
  if (!allowed.length) return "Your role cannot export evidence packs.";
  if (!req.kinds.length) return "Choose at least one kind of record.";
  const unknown = req.kinds.find((k) => !(KINDS as readonly string[]).includes(k));
  if (unknown) return `Unknown record type: ${unknown}.`;
  const denied = req.kinds.filter((k) => !allowed.includes(k as Kind));
  if (denied.length)
    return `Your role cannot export: ${denied.map((d) => d.replace("_", " ")).join(", ")}.`;
  if (req.purpose.trim().length < 10)
    return "State why you need this export (at least 10 characters).";
  if (isNaN(req.from.getTime()) || isNaN(req.to.getTime())) return "Dates are not valid.";
  if (req.to.getTime() < req.from.getTime()) return "The end date is before the start date.";
  if (req.to.getTime() > now.getTime() + 86_400_000) return "The end date is in the future.";
  if (req.to.getTime() - req.from.getTime() > 366 * 86_400_000)
    return "Choose a period of one year or less.";
  return null;
}

/** Stable JSON: keys sorted at every level, so the same data always hashes the same. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const MAX_ROWS_PER_SECTION = 5000;
export type Section = { kind: Kind; rows: Record<string, unknown>[]; truncated: boolean };
export function buildPack(
  meta: { generatedAt: Date; requestedBy: string; purpose: string; from: Date; to: Date },
  sections: { kind: Kind; rows: Record<string, unknown>[] }[],
) {
  const secs: (Section & { sha256: string; count: number })[] = sections.map((s) => {
    const rows = s.rows.slice(0, MAX_ROWS_PER_SECTION);
    return {
      kind: s.kind,
      rows,
      truncated: s.rows.length > MAX_ROWS_PER_SECTION,
      count: rows.length,
      sha256: sha256(canonical(rows)),
    };
  });
  const body = {
    meta: {
      ...meta,
      generatedAt: meta.generatedAt.toISOString(),
      from: meta.from.toISOString(),
      to: meta.to.toISOString(),
    },
    sections: secs,
  };
  const content = canonical(body);
  return {
    content,
    sha256: sha256(content),
    counts: Object.fromEntries(secs.map((s) => [s.kind, s.count])),
    truncated: secs.filter((s) => s.truncated).map((s) => s.kind),
  };
}

/** REG021 — is stored content still what was hashed, and does a hash someone holds match? */
export function integrity(storedContent: string, storedHash: string, claimedHash?: string | null) {
  const recomputed = sha256(storedContent);
  return {
    storedIntact: recomputed === storedHash,
    claimedMatches: claimedHash ? claimedHash.trim().toLowerCase() === storedHash : null,
    recomputed,
  };
}

/** Audit log actions that count as a grade or result change. */
export const GRADE_ACTION_RE = /(GRADE|RESULT|MARK|APPEAL|MODERAT)/;
export const isGradeChangeAction = (a: string) => GRADE_ACTION_RE.test(a) && !/EXPORT/.test(a);

/** Never put a person's email or free-text comments into a pack for roles that only need counts: identifiers are the student number or user id. */
export const studentRef = (s: { studentNumber?: string | null; id: string }) =>
  s.studentNumber || s.id;
