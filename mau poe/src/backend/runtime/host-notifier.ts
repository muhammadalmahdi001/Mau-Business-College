import { appendFileSync } from "node:fs";
import { join } from "node:path";
import type { Notifier, Runtime } from "./types";
import { callIntegration } from "./integration";
import { smsSend, smtpSend, type Providers } from "./providers";
/** Sends through the host portal's notification service when integration 'notifications' is configured and enabled; otherwise appends to <dataDir>/notifications.log (so a standalone install still produces an inspectable record). A failed host call throws, and the dispatcher (AUTO-021) retries with backoff and dead-letters. */
export function makeNotifier(
  getRt: () => Runtime,
  dataDir: string | null,
  providers: Providers = {},
): Notifier {
  return {
    async send(m) {
      const rt = getRt();
      const cfg = rt.store.get<{ enabled: boolean }>("admin.config", "integration:notifications");
      if (cfg?.enabled) {
        const r = await callIntegration<{ id?: string }>(rt, "notifications", {
          method: "POST",
          path: "messages",
          body: {
            channel: m.channel,
            to: m.to,
            subject: m.subject,
            body: m.body,
            idempotencyKey: m.dedupeKey,
          },
          idempotencyKey: m.dedupeKey,
        });
        if (!r.ok)
          throw new Error(
            `host notification service: ${r.error ?? r.status}${r.retryAfterSec ? ` (retry after ${r.retryAfterSec}s)` : ""}`,
          );
        return { ref: r.body?.id ? `host:${r.body.id}` : `host:${m.dedupeKey}` };
      }
      // No host service: deliver directly when a provider is configured for the channel (a failure throws, so the outbox retries).
      if (m.channel === "email" && providers.smtp)
        return smtpSend(providers.smtp, {
          to: m.to,
          subject: m.subject,
          body: m.body,
          id: m.dedupeKey.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 60) || undefined,
        });
      if (m.channel === "sms" && providers.sms)
        return smsSend(providers.sms, { to: m.to, body: m.body });
      if (dataDir)
        appendFileSync(
          join(dataDir, "notifications.log"),
          JSON.stringify({ at: rt.clock().toISOString(), ...m }) + "\n",
        );
      return { ref: `log:${m.dedupeKey}` };
    },
  };
}
