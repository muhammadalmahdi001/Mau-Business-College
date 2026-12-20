import { defineService, ensure, needRt } from "../../core/service";
import { callIntegration, loadIntegration } from "../../runtime/integration";
type In =
  | { op: "status" }
  | { op: "test"; to: string; channel?: "email" | "sms" }
  | { op: "queue_health" };
/** Notification-service integration status and test. The actual delivery path is the runtime notifier (host-notifier.ts), selected automatically when integration 'notifications' is configured: AUTO-021 renders messages, the notifier posts them with an idempotency key, failures retry with backoff. This service shows whether that path is live, sends a clearly-labelled test message through it, and reports the outbox backlog. Exercised only against a mock notification API. */
export default defineService<In, any>(
  {
    code: "POE-INT-007",
    name: "Integrate with the existing notification service",
    roles: ["system_admin", "institution_admin"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const cfg = rt.store.get<{ enabled: boolean; baseUrl: string; documentedBy?: string }>(
      "admin.config",
      "integration:notifications",
    );
    if (i.op === "queue_health") {
      const o = rt.store
        .list<{
          status: string;
          priority: string;
          createdAt: string;
          attempts: number;
        }>("notify.outbox")
        .map((x) => x.doc);
      const pend = o.filter((x) => x.status === "pending");
      return {
        pending: pend.length,
        urgentPending: pend.filter((x) => x.priority === "urgent").length,
        failed: o.filter((x) => x.status === "failed").length,
        oldestPendingAgeMin: pend.length
          ? Math.round(
              (ctx.now().getTime() - Math.min(...pend.map((x) => Date.parse(x.createdAt)))) / 60000,
            )
          : null,
        retried: o.filter((x) => x.attempts > 1).length,
      };
    }
    if (i.op === "status")
      return {
        mode: cfg?.enabled ? "host_service" : "log_file",
        configured: !!cfg,
        enabled: !!cfg?.enabled,
        baseUrl: cfg?.baseUrl ?? null,
        documentedBy: cfg?.documentedBy ?? null,
        note: cfg?.enabled
          ? undefined
          : "No host notification service is configured; messages are written to notifications.log and NOT delivered.",
      };
    loadIntegration(rt, "notifications");
    ensure(
      /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(i.to) || /^\+?\d{9,15}$/.test(i.to),
      "give an email address or phone number",
    );
    const ch = i.channel ?? (i.to.includes("@") ? "email" : "sms");
    const key = `test:${ctx.now().getTime()}`;
    const r = await callIntegration(rt, "notifications", {
      method: "POST",
      path: "messages",
      idempotencyKey: key,
      body: {
        channel: ch,
        to: i.to,
        subject: "[TEST] PoE subsystem notification check",
        body: "This is a test message from the Portfolio of Evidence subsystem. No action is needed.",
        idempotencyKey: key,
      },
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "integration.notification_test",
      entity: "integration",
      entityId: "notifications",
      data: { ok: r.ok, status: r.status },
    });
    return { ok: r.ok, status: r.status, ms: r.ms, error: r.error };
  },
);
