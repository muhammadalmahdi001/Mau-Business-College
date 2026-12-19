import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { topo } from "../../core/lib/graph.mjs";
export default svc({
  id: "AUT-115",
  lab: "AUTLAB",
  title: "Progression unlock engine: prerequisite graph with competency gating",
  summary:
    "Evaluates which units/tasks a learner may start from a prerequisite graph (AND/OR rules) and their competent results, validating the graph for cycles and unreachable items and explaining exactly what blocks each locked item.",
  fields: [
    f("items", "json", [
      { id: "U1", title: "Network fundamentals", requires: [] },
      { id: "U2", title: "Switching & VLANs", requires: ["U1"] },
      { id: "U3", title: "Routing", requires: ["U1"] },
      { id: "U4", title: "WAN design", requires: ["U2", "U3"] },
      { id: "U5", title: "Capstone", requires: ["U4", { anyOf: ["P1", "P2"] }] },
      { id: "P1", title: "Placement A", requires: ["U2"] },
      { id: "P2", title: "Placement B", requires: ["U3"] },
    ]),
    f("competent", "json", ["U1", "U2"]),
  ],
  run(i) {
    const ids = new Set(i.items.map((x) => x.id));
    need(ids.size === i.items.length, "duplicate item ids");
    const deps = (x) => x.requires.flatMap((r) => (typeof r === "string" ? [r] : r.anyOf));
    for (const x of i.items)
      for (const d of deps(x)) need(ids.has(d), `${x.id} requires unknown item ${d}`);
    const t = topo(
      [...ids],
      i.items.flatMap((x) => deps(x).map((d) => [d, x.id])),
    );
    need(
      !t.cyclic,
      `prerequisite cycle among ${t.stuck.join(", ")}: nobody could ever unlock these`,
    );
    const done = new Set(i.competent);
    for (const c of done) need(ids.has(c), `competent item ${c} not in the graph`);
    const sat = (r) => (typeof r === "string" ? done.has(r) : r.anyOf.some((a) => done.has(a))),
      rows = i.items.map((x) => {
        if (done.has(x.id)) return { id: x.id, title: x.title, state: "COMPLETE" };
        const miss = x.requires.filter((r) => !sat(r));
        return miss.length
          ? {
              id: x.id,
              title: x.title,
              state: "LOCKED",
              blockedBy: miss.map((r) =>
                typeof r === "string" ? r : `one of ${r.anyOf.join("/")}`,
              ),
            }
          : { id: x.id, title: x.title, state: "AVAILABLE" };
      }),
      depth = {};
    for (const id of t.order) {
      const it = i.items.find((x) => x.id === id);
      depth[id] = Math.max(-1, ...deps(it).map((d) => depth[d])) + 1;
    }
    return {
      items: rows,
      available: rows.filter((r) => r.state === "AVAILABLE").map((r) => r.id),
      progressPct: Math.round((done.size / ids.size) * 100),
      longestChainLength: Math.max(...Object.values(depth)) + 1,
      criticalNext:
        rows
          .filter((r) => r.state === "AVAILABLE")
          .sort(
            (a, b) =>
              i.items.filter((x) => deps(x).includes(b.id)).length -
              i.items.filter((x) => deps(x).includes(a.id)).length,
          )[0]?.id || null,
      note: "criticalNext = the available item that unlocks the most other items.",
    };
  },
});
