import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AUT-208",
  lab: "AUTLAB",
  title:
    "Fair-share job scheduler simulation: priorities, per-tenant fairness, retries with backoff & dead letters",
  summary:
    "Simulates a worker pool draining a queue of background jobs: each tick the scheduler picks by priority then by the tenant that has used the least capacity (fair share), failed jobs retry with exponential backoff up to a limit then go to a dead-letter list, and the report shows throughput, per-tenant waiting time and whether any tenant was starved.",
  fields: [
    f("workers", "number", 2),
    f("jobs", "json", [
      { id: "J1", tenant: "exams", priority: 1, duration: 3, arrival: 0, failFirst: 0 },
      { id: "J2", tenant: "reports", priority: 3, duration: 5, arrival: 0, failFirst: 1 },
      { id: "J3", tenant: "reports", priority: 3, duration: 5, arrival: 0, failFirst: 0 },
      { id: "J4", tenant: "reports", priority: 3, duration: 5, arrival: 1, failFirst: 0 },
      { id: "J5", tenant: "notify", priority: 2, duration: 1, arrival: 2, failFirst: 0 },
      { id: "J6", tenant: "backup", priority: 4, duration: 8, arrival: 0, failFirst: 9 },
      { id: "J7", tenant: "exams", priority: 1, duration: 2, arrival: 6, failFirst: 0 },
    ]),
    f("maxRetries", "number", 2),
    f("backoffBase", "number", 2),
    f("maxTicks", "number", 200),
  ],
  run(i) {
    need(
      i.workers >= 1 &&
        i.workers <= 32 &&
        i.jobs.length >= 1 &&
        i.maxRetries >= 0 &&
        i.backoffBase >= 1 &&
        i.maxTicks >= 5 &&
        i.jobs.every((j) => j.duration >= 1 && j.arrival >= 0),
      "check ranges",
    );
    const J = i.jobs.map((j) => ({
        ...j,
        attempts: 0,
        ready: j.arrival,
        done: false,
        dead: false,
        waited: 0,
      })),
      used = {},
      pool = Array.from({ length: i.workers }, () => ({ job: null, left: 0 })),
      tl = [],
      finished = [];
    let t = 0;
    for (; t < i.maxTicks; t++) {
      for (const w of pool)
        if (w.job && --w.left === 0) {
          const j = w.job;
          w.job = null;
          j.attempts++;
          if (j.attempts <= j.failFirst) {
            if (j.attempts > i.maxRetries) {
              j.dead = true;
              finished.push({ id: j.id, outcome: "DEAD-LETTER", at: t });
            } else j.ready = t + i.backoffBase ** (j.attempts - 1);
          } else {
            j.done = true;
            j.finishedAt = t;
            finished.push({ id: j.id, outcome: "OK", at: t });
          }
        }
      for (const w of pool)
        if (!w.job) {
          const c = J.filter(
            (j) => !j.done && !j.dead && j.ready <= t && !pool.some((x) => x.job === j),
          ).sort(
            (a, b) =>
              a.priority - b.priority ||
              (used[a.tenant] || 0) - (used[b.tenant] || 0) ||
              a.ready - b.ready ||
              a.id.localeCompare(b.id),
          )[0];
          if (c) {
            w.job = c;
            w.left = c.duration;
            used[c.tenant] = (used[c.tenant] || 0) + c.duration;
            tl.push(`t${t}: ${c.id} (${c.tenant}) starts attempt ${c.attempts + 1}`);
          }
        }
      for (const j of J)
        if (!j.done && !j.dead && j.ready <= t && !pool.some((x) => x.job === j)) j.waited++;
      if (J.every((j) => j.done || j.dead)) break;
    }
    const tenants = [...new Set(J.map((j) => j.tenant))].map((n) => {
      const m = J.filter((j) => j.tenant === n);
      return {
        tenant: n,
        jobs: m.length,
        completed: m.filter((j) => j.done).length,
        deadLettered: m.filter((j) => j.dead).length,
        workTicksUsed: used[n] || 0,
        avgWaitTicks: round(m.reduce((a, j) => a + j.waited, 0) / m.length, 1),
      };
    });
    return {
      ticksElapsed: t,
      allSettled: J.every((j) => j.done || j.dead),
      completed: J.filter((j) => j.done).length,
      deadLetters: J.filter((j) => j.dead).map((j) => j.id),
      throughputJobsPerTick: round(J.filter((j) => j.done).length / t, 3),
      utilisationPct: round(
        (Object.values(used).reduce((a, b) => a + b, 0) / (t * i.workers)) * 100,
        1,
      ),
      tenants,
      starved: tenants
        .filter(
          (x) => x.avgWaitTicks > 3 * Math.max(1, Math.min(...tenants.map((y) => y.avgWaitTicks))),
        )
        .map((x) => x.tenant),
      finishOrder: finished,
      timeline: tl.slice(0, 40),
      note: "Priority decides first; among equal priority the tenant with the least capacity used goes next, so one noisy tenant cannot monopolise the workers. Retries use exponential backoff; jobs past the retry limit are dead-lettered for a human.",
    };
  },
});
