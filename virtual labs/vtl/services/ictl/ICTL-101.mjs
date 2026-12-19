import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { gantt } from "../../core/svg.mjs";
// CPU scheduling: FCFS, SJF, SRTF, Round Robin, Priority (non-preemptive) with Gantt chart and per-process metrics.
const sim = (algo, P, q) => {
  const n = P.length,
    rem = P.map((p) => p.burst),
    first = Array(n).fill(null),
    fin = Array(n).fill(0),
    G = [];
  let t = 0,
    done = 0,
    cur = -1;
  const push = (id, s, e) => {
    if (G.length && G.at(-1).label === id && G.at(-1).end === s) G.at(-1).end = e;
    else G.push({ label: id, start: s, end: e });
  };
  if (algo === "rr") {
    const Q = [],
      inQ = new Set(),
      adm = new Set();
    const arr = () =>
      P.map((p, k) => k)
        .sort((a, b) => P[a].arrival - P[b].arrival)
        .forEach((k) => {
          if (P[k].arrival <= t && !adm.has(k)) {
            adm.add(k);
            Q.push(k);
            inQ.add(k);
          }
        });
    arr();
    while (done < n) {
      if (!Q.length) {
        t = Math.min(...P.map((p, k) => (rem[k] > 0 ? p.arrival : Infinity)));
        arr();
        continue;
      }
      const k = Q.shift();
      inQ.delete(k);
      if (first[k] === null) first[k] = t;
      const run = Math.min(q, rem[k]);
      push(P[k].id, t, t + run);
      t += run;
      rem[k] -= run;
      arr();
      if (rem[k] > 0) {
        Q.push(k);
        inQ.add(k);
      } else {
        fin[k] = t;
        done++;
      }
    }
  } else {
    let guard = 0;
    while (done < n && guard++ < 1e6) {
      const ready = P.map((p, k) => k).filter((k) => P[k].arrival <= t && rem[k] > 0);
      if (!ready.length) {
        t++;
        cur = -1;
        continue;
      }
      const pre = algo === "srtf";
      if (cur < 0 || pre || rem[cur] === 0) {
        const key = (k) =>
          algo === "fcfs"
            ? [P[k].arrival, k]
            : algo === "sjf"
              ? [P[k].burst, P[k].arrival, k]
              : algo === "srtf"
                ? [rem[k], P[k].arrival, k]
                : [P[k].priority, P[k].arrival, k];
        cur = ready.sort((a, b) => {
          const x = key(a),
            y = key(b);
          for (let z = 0; z < x.length; z++) if (x[z] !== y[z]) return x[z] - y[z];
          return 0;
        })[0];
      }
      if (first[cur] === null) first[cur] = t;
      push(P[cur].id, t, t + 1);
      rem[cur]--;
      t++;
      if (rem[cur] === 0) {
        fin[cur] = t;
        done++;
        cur = -1;
      }
    }
  }
  const rows = P.map((p, k) => ({
    process: p.id,
    arrival: p.arrival,
    burst: p.burst,
    finish: fin[k],
    turnaround: fin[k] - p.arrival,
    waiting: fin[k] - p.arrival - p.burst,
    response: first[k] - p.arrival,
  }));
  const avg = (key) => round(rows.reduce((s, r) => s + r[key], 0) / n, 2);
  return {
    rows,
    gantt: G,
    avgTurnaround: avg("turnaround"),
    avgWaiting: avg("waiting"),
    avgResponse: avg("response"),
    contextSwitches: G.length - 1,
    cpuUtilisationPct: round((P.reduce((s, p) => s + p.burst, 0) / Math.max(...fin)) * 100, 1),
  };
};
export default svc({
  id: "ICTL-101",
  lab: "ICTL",
  title: "CPU scheduling simulator (FCFS, SJF, SRTF, Round Robin, Priority)",
  summary:
    "Schedules a process set under five algorithms, draws the Gantt chart and computes waiting, turnaround and response times, context switches and utilisation, then ranks the algorithms for the workload.",
  fields: [
    f("processes", "json", [
      { id: "P1", arrival: 0, burst: 8, priority: 3 },
      { id: "P2", arrival: 1, burst: 4, priority: 1 },
      { id: "P3", arrival: 2, burst: 9, priority: 4 },
      { id: "P4", arrival: 3, burst: 5, priority: 2 },
    ]),
    f("quantum", "number", 3),
    f("show", "text", "rr", "algorithm to draw", ["fcfs", "sjf", "srtf", "rr", "priority"]),
  ],
  run(i) {
    const P = i.processes;
    need(Array.isArray(P) && P.length >= 1 && P.length <= 40, "1-40 processes");
    for (const p of P)
      need(
        p.arrival >= 0 && Number.isInteger(p.burst) && p.burst > 0 && Number.isInteger(p.arrival),
        `${p.id}: integer arrival>=0 and burst>0`,
      );
    need(i.quantum >= 1, "quantum >= 1");
    const R = Object.fromEntries(
        ["fcfs", "sjf", "srtf", "rr", "priority"].map((a) => [
          a,
          sim(
            a,
            P.map((p) => ({ priority: 0, ...p })),
            i.quantum,
          ),
        ]),
      ),
      cmp = Object.entries(R)
        .map(([a, r]) => ({
          algorithm: a,
          avgWaiting: r.avgWaiting,
          avgTurnaround: r.avgTurnaround,
          avgResponse: r.avgResponse,
          contextSwitches: r.contextSwitches,
        }))
        .sort((a, b) => a.avgWaiting - b.avgWaiting);
    need(R[i.show], "unknown algorithm");
    return {
      comparison: cmp,
      bestForAvgWaiting: cmp[0].algorithm,
      bestForResponse: [...cmp].sort((a, b) => a.avgResponse - b.avgResponse)[0].algorithm,
      selected: i.show,
      detail: R[i.show].rows,
      svg: gantt({ title: `${i.show.toUpperCase()} Gantt chart`, rows: R[i.show].gantt }),
      note: "SJF/SRTF minimise average waiting but can starve long jobs; RR gives the best response for interactive work at the cost of context switches.",
    };
  },
});
