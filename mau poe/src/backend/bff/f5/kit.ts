import { forbidden, invalid, notFound } from "../../core/service";
import type { Actor } from "../../core/types";
import { C, C2 } from "../../runtime/collections";
import type {
  DecisionDoc,
  EvidenceDoc,
  PersonDoc,
  PortfolioDoc,
  StaffDoc,
} from "../../runtime/domain";
import { clock, isoDay, type Ctx } from "../dash-kit";
import { personasFor, type Persona } from "../personas";

/* ------------------------------------------------------------------------------------------------
 * Batch F5: the feature kit.
 *
 * Every remaining register row is a "feature": a small form that gathers what a person knows, turns it into the
 * input of ONE rule service (using records already in the store wherever it can), runs that service as the signed-in
 * person, and shows the answer in plain words. Each run is written to a history so the same screen can show who did
 * what and when. The rules never live here: they stay in the POE-xxx-nnn services, which also decide who may call them.
 * ---------------------------------------------------------------------------------------------- */

export type Tone = "success" | "warning" | "danger" | "neutral";
export type FieldKind =
  | "text"
  | "longtext"
  | "number"
  | "date"
  | "datetime"
  | "select"
  | "bool"
  | "lines"
  | "rows";
export type Opt = { value: string; label: string; scope?: string };

export interface Field {
  id: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  help?: string;
  placeholder?: string;
  /** Fixed choices, or the name of a list the server fills in for this person (portfolio, evidence, criterion ...). */
  options?: Opt[] | { lookup: string };
  /** Lets a select hold several values. */
  multi?: boolean;
  min?: number;
  max?: number;
  /** For `rows`: the columns of one row. */
  fields?: Field[];
  /** Only show options whose scope equals the value of this other field (for example criteria of the chosen unit). */
  dependsOn?: string;
  /** Initial value shown in the form. */
  initial?: unknown;
}

export type Values = Record<string, any>;

export interface Summary {
  headline: string;
  tone: Tone;
  facts?: Array<[string, string]>;
  lists?: Array<{ title: string; items: string[] }>;
}

export interface Feature {
  code: string;
  screen: string;
  group: string;
  title: string;
  purpose: string;
  personas: Persona[];
  fields: Field[];
  /** Builds the service input from what was typed and from stored records. May throw a plain `invalid(...)`. */
  build: (v: Values, x: X) => unknown | Promise<unknown>;
  /** Plain-language answer. When missing, one is derived from the service output. */
  summarise?: (out: any, v: Values, x: X) => Summary;
  /** Writes a lasting record when the run succeeds (a signed-off plan, a declaration ...). */
  save?: (out: any, v: Values, x: X) => void | Promise<void>;
  /** Which record the history is kept under (for example the portfolio id). */
  subject?: (v: Values) => string | null;
  /** Values for the automated tests; `s` carries ids of the demo records. */
  sample: (s: SampleIds) => Values;
  /** Marks a feature whose run needs data the demo does not hold; tests then expect a plain refusal instead of success. */
  expect?: "ok" | "refuse";
}

export const F5 = { run: "f5.run", rec: "f5.rec" } as const;

export interface RunDoc {
  id: string;
  code: string;
  by: string;
  at: string;
  subject: string | null;
  tone: Tone;
  headline: string;
  values: Values;
}
export interface RecDoc {
  id: string;
  kind: string;
  key: string;
  by: string;
  at: string;
  doc: Record<string, any>;
}

export interface SampleIds {
  portfolio: string;
  learner: string;
  learner2: string;
  evidence: string;
  unit: string;
  unit2: string;
  criteria: string[];
  assessor: string;
  assessor2: string;
  verifier: string;
  trainer: string;
  coordinator: string;
  today: string;
  inDays: (n: number) => string;
}

/** What a feature's `build` can look up. All reads: building an input never changes anything. */
export class X {
  readonly now: Date;
  readonly today: string;
  constructor(readonly c: Ctx) {
    this.now = clock(c);
    this.today = isoDay(this.now);
  }
  get actorId(): string {
    return this.c.actor.id;
  }
  portfolio(id: string): PortfolioDoc {
    const p = this.c.app.store.get<PortfolioDoc>(C.portfolio, id);
    if (!p) throw notFound("That portfolio was not found");
    return p;
  }
  evidence(id: string): EvidenceDoc {
    const e = this.c.app.store.get<EvidenceDoc>(C.evidence, id);
    if (!e) throw notFound("That evidence item was not found");
    return e;
  }
  evidenceOf(portfolioId: string): EvidenceDoc[] {
    return this.c.app.store
      .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === portfolioId)
      .map((r) => r.doc);
  }
  person(id: string): PersonDoc | null {
    return this.c.app.store.get<PersonDoc>(C.person, id) ?? null;
  }
  staff(id: string): StaffDoc | null {
    return this.c.app.store.get<StaffDoc>(C.staff, id) ?? null;
  }
  nameOf(id: string): string {
    return this.person(id)?.name ?? this.staff(id)?.name ?? id;
  }
  units(): Array<{ id: string; code: string; title: string; programmeId?: string }> {
    return this.c.app.store.list<any>(C2.units).map((r) => r.doc);
  }
  unit(id: string) {
    const u = this.units().find((x) => x.id === id);
    if (!u) throw notFound("That unit was not found");
    return u;
  }
  criteria(
    unitId?: string,
  ): Array<{ id: string; unitId: string; code?: string; text: string; mandatory?: boolean }> {
    return this.c.app.store
      .list<any>(C2.criteria, (k) => !unitId || k.unitId === unitId)
      .map((r) => r.doc);
  }
  tasks(unitId?: string): Array<{
    id: string;
    title: string;
    unitId: string;
    criterionIds?: string[];
    kind: string;
    method?: string;
  }> {
    return this.c.app.store
      .list<any>(C2.tasks, (k) => !unitId || k.unitId === unitId)
      .map((r) => r.doc);
  }
  decisions(portfolioId: string): DecisionDoc[] {
    return this.c.app.store
      .list<DecisionDoc>(C.decision, (d) => d.portfolioId === portfolioId)
      .map((r) => r.doc);
  }
  /** Lasting records written by features, newest first. */
  recs(kind: string, pred?: (d: Record<string, any>, r: RecDoc) => boolean): RecDoc[] {
    return this.c.app.store
      .list<RecDoc>(F5.rec, (r) => r.kind === kind && (!pred || pred(r.doc, r)))
      .map((r) => r.doc)
      .sort((a, b) => b.at.localeCompare(a.at));
  }
  rec(kind: string, key: string): RecDoc | null {
    return this.c.app.store.get<RecDoc>(F5.rec, `${kind}:${key}`) ?? null;
  }
  putRec(kind: string, key: string, doc: Record<string, any>): RecDoc {
    const r: RecDoc = {
      id: `${kind}:${key}`,
      kind,
      key,
      by: this.actorId,
      at: this.now.toISOString(),
      doc,
    };
    this.c.app.store.put(F5.rec, r.id, r);
    return r;
  }
  deleteRec(kind: string, key: string): void {
    this.c.app.store.delete(F5.rec, `${kind}:${key}`);
  }
}

/* ------------------------------------------------------------------ field handling */

const isEmpty = (v: unknown): boolean =>
  v === undefined ||
  v === null ||
  (typeof v === "string" && v.trim() === "") ||
  (Array.isArray(v) && v.length === 0);

/** Turns what a form sent into typed values, with one plain sentence per problem. */
export function coerce(
  fields: Field[],
  raw: Values,
  lookups: Record<string, Opt[]>,
  path = "",
): Values {
  const out: Values = {};
  const problems: string[] = [];
  for (const f of fields) {
    const label = `${path}${f.label}`;
    const v = raw?.[f.id];
    if (isEmpty(v) && f.kind !== "bool") {
      if (f.required) problems.push(`${label} is needed`);
      continue;
    }
    try {
      out[f.id] = coerceOne(f, v, lookups, label);
    } catch (e: any) {
      problems.push(e.message);
    }
  }
  if (problems.length)
    throw invalid(
      problems.slice(0, 4).join(". ") +
        (problems.length > 4 ? ` (and ${problems.length - 4} more)` : ""),
    );
  return out;
}

function optionsOf(f: Field, lookups: Record<string, Opt[]>): Opt[] | null {
  if (!f.options) return null;
  return Array.isArray(f.options) ? f.options : (lookups[f.options.lookup] ?? []);
}

function coerceOne(f: Field, v: unknown, lookups: Record<string, Opt[]>, label: string): unknown {
  switch (f.kind) {
    case "text":
    case "longtext": {
      const s = String(v).trim();
      if (f.min && s.length < f.min) throw invalid(`${label} needs at least ${f.min} characters`);
      if (s.length > (f.max ?? (f.kind === "text" ? 300 : 4000)))
        throw invalid(`${label} is too long`);
      return s;
    }
    case "number": {
      const n = Number(v);
      if (!Number.isFinite(n)) throw invalid(`${label} must be a number`);
      if (f.min !== undefined && n < f.min) throw invalid(`${label} must be at least ${f.min}`);
      if (f.max !== undefined && n > f.max) throw invalid(`${label} must be at most ${f.max}`);
      return n;
    }
    case "date": {
      const s = String(v);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))
        throw invalid(`${label} must be a date like 2026-03-14`);
      return s;
    }
    case "datetime": {
      const s = String(v);
      if (Number.isNaN(Date.parse(s))) throw invalid(`${label} must be a date and time`);
      return new Date(s).toISOString();
    }
    case "bool":
      return v === true || v === "true" || v === "on" || v === 1;
    case "lines": {
      const items = (Array.isArray(v) ? v : String(v).split(/\r?\n/))
        .map((s) => String(s).trim())
        .filter(Boolean);
      if (f.required && !items.length) throw invalid(`${label} is needed`);
      return items.slice(0, 200);
    }
    case "select": {
      const opts = optionsOf(f, lookups);
      const list = f.multi
        ? Array.isArray(v)
          ? v.map(String)
          : String(v)
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
        : [String(v)];
      if (opts && Array.isArray(f.options)) {
        const bad = list.filter((x) => !opts.some((o) => o.value === x));
        if (bad.length) throw invalid(`${label} has a choice that is not allowed`);
      }
      return f.multi ? list : list[0];
    }
    case "rows": {
      if (!Array.isArray(v)) throw invalid(`${label} must be a list`);
      if (v.length > 100) throw invalid(`${label} has too many rows`);
      return v.map((row, i) => coerce(f.fields ?? [], row, lookups, `${label}, row ${i + 1}: `));
    }
  }
}

/* ------------------------------------------------------------------ summaries */

const FLAGS: Array<[string, string, string]> = [
  ["valid", "Everything checks out.", "Some things need fixing."],
  ["ok", "Done.", "Not accepted."],
  ["allowed", "This is allowed.", "This is not allowed."],
  ["complete", "Complete.", "Not complete yet."],
  ["authorised", "Authorised.", "Not authorised."],
  ["eligible", "Eligible.", "Not eligible."],
  ["accepted", "Accepted.", "Not accepted."],
  ["compliant", "Meets the rule.", "Does not meet the rule."],
  ["passed", "Passed.", "Did not pass."],
  ["met", "Met.", "Not met."],
];
const LISTS: Array<[string, string]> = [
  ["problems", "To fix"],
  ["reasons", "Reasons"],
  ["warnings", "Warnings"],
  ["missing", "Missing"],
  ["outstanding", "Still to do"],
  ["gaps", "Gaps"],
  ["uncovered", "Not covered"],
  ["failing", "Failing"],
  ["issues", "Issues"],
  ["findings", "Findings"],
];
const pretty = (k: string): string =>
  k
    .replace(/([A-Z])/g, " $1")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/^./, (s) => s.toUpperCase());
const show = (v: unknown): string | null => {
  if (typeof v === "string") return v.length <= 90 ? v : null;
  if (typeof v === "number")
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return null;
};
const asLines = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).slice(0, 12).map((x) =>
    typeof x === "string"
      ? x
      : x && typeof x === "object"
        ? Object.values(x)
            .filter((y) => typeof y === "string" || typeof y === "number")
            .join(" · ")
        : String(x),
  );

/** A summary read straight from the service answer, used whenever a feature does not write its own. */
export function autoSummary(out: any): Summary {
  if (out === null || out === undefined) return { headline: "Done.", tone: "success" };
  if (Array.isArray(out)) {
    return {
      headline: out.length
        ? `${out.length} result${out.length === 1 ? "" : "s"}.`
        : "Nothing to show.",
      tone: "neutral",
      lists: out.length ? [{ title: "Results", items: asLines(out) }] : [],
    };
  }
  if (typeof out !== "object") return { headline: String(out), tone: "neutral" };
  let headline = "Done.";
  let tone: Tone = "success";
  for (const [k, yes, no] of FLAGS) {
    if (typeof out[k] === "boolean") {
      headline = out[k] ? yes : no;
      tone = out[k] ? "success" : "warning";
      break;
    }
  }
  const lists: Summary["lists"] = [];
  for (const [k, title] of LISTS) {
    const items = asLines(out[k]);
    if (items.length) {
      lists.push({ title, items });
      if (tone === "success" && (k === "problems" || k === "missing" || k === "gaps"))
        tone = "warning";
    }
  }
  const facts: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(out)) {
    if (FLAGS.some((f) => f[0] === k) || LISTS.some((l) => l[0] === k)) continue;
    const s = show(v);
    if (s !== null && facts.length < 8) facts.push([pretty(k), s]);
    else if (v && typeof v === "object" && !Array.isArray(v) && facts.length < 8) {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
        const s2 = show(v2);
        if (s2 !== null && facts.length < 8) facts.push([pretty(k2), s2]);
      }
    }
  }
  return { headline, tone, facts, lists };
}

export const sum = (
  headline: string,
  tone: Tone = "success",
  facts?: Array<[string, string]>,
  lists?: Summary["lists"],
): Summary => ({ headline, tone, facts, lists });
export const yesNo = (
  ok: boolean,
  yes: string,
  no: string,
  facts?: Array<[string, string]>,
  lists?: Summary["lists"],
): Summary => ({ headline: ok ? yes : no, tone: ok ? "success" : "warning", facts, lists });

/* ------------------------------------------------------------------ persona gate */

export function requirePersona(c: Ctx, personas: Persona[]): void {
  const mine = personasFor(c.actor);
  if (!personas.some((p) => mine.includes(p))) throw forbidden("this task is for another role");
}

/** The one actor used by compute-only features that a person may run on someone else's behalf. */
export const asCaller = (c: Ctx): Actor => c.actor;
