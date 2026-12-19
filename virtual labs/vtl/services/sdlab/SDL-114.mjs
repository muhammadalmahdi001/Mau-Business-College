import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// Lock manager with S/X locks, FIFO waiting, wait-for graph and deadlock cycle detection with victim choice.
export default svc({
  id: "SDL-114",
  lab: "SDLAB",
  title: "Transaction lock manager & deadlock detector",
  summary:
    "Executes an interleaved schedule of lock/unlock/commit operations under shared/exclusive locking, blocks conflicting requests in FIFO order, builds the wait-for graph and reports deadlock cycles with a victim and the abort that resolves them.",
  fields: [
    f("schedule", "json", [
      { tx: "T1", op: "lock", res: "A", mode: "X" },
      { tx: "T2", op: "lock", res: "B", mode: "X" },
      { tx: "T1", op: "lock", res: "B", mode: "S" },
      { tx: "T2", op: "lock", res: "A", mode: "S" },
      { tx: "T3", op: "lock", res: "C", mode: "S" },
      { tx: "T3", op: "commit" },
    ]),
  ],
  run(i) {
    const L = {},
      wait = {},
      pend = {},
      log = [],
      first = {};
    const comp = (a, b) => a === "S" && b === "S",
      holders = (r) => (L[r] ||= { h: {}, q: [] });
    const tryGrant = (tx, r, m) => {
      const x = holders(r);
      return (
        Object.entries(x.h).every(([h, hm]) => h === tx || comp(hm, m)) &&
        !x.q.some((w) => w.tx !== tx)
      );
    };
    const doOp = (o) => {
      if (o.op === "lock") {
        const x = holders(o.res);
        if (x.h[o.tx] === "X" || x.h[o.tx] === o.mode) {
          log.push(`${o.tx} already holds ${o.mode} on ${o.res}`);
          return;
        }
        if (
          tryGrant(o.tx, o.res, o.mode) ||
          (Object.keys(x.h).every((h) => h === o.tx || comp(x.h[h], o.mode)) && !x.q.length)
        ) {
          x.h[o.tx] = o.mode;
          log.push(`${o.tx} GRANTED ${o.mode}(${o.res})`);
        } else {
          x.q.push({ tx: o.tx, mode: o.mode });
          wait[o.tx] = o.res;
          log.push(
            `${o.tx} BLOCKED on ${o.mode}(${o.res}) held by ${Object.keys(x.h)
              .filter((h) => h !== o.tx)
              .join(",")}`,
          );
        }
      } else {
        const rel = o.op === "commit" ? Object.keys(L).filter((r) => L[r].h[o.tx]) : [o.res];
        for (const r of rel) {
          need(L[r]?.h[o.tx], `${o.tx} unlocks ${r} it does not hold`);
          delete L[r].h[o.tx];
        }
        log.push(`${o.tx} ${o.op === "commit" ? "COMMIT (releases all)" : "UNLOCK " + o.res}`);
        for (const r of Object.keys(L)) {
          const x = L[r];
          while (x.q.length) {
            const w = x.q[0];
            if (Object.entries(x.h).every(([h, hm]) => h === w.tx || comp(hm, w.mode))) {
              x.q.shift();
              x.h[w.tx] = w.mode;
              delete wait[w.tx];
              log.push(`${w.tx} GRANTED ${w.mode}(${r}) after wait`);
              (pend[w.tx] || []).splice(0).forEach(doOp);
            } else break;
          }
        }
      }
    };
    for (const o of i.schedule) {
      need(
        o.tx && ["lock", "unlock", "commit"].includes(o.op),
        "each op needs tx and op lock|unlock|commit",
      );
      if (o.op === "lock")
        need(["S", "X"].includes(o.mode) && o.res, "lock needs res and mode S|X");
      first[o.tx] ??= Object.keys(first).length;
      if (wait[o.tx]) {
        (pend[o.tx] ||= []).push(o);
        log.push(`${o.tx} is blocked: ${o.op} deferred`);
      } else doOp(o);
    }
    const edges = [];
    for (const [tx, r] of Object.entries(wait))
      for (const h of Object.keys(L[r].h)) if (h !== tx) edges.push([tx, h]);
    const g = {};
    edges.forEach(([a, b]) => (g[a] ||= []).push(b));
    const cycles = [],
      color = {},
      st = [];
    const dfs = (u) => {
      color[u] = 1;
      st.push(u);
      for (const v of g[u] || []) {
        if (color[v] === 1) cycles.push([...st.slice(st.indexOf(v)), v]);
        else if (!color[v]) dfs(v);
      }
      st.pop();
      color[u] = 2;
    };
    Object.keys(g).forEach((u) => !color[u] && dfs(u));
    const victim = cycles.length
      ? [...new Set(cycles[0].slice(0, -1))].sort((a, b) => first[b] - first[a])[0]
      : null;
    return {
      log,
      waitingTransactions: wait,
      waitForEdges: edges.map(([a, b]) => `${a} -> ${b}`),
      deadlock: cycles.length > 0,
      cycles: cycles.map((c) => c.join(" -> ")),
      victim,
      resolution: victim
        ? `Abort ${victim} (youngest in the cycle): roll back, release its locks, let the others proceed, then retry ${victim}.`
        : "No deadlock: waiting transactions will proceed when holders commit.",
      prevention:
        "Acquire locks in one global order (e.g. alphabetical by resource) and keep transactions short.",
    };
  },
});
