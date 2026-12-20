import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import { queueNotification } from "../../runtime/domain";
import type { CorrectiveActionDoc, StaffDoc } from "../../runtime/domain";
/**
 * Notifies the people who own unresolved corrective actions, escalating as they age: owner at due date, owner + their supervisor when 7 days late,
 * owner + supervisor + QA when 21 days late. Each level is sent once (tracked on the action), urgent for critical findings, and everything goes through the
 * outbox so delivery is retried and deduplicated by NOT-010 / AUTO-021.
 */
export default defineService<
  { dryRun?: boolean },
  { notified: Array<{ actionId: string; level: number; to: string[] }>; skipped: number }
>(
  {
    code: "POE-NOT-009",
    name: "Notify responsible staff of unresolved corrective actions",
    roles: ["system_admin", "qa_officer", "institution_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now();
    const out: Array<{ actionId: string; level: number; to: string[] }> = [];
    let skipped = 0;
    const staff = new Map(rt.store.list<StaffDoc>(C.staff).map((x) => [x.id, x.doc]));
    const qa = [...staff.values()]
      .filter((s) => s.active && s.roles.includes("qa_officer"))
      .map((s) => s.id);
    for (const { doc: a } of rt.store.list<CorrectiveActionDoc>(
      C.correctiveAction,
      (x) => x.status === "open",
    )) {
      const late = Math.floor((now.getTime() - Date.parse(a.dueAt)) / 86400000);
      if (late < 0) {
        skipped++;
        continue;
      }
      const level = late >= 21 ? 3 : late >= 7 ? 2 : 1;
      if ((a.lastNotifiedLevel ?? 0) >= level) {
        skipped++;
        continue;
      }
      const owner = staff.get(a.ownerId);
      const to = new Set<string>([a.ownerId]);
      if (level >= 2 && owner?.supervisorId) to.add(owner.supervisorId);
      if (level >= 3) qa.forEach((q) => to.add(q));
      if (!i.dryRun) {
        for (const t of to)
          queueNotification(
            rt.store,
            {
              to: t,
              channel: "email",
              template: "corrective_action_overdue",
              vars: {
                action: a.title,
                daysLate: String(late),
                level: String(level),
                dueAt: a.dueAt.slice(0, 10),
              },
              dedupeKey: `ca:${a.id}:L${level}:${t}`,
              sendAfter: now.toISOString(),
              priority: a.severity === "critical" || level === 3 ? "urgent" : "normal",
            },
            now.toISOString(),
          );
        rt.store.put(C.correctiveAction, a.id, {
          ...a,
          lastNotifiedLevel: level,
          lastNotifiedAt: now.toISOString(),
        });
      }
      out.push({ actionId: a.id, level, to: [...to] });
    }
    if (out.length && !i.dryRun)
      rt.audit({
        actor: ctx.actor.id,
        action: "notify.corrective_actions",
        entity: "corrective_action",
        entityId: "batch",
        data: { count: out.length },
      });
    return { notified: out, skipped };
  },
);
