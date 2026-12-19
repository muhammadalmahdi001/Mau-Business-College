// Static service registry (VBL, VTL) with live health state. Deliberately not a dynamic discovery system:
// the two subsystems are fixed, known, and addressed from configuration.
export class ServiceRegistry {
  constructor(cfg) {
    this.services = {
      vbl: {
        name: "vbl",
        runtime: "python",
        url: cfg.vbl.url,
        healthPath: "/api/v1/health",
        state: "unknown",
        since: null,
        lastCheck: null,
        lastError: null,
        latencyMs: null,
        consecutiveFailures: 0,
      },
      vtl: {
        name: "vtl",
        runtime: "node",
        url: cfg.vtl.url,
        healthPath: `${cfg.vtl.base}/api/v1/health`,
        state: "unknown",
        since: null,
        lastCheck: null,
        lastError: null,
        latencyMs: null,
        consecutiveFailures: 0,
      },
    };
  }
  get(n) {
    return this.services[n];
  }
  snapshot() {
    return structuredClone(this.services);
  }
  mark(name, ok, { latencyMs = null, error = null, clockSkewSec } = {}) {
    const s = this.services[name],
      next = ok ? "up" : "down",
      t = new Date().toISOString();
    if (s.state !== next) s.since = t;
    if (clockSkewSec !== undefined) s.clockSkewSec = clockSkewSec;
    s.state = next;
    s.lastCheck = t;
    s.latencyMs = latencyMs;
    s.lastError = ok ? null : error;
    s.consecutiveFailures = ok ? 0 : s.consecutiveFailures + 1;
    return s;
  }
}
