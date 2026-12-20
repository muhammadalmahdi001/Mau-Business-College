import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import { TEMPLATES } from "../auto/POE-AUTO-021";
export interface NotifyConfig {
  events: Record<
    string,
    {
      channels: Array<"email" | "sms" | "inapp">;
      enabled: boolean;
      urgent?: boolean;
      digest?: boolean;
    }
  >;
  quietHours?: { from: string; to: string };
  maxPerUserPerDay: number;
}
/** Notification configuration: validates against the real template list (an event cannot point at a template that does not exist), quiet-hour format and caps; `get` returns what is stored, `set` stores it (needs ADM-020 approval via `approvalId`). */
type In =
  | { op: "validate"; config: NotifyConfig }
  | { op: "get" }
  | { op: "set"; config: NotifyConfig; approvalId: string };
export default defineService<In, any>(
  {
    code: "POE-ADM-012",
    name: "Configure notifications",
    roles: ["institution_admin", "system_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    if (i.op === "get") return { config: rt.store.get(C.config, "notifications") };
    const p: string[] = [];
    const known = new Set(Object.keys(TEMPLATES));
    const c = i.config;
    const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
    for (const [ev, v] of Object.entries(c.events)) {
      if (!known.has(ev)) p.push(`'${ev}' has no message template`);
      if (!v.channels.length && v.enabled) p.push(`${ev}: enabled but no channel`);
    }
    if (c.quietHours && (!hm.test(c.quietHours.from) || !hm.test(c.quietHours.to)))
      p.push("quiet hours must be HH:MM");
    if (!(c.maxPerUserPerDay >= 1 && c.maxPerUserPerDay <= 100)) p.push("daily cap must be 1-100");
    if (i.op === "validate") return { valid: !p.length, problems: p, knownTemplates: [...known] };
    ensure(!p.length, `invalid configuration: ${p.join("; ")}`);
    const ap = rt.store.get<{ status: string; key: string; usedAt?: string }>(
      "admin.approvals",
      i.approvalId,
    );
    ensure(
      !!ap && ap.status === "approved" && ap.key === "notifications" && !ap.usedAt,
      'a valid approved request (POE-ADM-020) for key "notifications" is needed',
    );
    rt.store.transaction((tx) => {
      tx.put(C.config, "notifications", {
        ...c,
        updatedAt: ctx.now().toISOString(),
        updatedBy: ctx.actor.id,
      });
      tx.put("admin.approvals", i.approvalId, { ...ap!, usedAt: ctx.now().toISOString() });
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "config.changed",
      entity: "config",
      entityId: "notifications",
    });
    return { saved: true };
  },
);
