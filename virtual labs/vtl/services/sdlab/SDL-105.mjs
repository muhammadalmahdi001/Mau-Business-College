import { svc, f } from "../../core/define.mjs";
import { need, VErr } from "../../core/util.mjs";
// Semantic-version range solver with backtracking, conflict explanation and install order.
const pv = (v) => {
    const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (!m) throw new VErr(`invalid version "${v}"`);
    return [+m[1], +m[2], +m[3]];
  },
  cmp = (a, b) => {
    for (let k = 0; k < 3; k++) if (a[k] !== b[k]) return a[k] - b[k];
    return 0;
  };
const comp = (c) => {
  c = c.trim();
  if (c === "*" || c === "" || c === "x") return [() => true];
  let m;
  if ((m = c.match(/^\^(\d+)\.(\d+)\.(\d+)$/))) {
    const lo = [+m[1], +m[2], +m[3]],
      hi = lo[0] > 0 ? [lo[0] + 1, 0, 0] : lo[1] > 0 ? [0, lo[1] + 1, 0] : [0, 0, lo[2] + 1];
    return [(v) => cmp(v, lo) >= 0 && cmp(v, hi) < 0];
  }
  if ((m = c.match(/^~(\d+)\.(\d+)\.(\d+)$/))) {
    const lo = [+m[1], +m[2], +m[3]],
      hi = [lo[0], lo[1] + 1, 0];
    return [(v) => cmp(v, lo) >= 0 && cmp(v, hi) < 0];
  }
  if ((m = c.match(/^(>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/))) {
    const t = pv(m[2]),
      op = m[1] || "=";
    return [
      (v) => {
        const d = cmp(v, t);
        return op === "="
          ? d === 0
          : op === ">="
            ? d >= 0
            : op === "<="
              ? d <= 0
              : op === ">"
                ? d > 0
                : d < 0;
      },
    ];
  }
  if ((m = c.match(/^(\d+)\.(x|\*)$/))) return [(v) => v[0] === +m[1]];
  if ((m = c.match(/^(\d+)\.(\d+)\.(x|\*)$/))) return [(v) => v[0] === +m[1] && v[1] === +m[2]];
  throw new VErr(`unsupported version range "${c}"`);
};
const sat = (v, range) =>
  String(range)
    .split(/[\s,]+/)
    .filter(Boolean)
    .every((c) => comp(c).every((fn) => fn(pv(v))));
export default svc({
  id: "SDL-105",
  lab: "SDLAB",
  title: "Dependency resolver: semver ranges, conflicts & install order",
  summary:
    "Resolves a project dependency tree against a package registry using ^, ~, comparison and x-ranges with backtracking (newest compatible versions first), explains unsatisfiable conflicts, and prints a lockfile plus dependency-first install order.",
  fields: [
    f("registry", "json", {
      app: {},
      web: { "2.1.0": { http: "^1.0.0" }, "2.0.0": { http: "^1.0.0" } },
      http: {
        "1.3.0": { util: "~2.4.0" },
        "1.2.0": { util: "^2.0.0" },
        "2.0.0": { util: "^3.0.0" },
      },
      util: { "3.0.0": {}, "2.5.1": {}, "2.4.2": {}, "2.4.0": {}, "2.0.0": {} },
      log: { "1.0.0": { util: "^2.0.0" } },
    }),
    f("root", "json", { web: "^2.0.0", log: "^1.0.0" }),
  ],
  run(i) {
    const R = i.registry;
    need(R && typeof R === "object", "registry must be an object");
    const conflicts = [];
    let steps = 0;
    const solve = (queue, chosen, cons) => {
      if (steps++ > 20000) throw new VErr("resolution too large (>20000 steps)");
      if (!queue.length) return chosen;
      const [pkg, range, by] = queue[0],
        rest = queue.slice(1);
      const c2 = { ...cons, [pkg]: [...(cons[pkg] || []), { range, by }] };
      if (chosen[pkg]) {
        if (sat(chosen[pkg], range)) return solve(rest, chosen, c2);
        conflicts.push(
          `${by} needs ${pkg} ${range}, but ${chosen[pkg]} is already selected for ${
            c2[pkg]
              .filter((x) => x.by !== by)
              .map((x) => `${x.by} (${x.range})`)
              .join(", ") || "another requirement"
          }`,
        );
        return null;
      }
      need(R[pkg], `package "${pkg}" (required by ${by}) is not in the registry`);
      const cands = Object.keys(R[pkg])
        .filter((v) => c2[pkg].every((c) => sat(v, c.range)))
        .sort((a, b) => cmp(pv(b), pv(a)));
      if (!cands.length) {
        conflicts.push(
          `no version of ${pkg} satisfies ${c2[pkg].map((x) => `${x.range} (from ${x.by})`).join(" AND ")}`,
        );
        return null;
      }
      for (const v of cands) {
        const r = solve(
          [...rest, ...Object.entries(R[pkg][v] || {}).map(([d, rg]) => [d, rg, `${pkg}@${v}`])],
          { ...chosen, [pkg]: v },
          c2,
        );
        if (r) return r;
      }
      return null;
    };
    const res = solve(
      Object.entries(i.root).map(([d, rg]) => [d, rg, "root"]),
      {},
      {},
    );
    if (!res)
      return {
        resolved: false,
        conflicts: [...new Set(conflicts)].slice(-8),
        advice:
          "Relax a range, upgrade the package that pins the old dependency, or use an override/resolution only after testing.",
      };
    const order = [],
      seen = new Set(),
      visit = (p, stack = []) => {
        if (seen.has(p) || stack.includes(p)) return;
        seen.add(p);
        for (const d of Object.keys(R[p][res[p]] || {})) visit(d, [...stack, p]);
        order.push(`${p}@${res[p]}`);
      };
    Object.keys(res).forEach((p) => visit(p));
    return {
      resolved: true,
      lockfile: res,
      installOrder: order,
      packages: Object.keys(res).length,
      upgradesAvoided: Object.keys(res)
        .filter((p) => Object.keys(R[p]).some((v) => cmp(pv(v), pv(res[p])) > 0))
        .map((p) => `${p}: ${res[p]} chosen, newer exists`),
      backtrackedConflicts: [...new Set(conflicts)].slice(0, 6),
    };
  },
});
