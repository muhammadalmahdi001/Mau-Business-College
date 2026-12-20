/**
 * Prometheus-format metrics without a dependency. Counters and histograms are updated by the server as requests happen; gauges
 * are read from the live subsystem when /metrics is scraped (queue depth, event lag, store size), so they cannot drift from the truth.
 * Label values are escaped and the number of distinct label sets per metric is capped so a bug or an attacker cannot grow memory
 * without bound by inventing paths.
 */
const MAX_SERIES = 500;
type Labels = Record<string, string>;
const key = (l: Labels) =>
  Object.keys(l)
    .sort()
    .map((k) => `${k}="${esc(l[k])}"`)
    .join(",");
const esc = (v: string) =>
  String(v).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
const num = (n: number) =>
  Number.isFinite(n) ? String(n) : n > 0 ? "+Inf" : n < 0 ? "-Inf" : "NaN";

interface Series {
  labels: Labels;
  value: number;
}
interface HistSeries {
  labels: Labels;
  counts: number[];
  sum: number;
  count: number;
}

export class Registry {
  private counters = new Map<string, { help: string; series: Map<string, Series> }>();
  private gauges = new Map<string, { help: string; series: Map<string, Series> }>();
  private hists = new Map<
    string,
    { help: string; buckets: number[]; series: Map<string, HistSeries> }
  >();
  private pulls: Array<
    () => Array<{ name: string; help: string; labels?: Labels; value: number }>
  > = [];
  /** Series dropped because a metric reached its label-set cap (exported so the cap itself is visible). */
  dropped = 0;

  inc(name: string, help: string, labels: Labels = {}, by = 1): void {
    const m = this.counters.get(name) ?? { help, series: new Map() };
    this.counters.set(name, m);
    const k = key(labels);
    let s = m.series.get(k);
    if (!s) {
      if (m.series.size >= MAX_SERIES) {
        this.dropped++;
        return;
      }
      s = { labels, value: 0 };
      m.series.set(k, s);
    }
    s.value += by;
  }
  set(name: string, help: string, value: number, labels: Labels = {}): void {
    const m = this.gauges.get(name) ?? { help, series: new Map() };
    this.gauges.set(name, m);
    const k = key(labels);
    if (!m.series.has(k) && m.series.size >= MAX_SERIES) {
      this.dropped++;
      return;
    }
    m.series.set(k, { labels, value });
  }
  observe(
    name: string,
    help: string,
    value: number,
    labels: Labels = {},
    buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  ): void {
    const m = this.hists.get(name) ?? { help, buckets, series: new Map() };
    this.hists.set(name, m);
    const k = key(labels);
    let s = m.series.get(k);
    if (!s) {
      if (m.series.size >= MAX_SERIES) {
        this.dropped++;
        return;
      }
      s = { labels, counts: new Array(m.buckets.length).fill(0), sum: 0, count: 0 };
      m.series.set(k, s);
    }
    s.sum += value;
    s.count++;
    for (let i = 0; i < m.buckets.length; i++) if (value <= m.buckets[i]) s.counts[i]++;
  }
  /** Registers a function whose gauges are computed on every scrape. */
  pull(fn: () => Array<{ name: string; help: string; labels?: Labels; value: number }>): void {
    this.pulls.push(fn);
  }

  counterValue(name: string, labels: Labels = {}): number {
    return this.counters.get(name)?.series.get(key(labels))?.value ?? 0;
  }

  render(): string {
    const out: string[] = [];
    const line = (n: string, l: Labels, v: number) =>
      out.push(`${n}${Object.keys(l).length ? `{${key(l)}}` : ""} ${num(v)}`);
    for (const [n, m] of [...this.counters].sort()) {
      out.push(`# HELP ${n} ${m.help}`, `# TYPE ${n} counter`);
      for (const s of m.series.values()) line(n, s.labels, s.value);
    }
    const gauges = new Map(this.gauges);
    for (const fn of this.pulls) {
      let rows: ReturnType<typeof fn> = [];
      try {
        rows = fn();
      } catch {
        rows = [];
      }
      for (const r of rows) {
        const g = gauges.get(r.name) ?? { help: r.help, series: new Map<string, Series>() };
        g.series.set(key(r.labels ?? {}), { labels: r.labels ?? {}, value: r.value });
        gauges.set(r.name, g);
      }
    }
    gauges.set("poe_metrics_series_dropped_total", {
      help: "Label sets refused because a metric hit its cap",
      series: new Map([["", { labels: {}, value: this.dropped }]]),
    });
    for (const [n, m] of [...gauges].sort()) {
      out.push(`# HELP ${n} ${m.help}`, `# TYPE ${n} gauge`);
      for (const s of m.series.values()) line(n, s.labels, s.value);
    }
    for (const [n, m] of [...this.hists].sort()) {
      out.push(`# HELP ${n} ${m.help}`, `# TYPE ${n} histogram`);
      for (const s of m.series.values()) {
        m.buckets.forEach((b, i) =>
          line(`${n}_bucket`, { ...s.labels, le: String(b) }, s.counts[i]),
        );
        line(`${n}_bucket`, { ...s.labels, le: "+Inf" }, s.count);
        line(`${n}_sum`, s.labels, s.sum);
        line(`${n}_count`, s.labels, s.count);
      }
    }
    return out.join("\n") + "\n";
  }
}

/** Collapses ids in a path so /api/poe/v1/evidence/E123 and /E456 are one series, not thousands. */
export function routeLabel(path: string): string {
  const safeDecode = (x: string) => {
    try {
      return decodeURIComponent(x);
    } catch {
      return x;
    }
  };
  return path
    .replace(/^\/api\/poe\/v1/, "/v1")
    .split("/")
    .map((raw, i) => {
      const seg = safeDecode(raw);
      if (i === 0 || !seg || /^v\d+$/.test(seg)) return raw;
      // Record ids, setting and version ids (`sampling_rule:default@2`, which arrive percent-encoded), long hashes and codes all collapse to one label.
      return /[@:]/.test(seg) ||
        /^[A-Za-z]{0,6}[-_]?\d[\w.:-]*$/.test(seg) ||
        /^[0-9a-f]{16,}$/i.test(seg) ||
        /^POE-[A-Z]+-\d+$/.test(seg)
        ? ":id"
        : raw;
    })
    .join("/")
    .slice(0, 80);
}
