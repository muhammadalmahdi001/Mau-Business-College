import type { Change, ChecklistItem, SettingKind, SettingStatus } from "./models";

/* Pure helpers behind the F8 screens. They hold the rules a form needs before it talks to the server (the server checks everything again). */

export const STATUS_TONE: Record<
  SettingStatus,
  "accepted" | "submitted" | "draft" | "returned" | "neutral" | "info"
> = {
  draft: "draft",
  submitted: "submitted",
  approved: "info",
  active: "accepted",
  superseded: "neutral",
  rejected: "returned",
  withdrawn: "neutral",
};

/** Where a person goes next with a version, from its state and their rights. */
export function nextSteps(
  status: SettingStatus,
  caps: { canEdit?: boolean; canSubmit?: boolean; canApprove?: boolean; canWithdraw?: boolean },
): Array<"save" | "check" | "submit" | "approve" | "reject" | "withdraw"> {
  const out: Array<"save" | "check" | "submit" | "approve" | "reject" | "withdraw"> = [];
  if (status === "draft" && caps.canEdit) out.push("save", "check");
  if (status === "draft" && caps.canSubmit) out.push("submit");
  if (status === "submitted" && caps.canApprove) out.push("approve", "reject");
  if ((status === "submitted" || status === "draft") && caps.canWithdraw) out.push("withdraw");
  return out;
}

/** The datetime-local value for "now plus n days at 08:00", used as the suggested go-live date. */
export function defaultEffective(now: Date, days = 0): string {
  const d = new Date(now.getTime() + days * 86_400_000);
  d.setHours(8, 0, 0, 0);
  return toLocalInput(d);
}
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** An empty box means "as soon as approved"; otherwise a valid ISO instant, or null when the text is not a date. */
export function effectiveToIso(local: string): string | undefined | null {
  if (!local.trim()) return undefined;
  const t = new Date(local);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

/* ------------------------------------------------------------------ editing lists inside a setting */

let counter = 0;
export const freshId = (prefix: string, taken: string[]): string => {
  let id: string;
  do {
    id = `${prefix}-${++counter}`;
  } while (taken.includes(id));
  return id;
};

export function addChecklistItem(
  items: ChecklistItem[],
  dimension: ChecklistItem["dimension"] = "validity",
): ChecklistItem[] {
  return [
    ...items,
    {
      id: freshId(
        dimension.slice(0, 3),
        items.map((i) => i.id),
      ),
      dimension,
      text: "",
      mandatory: false,
      weight: 1,
    },
  ];
}
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const c = list.slice();
  const [x] = c.splice(from, 1);
  c.splice(to, 0, x);
  return c;
}
export const removeAt = <T>(list: T[], i: number): T[] => list.filter((_, k) => k !== i);
export const replaceAt = <T>(list: T[], i: number, v: T): T[] =>
  list.map((x, k) => (k === i ? v : x));

/** A one-line problem for a form field before the server is asked, or '' when it looks fine. */
export function localProblems(kind: SettingKind, c: Record<string, any>): string[] {
  const p: string[] = [];
  if (kind === "sampling_rule") {
    for (const k of ["baseRatePct", "newAssessorBoostPct", "maxRatePct"]) {
      const v = Number(c[k]);
      if (!Number.isFinite(v) || v < 0 || v > 100) p.push(`${k}`);
    }
    if (Number(c.baseRatePct) > Number(c.maxRatePct)) p.push("baseAboveMax");
  }
  if (kind === "evidence_checklist") {
    const items = (c.items ?? []) as ChecklistItem[];
    if (!items.length) p.push("noItems");
    if (items.some((i) => !String(i.text).trim())) p.push("emptyText");
    if (new Set(items.map((i) => i.id)).size !== items.length) p.push("duplicateIds");
    if (!(Number(c.passMarkPct) > 0 && Number(c.passMarkPct) <= 100)) p.push("passMark");
  }
  if (kind === "accommodations") {
    const o = (c.options ?? []) as Array<{
      key: string;
      label: string;
      alteresStandard: boolean;
      maxExtraTimePct?: number;
      defaultExtraTimePct?: number;
      kind: string;
    }>;
    if (!o.length) p.push("noOptions");
    if (o.some((x) => x.alteresStandard)) p.push("alteresStandard");
    if (new Set(o.map((x) => x.key)).size !== o.length) p.push("duplicateKeys");
    if (
      o.some(
        (x) => x.kind === "extra_time" && Number(x.defaultExtraTimePct) > Number(x.maxExtraTimePct),
      )
    )
      p.push("defaultAboveMax");
  }
  if (kind === "export_template") {
    if (!(c.include ?? []).length) p.push("noParts");
    if (!(c.include ?? []).includes("manifest")) p.push("noManifest");
  }
  if (kind === "portfolio_template") {
    const s = (c.sections ?? []) as Array<{ id: string; title: string }>;
    if (!s.length) p.push("noSections");
    if (s.some((x) => !String(x.title).trim())) p.push("emptyText");
    if (new Set(s.map((x) => x.id)).size !== s.length) p.push("duplicateIds");
  }
  return p;
}

/* ------------------------------------------------------------------ describing a change */

/** Readable value for the compare table. */
export function showValue(v: unknown): string {
  if (v === undefined) return "—";
  if (v === null) return "null";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = JSON.stringify(v);
  return s.length > 120 ? s.slice(0, 117) + "…" : s;
}
export function groupChanges(changes: Change[]): {
  added: Change[];
  removed: Change[];
  changed: Change[];
} {
  return {
    added: changes.filter((c) => c.type === "added"),
    removed: changes.filter((c) => c.type === "removed"),
    changed: changes.filter((c) => c.type === "changed"),
  };
}

/** "in 3 days" / "today" for a go-live date. */
export function whenLive(
  iso: string | null | undefined,
  now: Date,
): { state: "now" | "later" | "none"; days: number } {
  if (!iso) return { state: "none", days: 0 };
  const diff = Date.parse(iso) - now.getTime();
  if (diff <= 60_000) return { state: "now", days: 0 };
  return { state: "later", days: Math.ceil(diff / 86_400_000) };
}

/** The unanswered questions on a quality check, and whether saving is allowed yet. */
export function checkProgress(
  items: ChecklistItem[],
  answers: Record<string, string>,
  notes: Record<string, string>,
): { answered: number; total: number; missingNotes: string[]; canSave: boolean } {
  const answered = items.filter(
    (i) => answers[i.id] === "yes" || answers[i.id] === "no" || answers[i.id] === "na",
  ).length;
  const missingNotes = items
    .filter((i) => answers[i.id] === "no" && !String(notes[i.id] ?? "").trim())
    .map((i) => i.id);
  const naOnMandatory = items.some((i) => i.mandatory && answers[i.id] === "na");
  return {
    answered,
    total: items.length,
    missingNotes,
    canSave: answered === items.length && !missingNotes.length && !naOnMandatory,
  };
}
export function liveScore(
  items: ChecklistItem[],
  answers: Record<string, string>,
  passMark: number,
): { pct: number | null; wouldPass: boolean | null } {
  let earned = 0;
  let possible = 0;
  let failedMandatory = false;
  for (const i of items) {
    const a = answers[i.id];
    if (a !== "yes" && a !== "no") continue;
    possible += i.weight;
    if (a === "yes") earned += i.weight;
    else if (i.mandatory) failedMandatory = true;
  }
  if (!possible) return { pct: null, wouldPass: null };
  const pct = Math.round((earned / possible) * 1000) / 10;
  return { pct, wouldPass: !failedMandatory && pct >= passMark };
}
