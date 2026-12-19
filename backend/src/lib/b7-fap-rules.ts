// B7 TVC-033 finance-based LMS access policy: which rule applies to a learner's request, and what it decides. Pure (no database).
import { DAY } from "./b6-util.js";

export const ACTIVITIES = [
  { id: "view_content", label: "Read lessons and files" },
  { id: "submit_work", label: "Hand in assignments" },
  { id: "take_quiz", label: "Take quizzes and tests" },
  { id: "join_live", label: "Join live classes" },
  { id: "download", label: "Download materials" },
  { id: "forum", label: "Use forums" },
] as const;
export const ACTIONS = [
  { id: "block", label: "Block" },
  { id: "read_only", label: "Read only (no submissions or quizzes)" },
  { id: "warn", label: "Allow, with a reminder" },
] as const;
export const SCOPES = [
  { id: "institution", label: "Whole college" },
  { id: "programme", label: "One programme" },
  { id: "course", label: "One course" },
] as const;
const SPECIFICITY: Record<string, number> = { institution: 0, programme: 1, course: 2 };
const READ_ONLY_BLOCKS = new Set(["submit_work", "take_quiz", "join_live", "forum"]);

export type Policy = {
  id: string;
  name: string;
  scope: string;
  scopeRef: string | null;
  activities: string[];
  minPaidPercent: number;
  graceDays: number;
  allowPlan: boolean;
  allowSponsored: boolean;
  action: string;
  priority: number;
  status: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
};
export type Facts = {
  courseId: string | null;
  programmeId: string | null;
  activity: string;
  now: Date;
  invoices: { amountDue: number; amountPaid: number; dueDate: Date }[];
  sponsoredAmount: number;
  hasPlanInGoodStanding: boolean;
  hasHold: boolean;
  exempt: boolean;
};
export type Decision = {
  outcome: "allow" | "warn" | "read_only" | "block";
  policyId: string | null;
  reason: string;
  paidPercent: number | null;
};

export function applies(p: Policy, f: Facts): boolean {
  if (p.status !== "active") return false;
  if (f.now < p.effectiveFrom || (p.effectiveTo && f.now > p.effectiveTo)) return false;
  if (p.scope === "programme" && p.scopeRef !== f.programmeId) return false;
  if (p.scope === "course" && p.scopeRef !== f.courseId) return false;
  return p.activities.length === 0 || p.activities.includes(f.activity);
}
/** Most specific scope first, then higher priority, then the stricter action. */
export function choose(policies: Policy[], f: Facts): Policy | null {
  const rank = { block: 2, read_only: 1, warn: 0 } as Record<string, number>;
  const list = policies.filter((p) => applies(p, f));
  list.sort(
    (a, b) =>
      SPECIFICITY[b.scope] - SPECIFICITY[a.scope] ||
      b.priority - a.priority ||
      (rank[b.action] ?? 0) - (rank[a.action] ?? 0),
  );
  return list[0] ?? null;
}
/** Percent of fees that have fallen due and are paid, counting sponsor money as paid. Not-yet-due invoices are ignored. */
export function paidPercent(
  f: Pick<Facts, "invoices" | "sponsoredAmount" | "now">,
  graceDays: number,
): number | null {
  const due = f.invoices.filter((i) => i.dueDate.getTime() + graceDays * DAY <= f.now.getTime());
  const owed = due.reduce((a, i) => a + i.amountDue, 0);
  if (owed <= 0) return null;
  const paid = due.reduce((a, i) => a + Math.min(i.amountPaid, i.amountDue), 0) + f.sponsoredAmount;
  return Math.min(100, Math.round((paid / owed) * 1000) / 10);
}
export function decide(policies: Policy[], f: Facts): Decision {
  if (f.exempt)
    return {
      outcome: "allow",
      policyId: null,
      reason: "This learner is exempt from finance-based access limits.",
      paidPercent: null,
    };
  const p = choose(policies, f);
  if (!p)
    return {
      outcome: "allow",
      policyId: null,
      reason: "No access policy applies.",
      paidPercent: null,
    };
  const pct = paidPercent(f, p.graceDays);
  if (pct === null)
    return {
      outcome: "allow",
      policyId: p.id,
      reason: "No fees have fallen due yet.",
      paidPercent: null,
    };
  if (pct >= p.minPaidPercent)
    return {
      outcome: "allow",
      policyId: p.id,
      reason: `${pct}% of fees due are paid (policy needs ${p.minPaidPercent}%).`,
      paidPercent: pct,
    };
  if (p.allowPlan && f.hasPlanInGoodStanding)
    return {
      outcome: "allow",
      policyId: p.id,
      reason: "The learner is on an instalment plan that is up to date.",
      paidPercent: pct,
    };
  if (p.allowSponsored && f.sponsoredAmount > 0 && pct >= Math.max(0, p.minPaidPercent - 25))
    return {
      outcome: "allow",
      policyId: p.id,
      reason: "A sponsor is paying part of the fees.",
      paidPercent: pct,
    };
  const reason = `Only ${pct}% of fees due are paid; ${p.minPaidPercent}% is needed${f.hasHold ? " and a finance hold is in place" : ""}.`;
  if (p.action === "warn") return { outcome: "warn", policyId: p.id, reason, paidPercent: pct };
  if (p.action === "read_only")
    return READ_ONLY_BLOCKS.has(f.activity)
      ? { outcome: "read_only", policyId: p.id, reason, paidPercent: pct }
      : {
          outcome: "allow",
          policyId: p.id,
          reason: "Reading is still allowed under this policy.",
          paidPercent: pct,
        };
  return { outcome: "block", policyId: p.id, reason, paidPercent: pct };
}
export function policyProblem(i: {
  name: string;
  scope: string;
  scopeRef: string | null;
  activities: string[];
  minPaidPercent: number;
  graceDays: number;
  action: string;
  priority: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}): string | null {
  if (i.name.trim().length < 5) return "Name the policy (5 characters or more).";
  if (!SCOPES.some((s) => s.id === i.scope)) return "Choose what the policy covers.";
  if (i.scope !== "institution" && !i.scopeRef) return "Choose the programme or course.";
  if (!ACTIONS.some((a) => a.id === i.action))
    return "Choose what happens when the rule is not met.";
  if (i.activities.some((a) => !ACTIVITIES.some((x) => x.id === a)))
    return "Choose activities from the list.";
  if (!Number.isInteger(i.minPaidPercent) || i.minPaidPercent < 1 || i.minPaidPercent > 100)
    return "The required share paid must be 1 to 100.";
  if (!Number.isInteger(i.graceDays) || i.graceDays < 0 || i.graceDays > 60)
    return "Grace days run from 0 to 60.";
  if (!Number.isInteger(i.priority) || i.priority < 0 || i.priority > 100)
    return "Priority runs from 0 to 100.";
  if (i.effectiveTo && i.effectiveTo <= i.effectiveFrom)
    return "The end date must be after the start date.";
  if (i.action === "block" && i.activities.length === 0)
    return "Blocking everything is too broad. Choose the activities to block, or use read only.";
  if (i.action === "block" && i.activities.includes("view_content") && i.minPaidPercent > 50)
    return "Blocking all content access above 50% paid needs a lower threshold; learners must be able to catch up.";
  return null;
}
export function approveProblem(createdById: string, approverId: string) {
  return createdById === approverId
    ? "A policy must be approved by someone other than its author."
    : null;
}
/** Two active policies at the same scope, same target and overlapping activities with equal priority make results order-dependent. */
export function conflicts(a: Policy, others: Policy[]): Policy[] {
  return others.filter(
    (o) =>
      o.id !== a.id &&
      o.status === "active" &&
      o.scope === a.scope &&
      o.scopeRef === a.scopeRef &&
      o.priority === a.priority &&
      (a.activities.length === 0 ||
        o.activities.length === 0 ||
        a.activities.some((x) => o.activities.includes(x))) &&
      a.effectiveFrom <= (o.effectiveTo ?? new Date(8.64e15)) &&
      o.effectiveFrom <= (a.effectiveTo ?? new Date(8.64e15)),
  );
}
