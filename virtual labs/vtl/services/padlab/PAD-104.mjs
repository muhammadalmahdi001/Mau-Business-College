import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { topo } from "../../core/lib/graph.mjs";
import { gantt } from "../../core/svg.mjs";
export default svc({
  id: "PAD-104",
  lab: "PADLAB",
  title: "Critical path method: forward/backward pass, float and Gantt chart",
  summary:
    "Runs the CPM forward and backward pass over an activity network to give earliest/latest times, total and free float, the critical path(s) and project duration, with an optional crash analysis of one activity, and renders a Gantt chart.",
  fields: [
    f("activities", "json", [
      { id: "A", name: "Needs analysis", d: 3, pre: [] },
      { id: "B", name: "Procure equipment", d: 6, pre: ["A"] },
      { id: "C", name: "Prepare room", d: 4, pre: ["A"] },
      { id: "D", name: "Install & wire", d: 5, pre: ["B", "C"] },
      { id: "E", name: "Train staff", d: 3, pre: ["C"] },
      { id: "F", name: "Commission", d: 2, pre: ["D", "E"] },
    ]),
    f("crashActivity", "text", "B"),
    f("crashBy", "number", 2),
  ],
  run(i) {
    const calc = (acts) => {
        const by = Object.fromEntries(acts.map((a) => [a.id, a]));
        for (const a of acts)
          for (const p of a.pre) need(by[p], `${a.id}: unknown predecessor ${p}`);
        const tp = topo(
          acts.map((a) => a.id),
          acts.flatMap((a) => a.pre.map((p) => [p, a.id])),
        );
        need(
          !tp.cyclic,
          `dependency cycle detected among ${tp.stuck.join(", ")}: CPM needs an acyclic network`,
        );
        const order = tp.order;
        const ES = {},
          EF = {};
        for (const id of order) {
          ES[id] = Math.max(0, ...by[id].pre.map((p) => EF[p]));
          EF[id] = ES[id] + by[id].d;
        }
        const T = Math.max(...Object.values(EF)),
          succ = Object.fromEntries(
            acts.map((a) => [a.id, acts.filter((x) => x.pre.includes(a.id)).map((x) => x.id)]),
          ),
          LF = {},
          LS = {};
        for (const id of [...order].reverse()) {
          LF[id] = succ[id].length ? Math.min(...succ[id].map((s) => LS[s])) : T;
          LS[id] = LF[id] - by[id].d;
        }
        return { by, order, ES, EF, LS, LF, T, succ };
      },
      c = calc(i.activities),
      rows = c.order.map((id) => {
        const tf = c.LS[id] - c.ES[id],
          ff = (c.succ[id].length ? Math.min(...c.succ[id].map((s) => c.ES[s])) : c.T) - c.EF[id];
        return {
          id,
          name: c.by[id].name,
          duration: c.by[id].d,
          ES: c.ES[id],
          EF: c.EF[id],
          LS: c.LS[id],
          LF: c.LF[id],
          totalFloat: tf,
          freeFloat: ff,
          critical: tf === 0,
        };
      }),
      crit = rows.filter((r) => r.critical).map((r) => r.id);
    let crash = null;
    if (i.crashActivity) {
      const a = i.activities.find((x) => x.id === i.crashActivity);
      need(a && a.d - i.crashBy >= 1, "crash activity must exist and keep duration >= 1");
      const c2 = calc(i.activities.map((x) => (x.id === a.id ? { ...x, d: x.d - i.crashBy } : x)));
      crash = {
        activity: a.id,
        shortenedBy: i.crashBy,
        newDuration: c2.T,
        saved: c.T - c2.T,
        verdict:
          c.T - c2.T === 0
            ? "No saving: activity is not critical (or another path becomes critical)"
            : c.T - c2.T < i.crashBy
              ? "Partial saving: a parallel path became critical"
              : "Full saving",
      };
    }
    return {
      projectDuration: c.T,
      criticalPath: crit.join(" > "),
      activities: rows,
      crashAnalysis: crash,
      svg: gantt({
        title: "Critical path (red)",
        rows: rows.map((r) => ({
          label: `${r.id} ${r.name}`,
          start: r.ES,
          end: r.EF,
          critical: r.critical,
        })),
      }),
      note: "Durations are single-point estimates: use PERT or Monte Carlo for uncertainty.",
    };
  },
});
