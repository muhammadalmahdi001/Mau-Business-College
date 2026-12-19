import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "SDL-209",
  lab: "SDLAB",
  title: "Race-condition explorer: enumerate every thread interleaving & find lost updates",
  summary:
    "Exhaustively enumerates all interleavings of threads that perform load / add / store on a shared counter, counts how many give each final value (the lost-update bug), and shows the effect of making the critical section atomic with a lock.",
  fields: [
    f("threads", "json", [
      ["LOAD", "ADD 1", "STORE"],
      ["LOAD", "ADD 1", "STORE"],
    ]),
    f("initial", "number", 0),
    f("lock", "text", "off", "critical section", ["off", "on"]),
  ],
  run(i) {
    const T = i.threads;
    need(
      Array.isArray(T) &&
        T.length >= 1 &&
        T.length <= 4 &&
        T.every((t) => Array.isArray(t) && t.length && t.length <= 6),
      "1-4 threads of 1-6 ops",
    );
    for (const t of T)
      for (const o of t)
        need(/^(LOAD|STORE|ADD -?\d+)$/.test(o), `bad op "${o}": use LOAD, ADD n, STORE`);
    const lens = T.map((t) => t.length),
      total = lens.reduce((a, b) => a + b, 0);
    const fact = (n) => (n <= 1 ? 1 : n * fact(n - 1));
    const count = fact(total) / lens.reduce((p, l) => p * fact(l), 1);
    need(count <= 200000, `${count} interleavings: reduce the script (max 200000)`);
    const units = T.map((t) => (i.lock === "on" ? [t] : t.map((o) => [o]))),
      ul = units.map((u) => u.length),
      outcomes = new Map(),
      examples = new Map();
    let n = 0;
    const pos = Array(T.length).fill(0),
      local = Array(T.length).fill(0),
      step = [];
    const go = (mem, depth) => {
      let any = false;
      for (let t = 0; t < T.length; t++) {
        if (pos[t] >= ul[t]) continue;
        any = true;
        const ops = units[t][pos[t]],
          saved = local[t];
        let m = mem;
        for (const o of ops) {
          if (o === "LOAD") local[t] = m;
          else if (o === "STORE") m = local[t];
          else local[t] += +o.split(" ")[1];
        }
        pos[t]++;
        step.push(t);
        go(m, depth + 1);
        step.pop();
        pos[t]--;
        local[t] = saved;
      }
      if (!any) {
        n++;
        outcomes.set(mem, (outcomes.get(mem) || 0) + 1);
        if (!examples.has(mem)) examples.set(mem, step.map((t) => `T${t + 1}`).join(" "));
      }
    };
    go(i.initial, 0);
    const expected =
        i.initial +
        T.reduce(
          (s, t) =>
            s + t.filter((o) => o.startsWith("ADD")).reduce((a, o) => a + +o.split(" ")[1], 0),
          0,
        ),
      dist = [...outcomes.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([v, c]) => ({
          finalValue: v,
          interleavings: c,
          pct: Math.round((c / n) * 1000) / 10,
          correct: v === expected,
          exampleSchedule: examples.get(v),
        }));
    return {
      threads: T.length,
      totalInterleavings: n,
      expectedFinalValue: expected,
      distinctOutcomes: dist.length,
      outcomes: dist,
      raceCondition: dist.some((d) => !d.correct),
      correctPct: Math.round(((outcomes.get(expected) || 0) / n) * 1000) / 10,
      fix:
        i.lock === "on"
          ? "With the whole read-modify-write inside one critical section only the thread orderings remain, and all give the right answer."
          : "Turn the lock on, or use an atomic increment / compare-and-swap, so the read-modify-write cannot interleave.",
    };
  },
});
