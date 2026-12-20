import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
export interface RetentionRule {
  recordClass: "portfolio" | "evidence" | "decision" | "audit" | "appeal" | "notification";
  years: number;
  startsFrom: "closure" | "last_activity" | "decision" | "creation";
  authority: string;
}
const FLOOR: Record<RetentionRule["recordClass"], number> = {
  portfolio: 0,
  evidence: 0,
  decision: 0,
  audit: 0,
  appeal: 0,
  notification: 0,
};
type In =
  | { op: "get" }
  | { op: "set"; rules: RetentionRule[]; approvalId?: string }
  | {
      op: "resolve";
      recordClass: RetentionRule["recordClass"];
      dates: Partial<Record<RetentionRule["startsFrom"], string>>;
    };
/** Retention schedules: each record class has a period, a start event and the AUTHORITY that requires it (policy/regulation citation — never invented here). A shorter period than the audit/decision period for the same learner cannot be set for evidence (evidence must outlive nothing that depends on it). `resolve` turns dates into the actual retain-until date. */
export default defineService<In, any>(
  {
    code: "POE-STO-015",
    name: "Support retention schedules",
    roles: ["registrar", "institution_admin", "system_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const cur = rt.store.get<{ rules: RetentionRule[] }>(C.config, "retention")?.rules ?? [];
    if (i.op === "get") return { rules: cur };
    if (i.op === "set") {
      const p: string[] = [];
      const seen = new Set<string>();
      for (const r of i.rules) {
        if (seen.has(r.recordClass)) p.push(`duplicate rule for ${r.recordClass}`);
        seen.add(r.recordClass);
        if (!(r.years >= 0 && r.years <= 100)) p.push(`${r.recordClass}: years must be 0-100`);
        if (!r.authority.trim())
          p.push(`${r.recordClass}: name the policy or regulation requiring this period`);
        if (r.years < FLOOR[r.recordClass]) p.push(`${r.recordClass}: below the minimum`);
      }
      const y = (c: string) => i.rules.find((r) => r.recordClass === c)?.years;
      if (
        y("evidence") !== undefined &&
        y("decision") !== undefined &&
        y("evidence")! < y("decision")!
      )
        p.push("evidence cannot be kept for a shorter period than the decisions that rely on it");
      ensure(!p.length, p.join("; "));
      const ap = rt.store.get<{ status: string; key: string; usedAt?: string }>(
        "admin.approvals",
        i.approvalId ?? "",
      );
      ensure(
        (!!ap && ap.status === "approved" && ap.key === "retention" && !ap.usedAt) ||
          (rt.store.count(C.config) === 0 && cur.length === 0),
        "retention changes need an approved request (POE-ADM-020), except the very first setup",
      );
      rt.store.put(C.config, "retention", {
        rules: i.rules,
        updatedAt: ctx.now().toISOString(),
        updatedBy: ctx.actor.id,
      });
      if (ap && !ap.usedAt)
        rt.store.put("admin.approvals", i.approvalId!, { ...ap, usedAt: ctx.now().toISOString() });
      rt.audit({
        actor: ctx.actor.id,
        action: "retention.schedule_changed",
        entity: "config",
        entityId: "retention",
      });
      return { saved: true, rules: i.rules };
    }
    const r = cur.find((x) => x.recordClass === i.recordClass);
    if (!r)
      return {
        configured: false,
        retainUntil: null,
        reason: `no retention rule is configured for ${i.recordClass}`,
      };
    const start = i.dates[r.startsFrom];
    if (!start)
      return {
        configured: true,
        retainUntil: null,
        reason: `the ${r.startsFrom.replace("_", " ")} date is not known yet`,
      };
    const d = new Date(start);
    d.setUTCFullYear(d.getUTCFullYear() + r.years);
    return { configured: true, retainUntil: d.toISOString().slice(0, 10), rule: r };
  },
);
