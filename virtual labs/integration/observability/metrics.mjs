// PRD-OPS-01 / INT-129: Prometheus text-format metrics with a FIXED label vocabulary. Labels are route classes and status
// classes only: never a user id, e-mail, token, IP or full path, so the endpoint cannot leak personal data.
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export function routeClass(path) {
  if (path.startsWith("/api/v1/integration")) return "integration_api";
  if (path.startsWith("/api/v1/vtl") || path === "/vtl" || path.startsWith("/vtl/")) return "vtl";
  if (path.startsWith("/health")) return "health";
  if (path === "/" || path.startsWith("/platform")) return "platform_pages";
  if (path === "/metrics") return "metrics";
  return "vbl";
}
const statusClass = (s) => `${Math.floor(s / 100)}xx`;
const esc = (v) => String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");

export class Metrics {
  constructor() {
    this.requests = new Map();
    this.hist = new Map();
    this.counters = new Map();
    this.startedAt = Date.now();
  }
  observe(path, status, seconds) {
    const rc = routeClass(path),
      k = `${rc}|${statusClass(status)}`;
    this.requests.set(k, (this.requests.get(k) || 0) + 1);
    const h = this.hist.get(rc) || { buckets: BUCKETS.map(() => 0), sum: 0, count: 0 };
    for (let i = 0; i < BUCKETS.length; i++) if (seconds <= BUCKETS[i]) h.buckets[i]++;
    h.sum += seconds;
    h.count++;
    this.hist.set(rc, h);
  }
  inc(name, labels = {}, by = 1) {
    const k = `${name}|${JSON.stringify(labels)}`;
    const c = this.counters.get(k) || { name, labels, value: 0 };
    c.value += by;
    this.counters.set(k, c);
  }
  // gauges: callback returning { name: { help, samples: [[labels, value], ...] } } evaluated at scrape time
  render(gauges = {}) {
    const L = [];
    L.push(
      "# HELP mau_http_requests_total Requests handled by the gateway, by route class and status class.",
      "# TYPE mau_http_requests_total counter",
    );
    for (const [k, v] of [...this.requests].sort()) {
      const [rc, sc] = k.split("|");
      L.push(`mau_http_requests_total{route="${rc}",status="${sc}"} ${v}`);
    }
    L.push(
      "# HELP mau_http_request_duration_seconds Gateway request latency by route class.",
      "# TYPE mau_http_request_duration_seconds histogram",
    );
    for (const [rc, h] of [...this.hist].sort()) {
      BUCKETS.forEach((b, i) =>
        L.push(`mau_http_request_duration_seconds_bucket{route="${rc}",le="${b}"} ${h.buckets[i]}`),
      );
      L.push(
        `mau_http_request_duration_seconds_bucket{route="${rc}",le="+Inf"} ${h.count}`,
        `mau_http_request_duration_seconds_sum{route="${rc}"} ${h.sum.toFixed(6)}`,
        `mau_http_request_duration_seconds_count{route="${rc}"} ${h.count}`,
      );
    }
    const byName = new Map();
    for (const c of this.counters.values())
      (byName.get(c.name) || byName.set(c.name, []).get(c.name)).push(c);
    for (const [name, list] of [...byName].sort()) {
      L.push(`# TYPE ${name} counter`);
      for (const c of list) {
        const lab = Object.entries(c.labels)
          .map(([a, b]) => `${a}="${esc(b)}"`)
          .join(",");
        L.push(`${name}${lab ? `{${lab}}` : ""} ${c.value}`);
      }
    }
    for (const [name, g] of Object.entries(gauges)) {
      L.push(`# HELP ${name} ${g.help}`, `# TYPE ${name} gauge`);
      for (const [labels, value] of g.samples) {
        const lab = Object.entries(labels || {})
          .map(([a, b]) => `${a}="${esc(b)}"`)
          .join(",");
        L.push(`${name}${lab ? `{${lab}}` : ""} ${value}`);
      }
    }
    L.push(
      "# TYPE mau_uptime_seconds gauge",
      `mau_uptime_seconds ${Math.round((Date.now() - this.startedAt) / 1000)}`,
    );
    return L.join("\n") + "\n";
  }
}
