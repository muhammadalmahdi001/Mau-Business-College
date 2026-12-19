import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-009",
  lab: "SDLAB",
  title: "Flowchart validator & path tracer",
  summary:
    "Validates a student flowchart graph (single start, reachable end, decision branches, dead ends, unreachable nodes, loops without exit) and enumerates execution paths.",
  fields: [
    f("nodes", "json", [
      { id: "s", type: "start", label: "Start" },
      { id: "a", type: "io", label: "Read mark" },
      { id: "d", type: "decision", label: "mark >= 50?" },
      { id: "p", type: "process", label: "grade = Pass" },
      { id: "q", type: "process", label: "grade = Fail" },
      { id: "o", type: "io", label: "Print grade" },
      { id: "e", type: "end", label: "End" },
      { id: "x", type: "process", label: "orphan" },
    ]),
    f("edges", "json", [
      { from: "s", to: "a" },
      { from: "a", to: "d" },
      { from: "d", to: "p", label: "Yes" },
      { from: "d", to: "q", label: "No" },
      { from: "p", to: "o" },
      { from: "q", to: "o" },
      { from: "o", to: "e" },
    ]),
  ],
  run(i) {
    const N = Object.fromEntries(i.nodes.map((n) => [n.id, n])),
      out = (id) => i.edges.filter((e) => e.from === id),
      inn = (id) => i.edges.filter((e) => e.to === id),
      issues = [],
      add = (sev, msg) => issues.push({ sev, msg });
    const starts = i.nodes.filter((n) => n.type === "start"),
      ends = i.nodes.filter((n) => n.type === "end");
    if (starts.length !== 1) add("error", `Exactly one Start required, found ${starts.length}`);
    if (!ends.length) add("error", "At least one End required");
    for (const e of i.edges) {
      if (!N[e.from] || !N[e.to]) add("error", `Edge ${e.from}→${e.to} references unknown node`);
    }
    for (const n of i.nodes) {
      const o = out(n.id),
        c = inn(n.id);
      if (n.type === "start" && c.length) add("error", "Start must have no incoming arrows");
      if (n.type === "end" && o.length)
        add("error", `End "${n.label}" must have no outgoing arrows`);
      if (n.type === "decision") {
        if (o.length !== 2)
          add("error", `Decision "${n.label}" needs exactly 2 outgoing branches (has ${o.length})`);
        else if (
          new Set(o.map((e) => String(e.label || "").toLowerCase())).size < 2 ||
          o.some((e) => !e.label)
        )
          add("warn", `Decision "${n.label}" branches should be labelled Yes/No`);
      } else if (!["end"].includes(n.type) && o.length === 0)
        add("error", `Dead end at "${n.label}" (no outgoing arrow)`);
      else if (!["decision", "end"].includes(n.type) && o.length > 1)
        add("error", `"${n.label}" has ${o.length} outgoing arrows; use a decision`);
    }
    const seen = new Set();
    if (starts[0]) {
      const st = [starts[0].id];
      while (st.length) {
        const x = st.pop();
        if (seen.has(x)) continue;
        seen.add(x);
        out(x).forEach((e) => st.push(e.to));
      }
    }
    for (const n of i.nodes)
      if (starts[0] && !seen.has(n.id)) add("warn", `Unreachable node "${n.label}"`);
    const paths = [];
    if (starts[0] && !issues.some((x) => x.msg.includes("unknown"))) {
      const walk = (id, path, visits) => {
        if (paths.length >= 12) return;
        const n = N[id];
        path = [...path, n.label];
        if (n.type === "end") return paths.push(path.join(" → "));
        if (visits[id] >= 2) return paths.push(path.join(" → ") + " → … (loop)");
        for (const e of out(id)) walk(e.to, path, { ...visits, [id]: (visits[id] || 0) + 1 });
      };
      walk(starts[0].id, [], {});
    }
    const loops = paths.filter((p) => p.endsWith("(loop)"));
    if (loops.length && !ends.some((e) => seen.has(e.id)))
      add("error", "A loop exists and no End is reachable: infinite loop");
    return {
      valid: !issues.some((x) => x.sev === "error"),
      issues,
      paths,
      decisions: i.nodes.filter((n) => n.type === "decision").length,
      cyclomaticComplexity: seen.size
        ? i.edges.filter((e) => seen.has(e.from)).length - seen.size + 2
        : 0,
    };
  },
});
