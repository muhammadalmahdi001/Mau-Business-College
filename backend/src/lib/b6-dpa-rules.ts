// B6 DPR-035 high-risk processing flags, DPR-036 DPIA scoring and residual risk, DPR-037 approval and review triggers. Pure (no database).
import { DAY } from "./b6-util.js";

export const FACTORS = [
  {
    id: "sensitivity",
    label: "Sensitivity of the data",
    weight: 3,
    hint: "0 ordinary contact data · 3 health, counselling, disability or biometric",
  },
  { id: "scale", label: "Number of people", weight: 2, hint: "0 a few dozen · 3 thousands" },
  {
    id: "vulnerable",
    label: "Vulnerable people",
    weight: 3,
    hint: "Children, people in counselling or with disabilities",
  },
  {
    id: "newTech",
    label: "New technology",
    weight: 2,
    hint: "AI, face recognition, tracking or anything new to the college",
  },
  {
    id: "automated",
    label: "Automated decisions",
    weight: 3,
    hint: "A computer decides, or strongly shapes, something about a person",
  },
  {
    id: "monitoring",
    label: "Systematic monitoring",
    weight: 2,
    hint: "Cameras, location, activity tracking",
  },
  {
    id: "sharing",
    label: "Sharing with others",
    weight: 2,
    hint: "Other organisations or people receive the data",
  },
  {
    id: "crossBorder",
    label: "Leaves the country",
    weight: 2,
    hint: "Stored or processed outside Kenya",
  },
  {
    id: "rights",
    label: "Effect on rights or access",
    weight: 3,
    hint: "Could affect marks, fees, admission, employment or safety",
  },
] as const;
export type Factors = Record<string, number>;
export const MAX_SCORE = FACTORS.reduce((a, f) => a + f.weight * 3, 0);
export const LEVELS = [
  { id: "low", label: "Low", from: 0 },
  { id: "medium", label: "Medium", from: 25 },
  { id: "high", label: "High", from: 50 },
  { id: "very_high", label: "Very high", from: 75 },
] as const;

export const factorProblem = (f: Factors) => {
  for (const x of FACTORS) {
    const v = f[x.id];
    if (!Number.isInteger(v) || v < 0 || v > 3) return `Rate “${x.label}” from 0 to 3.`;
  }
  return null;
};
/** Score out of 100. */
export const scoreOf = (f: Factors) =>
  Math.round((FACTORS.reduce((a, x) => a + x.weight * (f[x.id] ?? 0), 0) / MAX_SCORE) * 100);
export const levelOf = (score: number) => [...LEVELS].reverse().find((l) => score >= l.from)!.id;

/** DPR-035: reasons this processing is high risk and needs a DPIA before it starts. */
export function triggers(
  f: Factors,
  ctx: { special?: boolean; children?: boolean } = {},
): string[] {
  const t: string[] = [];
  if (ctx.special || f.sensitivity >= 2) t.push("Sensitive personal data");
  if (ctx.children || f.vulnerable >= 2) t.push("Children or vulnerable people");
  if (f.automated >= 2) t.push("Automated decisions about people");
  if (f.monitoring >= 2) t.push("Systematic monitoring");
  if (f.newTech >= 2) t.push("New technology");
  if (f.scale >= 3) t.push("Large scale");
  if (f.crossBorder >= 2 && (f.sensitivity >= 1 || f.scale >= 2))
    t.push("Transfer abroad of significant data");
  if (f.rights >= 3) t.push("Decisions that affect rights or access");
  return t;
}
export const requiresDpia = (f: Factors, ctx: { special?: boolean; children?: boolean } = {}) =>
  triggers(f, ctx).length >= 1 && (triggers(f, ctx).length >= 2 || scoreOf(f) >= 40);

export type Mitigation = { text: string; reduces: number; done: boolean };
export const MAX_REDUCTION = 70;
export const mitigationProblem = (m: Mitigation[]) => {
  if (m.some((x) => x.text.trim().length < 8))
    return "Describe each safeguard in at least 8 characters.";
  if (m.some((x) => !Number.isInteger(x.reduces) || x.reduces < 1 || x.reduces > 40))
    return "Each safeguard can lower the risk by 1 to 40 percent.";
  return null;
};
/** Only safeguards that are in place count. The total reduction is capped at 70 percent. */
export function residual(score: number, m: Mitigation[]) {
  const cut = Math.min(
    MAX_REDUCTION,
    m.filter((x) => x.done).reduce((a, x) => a + x.reduces, 0),
  );
  const s = Math.round(score * (1 - cut / 100));
  return {
    score: s,
    level: levelOf(s),
    reductionPct: cut,
    planned: m.filter((x) => !x.done).length,
  };
}
/** Who may approve and what they must record. */
export function approvalProblem(
  level: string,
  role: string,
  note: string,
  ownerId: string,
  actorId: string,
  mitigations: Mitigation[],
): string | null {
  if (ownerId === actorId) return "You cannot approve a DPIA you own.";
  if (level === "very_high" && role !== "PRINCIPAL" && role !== "SUPER_ADMIN")
    return "A very high residual risk can be approved by the Principal only.";
  if (level === "very_high" && note.trim().length < 60)
    return "For a very high residual risk, record why it is acceptable and what the data protection office advised (60 characters or more).";
  if (
    (level === "high" || level === "very_high") &&
    mitigations.some((m) => !m.done) &&
    note.trim().length < 30
  )
    return "Safeguards are still planned. Say how they will be tracked (30 characters or more).";
  return null;
}
export const reviewMonths = (level: string) =>
  level === "very_high" ? 3 : level === "high" ? 6 : 12;
export const nextReview = (from: Date, level: string) =>
  new Date(
    Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth() + reviewMonths(level),
      from.getUTCDate(),
      12,
    ),
  );
/** DPR-037: events that send an approved DPIA back for review. */
export const CHANGES = [
  { id: "new_purpose", label: "A new purpose for the same data" },
  { id: "new_data", label: "More kinds of data are collected" },
  { id: "new_vendor", label: "A new supplier or subprocessor" },
  { id: "new_system", label: "A new or upgraded system" },
  { id: "breach", label: "A breach or serious incident involving it" },
  { id: "complaint", label: "A complaint from a data subject" },
  { id: "law", label: "A change in law or regulator guidance" },
  { id: "scale", label: "Many more people are affected" },
] as const;
export const dueState = (due: Date | null, now: Date) =>
  !due
    ? "none"
    : due.getTime() < now.getTime()
      ? "overdue"
      : due.getTime() - now.getTime() <= 30 * DAY
        ? "due_soon"
        : "ok";
