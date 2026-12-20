import { defineService, ensure } from "../../core/service";
import { topicMatches } from "../../core/topics";

/** Condition language for automation rules. Paths read from `{ event: { type, actor, entity, data } }`. */
export type Cond =
  | { all: Cond[] }
  | { any: Cond[] }
  | { not: Cond }
  | {
      path: string;
      op:
        | "eq"
        | "ne"
        | "in"
        | "nin"
        | "gt"
        | "gte"
        | "lt"
        | "lte"
        | "exists"
        | "matches"
        | "contains"
        | "startsWith";
      value?: unknown;
    };
export interface RuleIn {
  id: string;
  description?: string;
  on: string;
  enabled: boolean;
  when?: Cond | unknown;
  actions: Array<{ service: string; input: unknown; priority?: number; delaySec?: number }>;
}
export interface EventIn {
  seq?: number;
  type: string;
  actor?: string;
  entity?: unknown;
  data?: unknown;
  at?: string;
}
export interface Match {
  ruleId: string;
  actions: Array<{ service: string; input: unknown; priority?: number; delaySec?: number }>;
}

const SERVICE_CODE = /^POE-[A-Z]+-\d{3}$/;
class Unresolved extends Error {}

export function readPath(root: unknown, path: string): unknown {
  let cur: any = root;
  for (const seg of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    if (seg === "__proto__" || seg === "constructor" || seg === "prototype") return undefined;
    cur = cur[seg];
  }
  return cur;
}

/** Patterns come from stored configuration, so reject shapes that can backtrack catastrophically before compiling them. */
export function safeRegex(src: string): RegExp {
  ensure(src.length <= 120, "pattern too long");
  ensure(
    !/(\([^)]*[+*][^)]*\))[+*{]/.test(src) && !/\\\d/.test(src),
    "pattern may backtrack catastrophically",
  );
  return new RegExp(src);
}

export function evalCond(c: any, root: unknown): boolean {
  if (c === undefined || c === null) return true;
  if ("all" in c) return (c.all as Cond[]).every((x) => evalCond(x, root));
  if ("any" in c) return (c.any as Cond[]).some((x) => evalCond(x, root));
  if ("not" in c) return !evalCond(c.not, root);
  const v = readPath(root, c.path);
  const w = c.value;
  switch (c.op) {
    case "exists":
      return v !== undefined && v !== null;
    case "eq":
      return JSON.stringify(v) === JSON.stringify(w);
    case "ne":
      return JSON.stringify(v) !== JSON.stringify(w);
    case "in":
      return Array.isArray(w) && w.some((x) => JSON.stringify(x) === JSON.stringify(v));
    case "nin":
      return Array.isArray(w) && !w.some((x) => JSON.stringify(x) === JSON.stringify(v));
    case "gt":
      return typeof v === "number" && typeof w === "number" && v > w;
    case "gte":
      return typeof v === "number" && typeof w === "number" && v >= w;
    case "lt":
      return typeof v === "number" && typeof w === "number" && v < w;
    case "lte":
      return typeof v === "number" && typeof w === "number" && v <= w;
    case "contains":
      return Array.isArray(v)
        ? v.includes(w)
        : typeof v === "string" && typeof w === "string" && v.includes(w);
    case "startsWith":
      return typeof v === "string" && typeof w === "string" && v.startsWith(w);
    case "matches":
      return typeof v === "string" && typeof w === "string" && safeRegex(w).test(v);
    default:
      throw new Error(`unknown operator ${String(c.op)}`);
  }
}

/** Expands `{ $: 'event.data.x' }` bindings and `{ $concat: [...] }`; a binding that resolves to nothing is an error, never a silent undefined. */
export function expand(t: any, root: unknown): unknown {
  if (Array.isArray(t)) return t.map((x) => expand(x, root));
  if (t && typeof t === "object") {
    if (typeof t.$ === "string") {
      const v = readPath(root, t.$);
      if (v === undefined) throw new Unresolved(`binding '${t.$}' has no value`);
      return v;
    }
    if (Array.isArray(t.$concat))
      return t.$concat.map((p: unknown) => String(expand(p, root))).join("");
    return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, expand(v, root)]));
  }
  return t;
}

export default defineService<
  { rules: RuleIn[]; event: EventIn; maxActionsPerEvent?: number },
  { evaluated: number; matches: Match[]; skipped: Array<{ ruleId: string; reason: string }> }
>(
  {
    code: "POE-AUTO-001",
    name: "Evaluate automation rules against an event",
    roles: ["system_admin", "institution_admin", "qa_officer"],
  },
  ({ rules, event, maxActionsPerEvent = 20 }) => {
    const root = {
      event: {
        type: event.type,
        actor: event.actor,
        entity: event.entity,
        data: event.data,
        seq: event.seq,
      },
    };
    const matches: Match[] = [];
    const skipped: Array<{ ruleId: string; reason: string }> = [];
    let evaluated = 0;
    let total = 0;
    for (const r of rules) {
      if (!r.enabled) {
        skipped.push({ ruleId: r.id, reason: "disabled" });
        continue;
      }
      if (!topicMatches(r.on, event.type)) continue;
      evaluated++;
      try {
        for (const a of r.actions)
          ensure(
            SERVICE_CODE.test(a.service),
            `action service '${a.service}' is not a feature code`,
          );
        if (!evalCond(r.when, root)) {
          skipped.push({ ruleId: r.id, reason: "condition false" });
          continue;
        }
        const actions = r.actions.map((a) => ({
          service: a.service,
          input: expand(a.input, root),
          priority: a.priority,
          delaySec: a.delaySec,
        }));
        if (total + actions.length > maxActionsPerEvent) {
          skipped.push({
            ruleId: r.id,
            reason: `action budget of ${maxActionsPerEvent} per event exceeded`,
          });
          continue;
        }
        total += actions.length;
        matches.push({ ruleId: r.id, actions });
      } catch (e: any) {
        skipped.push({
          ruleId: r.id,
          reason:
            e instanceof Unresolved ||
            e?.name === "PoeError" ||
            /pattern|operator/.test(String(e?.message))
              ? e.message
              : "rule could not be evaluated",
        });
      }
    }
    return { evaluated, matches, skipped };
  },
);
