import { defineService } from "../../core/service";
const MANDATORY = new Set([
  "decision_recorded",
  "deadline_overdue",
  "security_alert",
  "account_security",
]);
export default defineService<
  {
    event: string;
    channel: "email" | "in_app" | "sms";
    preferences: Partial<Record<string, { email?: boolean; in_app?: boolean; sms?: boolean }>>;
    defaults: { email: boolean; in_app: boolean; sms: boolean };
    quietHours?: { from: number; to: number };
    hourLocal: number;
  },
  { send: boolean; reason: string; deferUntilHour?: number }
>(
  { code: "POE-NOT-015", name: "Support notification preferences where permitted", roles: "any" },
  ({ event, channel, preferences, defaults, quietHours, hourLocal }) => {
    const mandatory = MANDATORY.has(event);
    const pref = preferences[event]?.[channel] ?? defaults[channel];
    if (!pref && !mandatory)
      return { send: false, reason: "learner opted out of this notification" };
    if (channel === "in_app")
      return { send: true, reason: mandatory ? "mandatory notice" : "preference allows" };
    const q = quietHours;
    const inQ =
      q &&
      (q.from > q.to
        ? hourLocal >= q.from || hourLocal < q.to
        : hourLocal >= q.from && hourLocal < q.to);
    if (inQ && !mandatory) return { send: false, reason: "quiet hours", deferUntilHour: q!.to };
    return {
      send: true,
      reason: mandatory && !pref ? "mandatory notice overrides opt-out" : "preference allows",
    };
  },
);
