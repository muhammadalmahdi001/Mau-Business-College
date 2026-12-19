import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "AUT-212",
  lab: "AUTLAB",
  title:
    "Circuit breaker for portal webhooks: closed / open / half-open state machine with persisted failure window",
  summary:
    "Protects delivery to the main portal: records each delivery outcome in a rolling window, opens the circuit when failures reach the threshold so the platform stops hammering a dead endpoint, lets a single probe through after the cool-down (half-open) and closes again after enough successes, persisting state per target so it survives restarts and returning the decision for each attempt.",
  actor: "admin",
  stateful: true,
  fields: [
    f("target", "text", "portal-webhook"),
    f("now", "text", "2026-10-30T10:00:00Z"),
    f("failureThreshold", "number", 3),
    f("windowSec", "number", 60),
    f("cooldownSec", "number", 30),
    f("successesToClose", "number", 2),
    f("attempts", "json", [
      { at: "2026-10-30T10:00:01Z", ok: false },
      { at: "2026-10-30T10:00:05Z", ok: false },
      { at: "2026-10-30T10:00:09Z", ok: false },
      { at: "2026-10-30T10:00:12Z", ok: true },
      { at: "2026-10-30T10:00:45Z", ok: true },
      { at: "2026-10-30T10:00:47Z", ok: true },
    ]),
  ],
  run(i, ctx) {
    need(
      /^[\w.-]{1,60}$/.test(i.target) &&
        i.failureThreshold >= 1 &&
        i.windowSec >= 1 &&
        i.cooldownSec >= 1 &&
        i.successesToClose >= 1,
      "check ranges",
    );
    const key = `breaker:${i.target}`;
    let b = ctx.sys.get(key) || {
      state: "closed",
      failures: [],
      openedAt: null,
      halfOpenOk: 0,
      trips: 0,
    };
    const log = [];
    for (const a of [...i.attempts].sort((x, y) => x.at.localeCompare(y.at))) {
      const t = Date.parse(a.at);
      need(!isNaN(t), `bad timestamp ${a.at}`);
      b.failures = b.failures.filter((x) => t - x < i.windowSec * 1000);
      if (b.state === "open") {
        if (t - b.openedAt >= i.cooldownSec * 1000) {
          b.state = "half-open";
          b.halfOpenOk = 0;
          log.push({ at: a.at, event: "cool-down over: half-open, one probe allowed" });
        } else {
          log.push({
            at: a.at,
            decision: "BLOCKED (circuit open)",
            remainingSec: Math.ceil((i.cooldownSec * 1000 - (t - b.openedAt)) / 1000),
          });
          continue;
        }
      }
      if (a.ok) {
        if (b.state === "half-open") {
          b.halfOpenOk++;
          if (b.halfOpenOk >= i.successesToClose) {
            b.state = "closed";
            b.failures = [];
            log.push({
              at: a.at,
              decision: "ALLOWED",
              outcome: "success",
              event: `closed after ${b.halfOpenOk} successful probe(s)`,
            });
            continue;
          }
          log.push({
            at: a.at,
            decision: "ALLOWED (probe)",
            outcome: "success",
            event: `${b.halfOpenOk}/${i.successesToClose} probes ok`,
          });
        } else log.push({ at: a.at, decision: "ALLOWED", outcome: "success" });
      } else {
        if (b.state === "half-open") {
          b.state = "open";
          b.openedAt = t;
          b.trips++;
          log.push({
            at: a.at,
            decision: "ALLOWED (probe)",
            outcome: "failure",
            event: "probe failed: re-opened",
          });
        } else {
          b.failures.push(t);
          if (b.failures.length >= i.failureThreshold) {
            b.state = "open";
            b.openedAt = t;
            b.trips++;
            log.push({
              at: a.at,
              decision: "ALLOWED",
              outcome: "failure",
              event: `${b.failures.length} failures in ${i.windowSec}s: OPENED`,
            });
          } else
            log.push({
              at: a.at,
              decision: "ALLOWED",
              outcome: "failure",
              event: `${b.failures.length}/${i.failureThreshold} failures in window`,
            });
        }
      }
    }
    const nowT = Date.parse(i.now);
    if (b.state === "open" && nowT - b.openedAt >= i.cooldownSec * 1000) b.state = "half-open";
    ctx.sys.put(key, b);
    ctx.audit("breaker.update", i.target, { state: b.state });
    return {
      target: i.target,
      state: b.state,
      trips: b.trips,
      failuresInWindow: b.failures.filter((x) => nowT - x < i.windowSec * 1000).length,
      nextProbeAt:
        b.state === "open" ? new Date(b.openedAt + i.cooldownSec * 1000).toISOString() : null,
      attemptLog: log,
      advice:
        b.state === "open"
          ? "Queue events in the outbox and retry after the cool-down: the domain event log keeps them safe, so nothing is lost while the circuit is open."
          : "Deliveries flowing.",
      note: "Failing fast protects both sides: the portal is not flooded while it recovers, and our workers are not tied up waiting for timeouts.",
    };
  },
});
