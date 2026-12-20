import { defineService } from "../../core/service";
export interface Breaker {
  state: "closed" | "open" | "half_open";
  failures: number;
  openedAt?: string;
}
/** Circuit breaker so VBL outages degrade gracefully and are recorded instead of blocking portfolio work. */
export default defineService<
  {
    breaker: Breaker;
    event: "success" | "failure" | "probe";
    threshold?: number;
    cooldownSec?: number;
  },
  { breaker: Breaker; allowCall: boolean; notify: boolean; userMessage?: string }
>(
  {
    code: "POE-VBL-019",
    name: "Handle unavailable or failed VBL integrations safely",
    roles: "any",
    covers: ["POE-OPS-014", "POE-INT-014"],
  },
  ({ breaker: b, event, threshold = 3, cooldownSec = 60 }, ctx) => {
    const now = ctx.now();
    if (event === "success")
      return { breaker: { state: "closed", failures: 0 }, allowCall: true, notify: false };
    if (event === "failure") {
      const f = b.failures + 1;
      if (b.state === "half_open" || f >= threshold)
        return {
          breaker: { state: "open", failures: f, openedAt: now.toISOString() },
          allowCall: false,
          notify: b.state !== "open",
          userMessage:
            "The Virtual Business Lab is temporarily unavailable. Your portfolio is unaffected; VBL evidence will sync later.",
        };
      return { breaker: { ...b, failures: f }, allowCall: true, notify: false };
    }
    if (
      b.state === "open" &&
      b.openedAt &&
      now.getTime() - new Date(b.openedAt).getTime() >= cooldownSec * 1000
    )
      return { breaker: { ...b, state: "half_open" }, allowCall: true, notify: false };
    return { breaker: b, allowCall: b.state !== "open", notify: false };
  },
);
