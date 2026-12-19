// Active health probing of both subsystems. A failed probe only marks that subsystem "down": nothing here can stop
// the other subsystem or the gateway (INT-010).
export class HealthMonitor {
  constructor({ registry, cfg, log, audit, fetchFn = fetch }) {
    this.r = registry;
    this.cfg = cfg;
    this.log = log;
    this.audit = audit;
    this.f = fetchFn;
    this.timer = null;
  }
  async probe(name) {
    const s = this.r.get(name),
      t0 = Date.now(),
      prev = s.state;
    try {
      const res = await this.f(s.url + s.healthPath, {
        signal: AbortSignal.timeout(this.cfg.health.timeoutMs),
      });
      const ok = res.status >= 200 && res.status < 300;
      await res.arrayBuffer().catch(() => {});
      const d = Date.parse(res.headers.get("date") || ""),
        skew = Number.isFinite(d) ? Math.round((d - Date.now()) / 1000) : undefined; // INT-164: Date header resolution is one second
      this.r.mark(name, ok, {
        latencyMs: Date.now() - t0,
        error: ok ? null : `HTTP ${res.status}`,
        clockSkewSec: skew,
      });
    } catch (e) {
      this.r.mark(name, false, { error: e.cause?.code || e.name || String(e.message) });
    }
    const now = this.r.get(name).state;
    if (prev !== now && prev !== "unknown") {
      this.log.warn(`service ${name} ${prev} -> ${now}`, {
        service: name,
        error: this.r.get(name).lastError,
      });
      this.audit?.record("gateway", `service.${now}`, name, { error: this.r.get(name).lastError });
    }
    return this.r.get(name);
  }
  async probeAll() {
    await Promise.all(Object.keys(this.r.services).map((n) => this.probe(n)));
    return this.report();
  }
  report() {
    const svc = this.r.snapshot(),
      states = Object.values(svc).map((s) => s.state);
    const status = states.every((x) => x === "up")
      ? "up"
      : states.some((x) => x === "up")
        ? "degraded"
        : "down";
    return {
      status,
      checked_at: new Date().toISOString(),
      services: Object.fromEntries(
        Object.entries(svc).map(([k, v]) => [
          k,
          {
            state: v.state,
            runtime: v.runtime,
            since: v.since,
            last_check: v.lastCheck,
            latency_ms: v.latencyMs,
            error: v.lastError,
            clock_skew_sec: v.clockSkewSec ?? null,
          },
        ]),
      ),
    };
  }
  start() {
    this.probeAll();
    this.timer = setInterval(() => this.probeAll(), this.cfg.health.intervalMs);
    this.timer.unref();
  }
  stop() {
    clearInterval(this.timer);
  }
}
