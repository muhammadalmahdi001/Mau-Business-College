import { invalid, notFound } from "../../core/service";
import type { Actor } from "../../core/types";
import type { Ctx } from "../dash-kit";

/* ------------------------------------------------------------------------------------------------
 * Records kept by the workplace, RPL and appeals screens (batch F4, stream B).
 * The rules that judge these records live in the POE-WORK, POE-RPL and POE-APPEAL services; this file
 * only holds the documents and the small helpers that every stream B read model shares.
 * ---------------------------------------------------------------------------------------------- */

export const F4B = {
  placement: "f4.placement",
  log: "f4.worklog",
  task: "f4.worktask",
  rpl: "f4.rpl",
  appeal: "f4.appeal",
} as const;

export interface PlacementDoc {
  id: string;
  learnerId: string;
  employer: string;
  employerId: string;
  supervisorName: string;
  supervisorId: string;
  start: string;
  end: string;
  requiredHours: number;
  requiredTaskTypes: string[];
  maxHoursPerDay: number;
  maxHoursPerWeek: number;
  finalReportOn?: string;
  reflectionOn?: string;
  visits: Array<{ on: string; by: string }>;
  minVisits: number;
  createdAt: string;
}

export interface LogDoc {
  id: string;
  learnerId: string;
  date: string;
  hours: number;
  taskCodes: string[];
  note: string;
  createdAt: string;
  signedOn?: string;
  signedBy?: string;
  disputed?: string;
}

export interface WorkTaskDoc {
  id: string;
  learnerId: string;
  code: string;
  completedOn: string;
  evidenceIds: string[];
  confirmedOn?: string;
  confirmedBy?: string;
}

export type RplStatus =
  | "declared"
  | "evidence_gathering"
  | "evidence_review"
  | "assessment"
  | "recommendation"
  | "decided"
  | "closed";
export interface RplDoc {
  id: string;
  learnerId: string;
  status: RplStatus;
  log: Array<{ at: string; by: string; to: string }>;
  targetUnitIds: string[];
  experiences: Array<{
    id: string;
    employer: string;
    role: string;
    from: string;
    to?: string;
    refereeName: string;
    refereeContact: string;
    refereeConfirmed: boolean;
  }>;
  evidenceIds: string[];
  createdAt: string;
  assessorId?: string;
}

export type AppealStatus =
  | "filed"
  | "acknowledged"
  | "under_review"
  | "upheld"
  | "not_upheld"
  | "withdrawn";
export interface AppealDoc {
  id: string;
  learnerId: string;
  decisionId: string;
  criterionId?: string;
  grounds: Array<{ code: string; statement: string }>;
  informalTried: boolean;
  status: AppealStatus;
  filedAt: string;
  deadline: string;
  events: Array<{ at: string; kind: string; by: string; note?: string }>;
  reviewerId?: string;
  outcomeNote?: string;
  decidedAt?: string;
}

export const APPEAL_GROUNDS = [
  "procedural_irregularity",
  "evidence_overlooked",
  "inconsistent_application",
  "bias_or_conflict",
  "adjustment_not_applied",
  "assessment_conditions",
  "new_evidence_not_previously_available",
] as const;

export const APPEAL_WINDOW_DAYS = 14;
export const TASK_TYPES = [
  "measure_and_mark",
  "cut_and_join",
  "finish_and_inspect",
  "safe_working",
  "tool_care",
] as const;

/**
 * Service calls that only compute a result (they change no record) run with the caller's own id and the roles those rule services
 * list, so a learner's screen can use a rule meant for staff without the learner gaining any permission to change anything.
 */
export const calcActor = (c: Ctx): Actor => ({
  id: c.actor.id,
  roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
});

export const svc = <T = any>(
  c: Ctx,
  code: string,
  input: unknown,
  actor: Actor = c.actor,
): Promise<T> => c.app.rt.call(code, input, actor) as Promise<T>;
export const calc = <T = any>(c: Ctx, code: string, input: unknown): Promise<T> =>
  svc<T>(c, code, input, calcActor(c));

export const nextId = (c: Ctx, prefix: string): string =>
  `${prefix}-${c.app.store.nextSeq(`f4.seq.${prefix}`)}`;

export const need = <T>(v: T | null | undefined, what: string): T => {
  if (v === null || v === undefined) throw notFound(`${what} was not found`);
  return v;
};

export function str(v: unknown, field: string, min = 1, max = 2000): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min) throw invalid(`${field} is needed`);
  if (s.length > max) throw invalid(`${field} is too long`);
  return s;
}
export const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export function dateOf(v: unknown, field: string): string {
  if (!isDate(v)) throw invalid(`${field} must be a date like 2026-03-14`);
  return v;
}
export function num(v: unknown, field: string, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw invalid(`${field} must be between ${min} and ${max}`);
  return n;
}
