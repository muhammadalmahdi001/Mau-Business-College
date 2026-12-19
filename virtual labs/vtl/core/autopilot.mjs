// The autopilot is what lets VTL run with nobody at the keyboard: every service that declares `auto: { every, input }` is
// executed by this scheduler as the `system` principal. State (last/next run, failures, summaries) is persisted, overlap is
// prevented, failures back off exponentially, and each run is audited and published to the event log.
export const parseEvery = (s) => {
  const m = String(s).match(/^(\d+)(s|m|h|d)$/);
  if (!m) throw new Error(`bad interval "${s}" (use 30s, 5m, 1h, 1d)`);
  return +m[1] * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2]];
};
export const backoffMs = (everyMs, failures) =>
  Math.min(everyMs * 2 ** Math.min(failures, 6), 6 * 36e5);
const brief = (r) => {
  try {
    const s = JSON.stringify(r);
    return s.length > 400 ? s.slice(0, 400) + "…" : s;
  } catch {
    return "[unserialisable]";
  }
};
export class Autopilot {
  constructor({
    registry,
    store,
    execute,
    tickMs = +process.env.VTL_TICK_MS || 15000,
    now = () => Date.now(),
  }) {
    Object.assign(this, { registry, store, execute, tickMs, now });
    this.S = store.scope("sys");
    this.running = new Set();
    this.timer = null;
  }
  jobs() {
    return [...this.registry.values()]
      .filter((m) => m.auto)
      .map((m) => ({
        id: m.id,
        title: m.title,
        every: m.auto.every,
        input: m.auto.input || {},
        everyMs: parseEvery(m.auto.every),
        state: this.S.get(`job:${m.id}`) || { runs: 0, failures: 0, nextDueAt: 0 },
      }));
  }
  async runJob(id, reason = "schedule") {
    const m = this.registry.get(id);
    if (!m?.auto) throw new Error(`${id} is not an autopilot job`);
    if (this.running.has(id)) return { skipped: "already running" };
    this.running.add(id);
    const st = this.S.get(`job:${id}`) || { runs: 0, failures: 0, nextDueAt: 0 },
      t0 = this.now(),
      everyMs = parseEvery(m.auto.every);
    try {
      const out = await this.execute(m, m.auto.input || {});
      st.runs++;
      st.failures = 0;
      st.lastOk = true;
      st.lastError = null;
      st.lastSummary = brief(out.result);
      st.lastMs = this.now() - t0;
      st.lastRunAt = new Date(t0).toISOString();
      st.nextDueAt = t0 + everyMs;
      this.S.put(`job:${id}`, st);
      this.store.audit("system", "job.run", id, { reason, ms: st.lastMs });
      return { ok: true, ...st };
    } catch (e) {
      st.runs++;
      st.failures++;
      st.lastOk = false;
      st.lastError = e.message;
      st.lastRunAt = new Date(t0).toISOString();
      st.nextDueAt = t0 + backoffMs(everyMs, st.failures);
      this.S.put(`job:${id}`, st);
      this.store.audit("system", "job.failed", id, { error: e.message, failures: st.failures });
      return { ok: false, ...st };
    } finally {
      this.running.delete(id);
    }
  }
  async tick() {
    const t = this.now(),
      ran = [];
    for (const j of this.jobs())
      if (j.state.nextDueAt <= t) ran.push({ id: j.id, ...(await this.runJob(j.id)) });
    return ran;
  }
  start() {
    if (this.timer) return;
    this.timer = setInterval(
      () => this.tick().catch((e) => console.error("autopilot tick", e)),
      this.tickMs,
    );
    this.timer.unref?.();
    setTimeout(() => this.tick().catch(() => {}), 500).unref?.();
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }
  status() {
    return this.jobs().map((j) => ({
      id: j.id,
      title: j.title,
      every: j.every,
      ...j.state,
      running: this.running.has(j.id),
      overdue: j.state.nextDueAt && j.state.nextDueAt < this.now() - 2 * j.everyMs,
    }));
  }
}
