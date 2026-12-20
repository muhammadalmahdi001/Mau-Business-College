import type { ActiveSetting } from "./types";

/* ------------------------------------------------------------------------------------------------
 * Pure functions that turn an approved setting into behaviour. They take the setting's content as an argument and touch no store,
 * so every rule can be tested alone; the stateful callers (verification, exports, review, accommodations, portfolios) load the
 * live version through SettingsService.resolve and pass it here.
 * ---------------------------------------------------------------------------------------------- */

/* ------------------------------------------------------------------ sampling (POE-ADM-009) */

export interface SamplingRule {
  baseRatePct: number;
  minPerAssessor: number;
  newAssessorBoostPct: number;
  maxRatePct: number;
  stratifyBy: string[];
  reproducibleSeed: boolean;
}
export interface SamplingRequest {
  standardPct?: number;
  newAssessorPct?: number;
  minPerAssessor?: number;
}
export interface SamplingParams {
  standardPct: number;
  newAssessorPct: number;
  minPerAssessor: number;
  fromRule: boolean;
  ruleVersionId?: string;
  notes: string[];
}

export const BUILT_IN_SAMPLING = { standardPct: 25, newAssessorPct: 50, minPerAssessor: 1 };

/**
 * Chooses the rates for one sampling run. With no rule in force the old built-in rates apply and a verifier may choose their own.
 * With a rule in force the rule is the floor: a verifier may sample MORE than the rule asks (never less, because a lower rate would
 * quietly weaken the institution's own quality policy) and never more than the rule's ceiling.
 */
export function samplingParams(
  rule: ActiveSetting<SamplingRule> | null,
  req: SamplingRequest = {},
): SamplingParams {
  const asPct = (v: unknown): number | undefined =>
    v === undefined || v === null || v === "" || !Number.isFinite(Number(v))
      ? undefined
      : Number(v);
  const reqStd = asPct(req.standardPct);
  const reqNew = asPct(req.newAssessorPct);
  const reqMin = asPct(req.minPerAssessor);
  if (!rule)
    return {
      standardPct: reqStd ?? BUILT_IN_SAMPLING.standardPct,
      newAssessorPct: reqNew ?? BUILT_IN_SAMPLING.newAssessorPct,
      minPerAssessor: reqMin ?? BUILT_IN_SAMPLING.minPerAssessor,
      fromRule: false,
      notes: [],
    };
  const r = rule.content;
  const notes: string[] = [];
  const ruleNew = Math.min(r.maxRatePct, r.baseRatePct + r.newAssessorBoostPct);
  const clamp = (want: number | undefined, floor: number, label: string): number => {
    if (want === undefined) return floor;
    if (want < floor) {
      notes.push(`${label} raised to ${floor}% because the sampling rule requires at least that`);
      return floor;
    }
    if (want > r.maxRatePct) {
      notes.push(`${label} lowered to ${r.maxRatePct}%, the most the sampling rule allows`);
      return r.maxRatePct;
    }
    return want;
  };
  const min = Math.max(r.minPerAssessor, Math.floor(reqMin ?? 0));
  return {
    standardPct: clamp(reqStd, r.baseRatePct, "Standard rate"),
    newAssessorPct: clamp(reqNew, ruleNew, "New-assessor rate"),
    minPerAssessor: min,
    fromRule: true,
    ruleVersionId: rule.versionId,
    notes,
  };
}

/* ------------------------------------------------------------------ evidence-quality checklist (POE-ADM-016) */

export interface ChecklistItem {
  id: string;
  dimension: "authenticity" | "validity" | "currency" | "sufficiency";
  text: string;
  mandatory: boolean;
  weight: number;
}
export interface Checklist {
  id: string;
  version: number;
  items: ChecklistItem[];
  passMarkPct: number;
}
export type Answer = "yes" | "no" | "na";
export interface ChecklistScore {
  scorePct: number;
  passed: boolean;
  answered: number;
  applicable: number;
  failedMandatory: string[];
  unanswered: string[];
  invalid: string[];
  byDimension: Record<string, { earned: number; possible: number; pct: number | null }>;
  reasons: string[];
}

/**
 * Scores one piece of evidence against the live checklist. Rules, in order:
 * - Every item must be answered, so a half-completed check can never produce a pass.
 * - "Not applicable" is allowed only for items that are not mandatory.
 * - A "no" on any mandatory item fails the evidence whatever the score.
 * - Otherwise the weighted share of applicable items answered "yes" must reach the pass mark.
 */
export function scoreChecklist(list: Checklist, answers: Record<string, unknown>): ChecklistScore {
  const known = new Set(list.items.map((i) => i.id));
  const invalid: string[] = [];
  const failedMandatory: string[] = [];
  const unanswered: string[] = [];
  for (const k of Object.keys(answers ?? {}))
    if (!known.has(k)) invalid.push(`${k}: not an item on this checklist`);
  let earned = 0;
  let possible = 0;
  let answered = 0;
  let applicable = 0;
  const dims: ChecklistScore["byDimension"] = {};
  for (const i of list.items) {
    const a = (answers ?? {})[i.id];
    const d = (dims[i.dimension] ??= { earned: 0, possible: 0, pct: null });
    if (a === undefined || a === null || a === "") {
      unanswered.push(i.id);
      continue;
    }
    if (a !== "yes" && a !== "no" && a !== "na") {
      invalid.push(`${i.id}: answer must be yes, no or na`);
      continue;
    }
    answered++;
    if (a === "na") {
      if (i.mandatory)
        invalid.push(`${i.id}: a mandatory question cannot be marked not applicable`);
      continue;
    }
    applicable++;
    possible += i.weight;
    d.possible += i.weight;
    if (a === "yes") {
      earned += i.weight;
      d.earned += i.weight;
    } else if (i.mandatory) failedMandatory.push(i.id);
  }
  for (const d of Object.values(dims))
    d.pct = d.possible ? Math.round((d.earned / d.possible) * 1000) / 10 : null;
  const scorePct = possible ? Math.round((earned / possible) * 1000) / 10 : 0;
  const reasons: string[] = [];
  if (unanswered.length)
    reasons.push(`${unanswered.length} question${unanswered.length === 1 ? "" : "s"} not answered`);
  if (invalid.length) reasons.push(...invalid);
  if (failedMandatory.length)
    reasons.push(
      `mandatory question${failedMandatory.length === 1 ? "" : "s"} answered no: ${failedMandatory.join(", ")}`,
    );
  if (!possible) reasons.push("nothing was marked applicable");
  else if (scorePct < list.passMarkPct)
    reasons.push(`score ${scorePct}% is below the pass mark of ${list.passMarkPct}%`);
  return {
    scorePct,
    passed: !reasons.length,
    answered,
    applicable,
    failedMandatory,
    unanswered,
    invalid,
    byDimension: dims,
    reasons,
  };
}

/* ------------------------------------------------------------------ accommodations (POE-ACC-010) */

export interface AccommodationOption {
  key: string;
  label: string;
  kind:
    | "extra_time"
    | "alternative_format"
    | "assistive_technology"
    | "scribe"
    | "rest_breaks"
    | "language_support";
  requiresApproval: boolean;
  alteresStandard: boolean;
  defaultExtraTimePct?: number;
  maxExtraTimePct?: number;
}
export interface AccommodationGrant {
  id: string;
  portfolioId: string;
  learnerId: string;
  optionKey: string;
  kind: AccommodationOption["kind"];
  extraTimePct?: number;
  approvedBy: string;
  approvedAt: string;
  revokedAt?: string;
  settingVersionId: string;
}

/** The extra-time percentage to grant: the request if it is within the option's limit, else the option's default. Throws a plain sentence when the request is not allowed. */
export function resolveExtraTimePct(
  option: AccommodationOption,
  requested?: number,
): number | undefined {
  if (option.kind !== "extra_time") return undefined;
  const max = option.maxExtraTimePct ?? 0;
  const def = option.defaultExtraTimePct ?? max;
  if (requested === undefined || requested === null || Number.isNaN(requested)) return def;
  if (requested <= 0) throw new Error("extra time must be more than 0%");
  if (requested > max) throw new Error(`this accommodation allows at most ${max}% extra time`);
  return requested;
}

/**
 * The due date after accommodations. Extra time is a share of the time the learner was given (start to due date), and when several
 * extra-time grants exist the largest applies: they describe the same need, so they are not added together.
 */
export function effectiveDueAt(
  startIso: string,
  dueIso: string,
  grants: Array<Pick<AccommodationGrant, "kind" | "extraTimePct" | "revokedAt">>,
): { dueAt: string; extraDays: number; extraTimePct: number } {
  const pct = Math.max(
    0,
    ...grants
      .filter((g) => g.kind === "extra_time" && !g.revokedAt)
      .map((g) => g.extraTimePct ?? 0),
  );
  const start = Date.parse(startIso);
  const due = Date.parse(dueIso);
  if (!pct || Number.isNaN(start) || Number.isNaN(due) || due <= start)
    return { dueAt: dueIso, extraDays: 0, extraTimePct: 0 };
  const extraMs = Math.round(((due - start) * pct) / 100);
  return {
    dueAt: new Date(due + extraMs).toISOString(),
    extraDays: Math.round((extraMs / 86_400_000) * 10) / 10,
    extraTimePct: pct,
  };
}

/* ------------------------------------------------------------------ export templates (POE-ADM-011) */

export interface ExportTemplate {
  id: string;
  name: string;
  format: "zip" | "pdf" | "json";
  include: string[];
  redact: Array<"learner_contact" | "assessor_names" | "internal_comments">;
  maxTotalMb: number;
  watermark?: string;
  recipientKind: string;
}

const CONTACT_FIELDS = ["email", "phone", "learnerEmail", "learnerPhone", "address"];
const ASSESSOR_FIELDS = [
  "assessorId",
  "assessorName",
  "decidedBy",
  "decidedByName",
  "reviewerId",
  "by",
];
const COMMENT_FIELDS = [
  "internalNote",
  "internalComment",
  "internalComments",
  "privateNote",
  "rationaleInternal",
];

/** Returns a copy with the fields the template hides removed or masked. Assessor identities are replaced by a stable pseudonym, so a verifier can still see that two decisions came from the same assessor without learning who it was. */
export function redactRecord<T extends Record<string, any>>(
  rec: T,
  redact: ExportTemplate["redact"],
  pseudonym: (id: string) => string,
): Partial<T> {
  const out: Record<string, any> = Array.isArray(rec) ? [] : {};
  for (const [k, v] of Object.entries(rec)) {
    if (redact.includes("learner_contact") && CONTACT_FIELDS.includes(k)) continue;
    if (redact.includes("internal_comments") && COMMENT_FIELDS.includes(k)) continue;
    if (redact.includes("assessor_names") && ASSESSOR_FIELDS.includes(k)) {
      out[k] = typeof v === "string" ? pseudonym(v) : v;
      continue;
    }
    out[k] = v && typeof v === "object" ? redactRecord(v, redact, pseudonym) : v;
  }
  return out as Partial<T>;
}
