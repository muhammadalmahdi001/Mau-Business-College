import { invalid } from "../../core/service";
import { C } from "../../runtime/collections";
import type { ReviewDoc } from "../../runtime/domain";
import type { Ctx } from "../dash-kit";
import type { X } from "./kit";

/* Shared building blocks for feature `build` functions: reading counts and shapes that several services ask for. */

export const days = (x: X, n: number): string =>
  new Date(x.now.getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const at = (x: X): string => x.now.toISOString();

/** Open reviews an assessor currently holds. */
export function openCount(c: Ctx, assessorId: string): number {
  return c.app.store.list<ReviewDoc>(
    C.review,
    (r) => r.assessorId === assessorId && r.status === "open",
  ).length;
}

/** Learners an assessor must not mark: the staff record plus every conflict declared through the workbench. */
export function conflictLearners(x: X, assessorId: string): string[] {
  const fromStaff = x.staff(assessorId)?.conflictsWith ?? [];
  const declared = x
    .recs("coi", (d) => d.assessorId === assessorId && Array.isArray(d.mustRecuse))
    .flatMap((r) => r.doc.mustRecuse as string[]);
  return [...new Set([...fromStaff, ...declared])];
}

export function assessorFacts(x: X, id: string, qualificationId: string) {
  const s = x.staff(id);
  if (!s) throw invalid("That assessor was not found");
  return {
    id,
    status: s.active === false ? "suspended" : "active",
    qualificationIds: [qualificationId],
    unitCodes: undefined as string[] | undefined,
    openCount: openCount(x.c, id),
    capacity: s.capacity ?? 0,
    conflictLearnerIds: conflictLearners(x, id),
  };
}

/** Criteria of a portfolio's units, in the shape most services accept. */
export function portfolioCriteria(x: X, portfolioId: string) {
  const p = x.portfolio(portfolioId);
  const ids = new Set(p.unitIds ?? []);
  const all = x.criteria();
  const chosen = ids.size ? all.filter((k) => ids.has(k.unitId)) : all;
  return chosen.map((k) => ({
    id: k.id,
    unitId: k.unitId,
    code: k.code ?? k.id,
    required: k.mandatory !== false,
    text: k.text,
  }));
}

/** Word list for "one per line" fields that carry `criterion: text` pairs, e.g. `C1: Takes accurate measurements`. */
export function pairs(lines: string[] | undefined): Array<[string, string]> {
  return (lines ?? []).map((l) => {
    const i = l.indexOf(":");
    return i > 0
      ? ([l.slice(0, i).trim(), l.slice(i + 1).trim()] as [string, string])
      : ([l.trim(), ""] as [string, string]);
  });
}

export const countBy = <T>(xs: T[], key: (x: T) => string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const x of xs) out[key(x)] = (out[key(x)] ?? 0) + 1;
  return out;
};
