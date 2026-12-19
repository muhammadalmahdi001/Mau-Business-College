import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-035",
  lab: "SDLAB",
  title: "Sprint planning & backlog prioritisation",
  summary:
    "Builds a sprint from a backlog respecting dependencies, priority, value/effort and a velocity-based capacity forecast; flags over-commitment and blocked items.",
  fields: [
    f("backlog", "json", [
      { id: "US1", title: "Login", points: 5, value: 9, priority: 1 },
      { id: "US2", title: "Profile page", points: 3, value: 5, priority: 2, deps: ["US1"] },
      { id: "US3", title: "Reports", points: 8, value: 8, priority: 2, deps: ["US2"] },
      { id: "US4", title: "Dark mode", points: 2, value: 2, priority: 3 },
      { id: "US5", title: "Export CSV", points: 5, value: 6, priority: 2 },
    ]),
    f("velocityHistory", "json", [14, 16, 12]),
    f("plannedCapacity", "number", 16),
  ],
  run(i) {
    const done = new Set(),
      ids = new Set(i.backlog.map((b) => b.id));
    for (const b of i.backlog)
      for (const d of b.deps || []) need(ids.has(d), `${b.id} depends on unknown ${d}`);
    const v = mean(i.velocityHistory.slice(-3)),
      cap = Math.min(i.plannedCapacity, Math.round(v * 1.1)),
      order = [...i.backlog].sort(
        (a, b) => a.priority - b.priority || b.value / b.points - a.value / a.points,
      ),
      sprint = [],
      left = [];
    let used = 0,
      progress = true;
    const pending = [...order];
    while (progress) {
      progress = false;
      for (let k = 0; k < pending.length; k++) {
        const b = pending[k];
        if ((b.deps || []).every((d) => done.has(d)) && used + b.points <= cap) {
          sprint.push({
            id: b.id,
            title: b.title,
            points: b.points,
            valuePerPoint: round(b.value / b.points, 2),
          });
          done.add(b.id);
          used += b.points;
          pending.splice(k, 1);
          progress = true;
          break;
        }
      }
    }
    for (const b of pending) {
      const blocked = (b.deps || []).filter((d) => !done.has(d));
      left.push({
        id: b.id,
        reason: blocked.length
          ? `blocked by ${blocked.join(",")}`
          : `does not fit remaining ${cap - used} pts`,
      });
    }
    return {
      forecastVelocity: round(v, 1),
      usableCapacity: cap,
      sprint,
      committedPoints: used,
      notSelected: left,
      warnings: [
        i.plannedCapacity > v * 1.15 &&
          `Planned capacity ${i.plannedCapacity} exceeds recent velocity ${round(v, 1)} by >15%: capped to ${cap}`,
        used < cap * 0.8 &&
          "Sprint is under-filled because of dependencies/sizing: split large stories",
      ].filter(Boolean),
    };
  },
});
