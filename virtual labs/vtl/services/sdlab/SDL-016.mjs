import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-016",
  lab: "SDLAB",
  title: "Git concepts simulator",
  summary:
    "Executes write/commit/branch/checkout/merge/log commands on an in-memory repository: fast-forward vs three-way merge, merge-base detection, and genuine file conflicts with markers to resolve.",
  fields: [
    f(
      "script",
      "area",
      'write app.js v1\nwrite README intro\ncommit -m "initial"\nbranch feature\ncheckout feature\nwrite app.js v2-feature\ncommit -m "feature work"\ncheckout main\nwrite app.js v2-main\ncommit -m "main change"\nmerge feature\nstatus\nwrite app.js v3-resolved\ncommit -m "resolve conflict"\nlog',
    ),
  ],
  run(i) {
    const R = { commits: {}, branches: { main: null }, head: "main", wt: {}, merging: null, n: 0 },
      out = [],
      id = () => "c" + String(++R.n).padStart(3, "0"),
      tip = () => R.branches[R.head],
      tree = (c) => (c ? R.commits[c].tree : {}),
      anc = (c) => {
        const s = new Set(),
          st = [c];
        while (st.length) {
          const x = st.pop();
          if (!x || s.has(x)) continue;
          s.add(x);
          R.commits[x].parents.forEach((p) => st.push(p));
        }
        return s;
      };
    const lca = (a, b) => {
        const A = anc(a);
        const q = [b],
          seen = new Set();
        while (q.length) {
          const x = q.shift();
          if (A.has(x)) return x;
          if (seen.has(x)) continue;
          seen.add(x);
          R.commits[x].parents.forEach((p) => q.push(p));
        }
        return null;
      },
      dirty = () => JSON.stringify(R.wt) !== JSON.stringify(tree(tip()));
    for (const raw of i.script
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const m = raw.match(/^(\w+)\s*(.*)$/),
        cmd = m[1],
        rest = m[2],
        o = { cmd: raw, out: "" };
      out.push(o);
      try {
        if (cmd === "write") {
          const [fn, ...c] = rest.split(" ");
          need(fn, "write <file> <content>");
          R.wt[fn] = c.join(" ");
        } else if (cmd === "rm") {
          need(rest in R.wt, `pathspec '${rest}' did not match`);
          delete R.wt[rest];
        } else if (cmd === "commit") {
          const msg = (rest.match(/-m\s+"?([^"]*)"?/) || [])[1];
          need(msg, 'commit requires -m "message"');
          need(
            !Object.values(R.wt).some((v) => /^<<<<<<< /m.test(v)),
            "unresolved conflict markers in working tree",
          );
          if (!dirty() && !R.merging) {
            o.out = "nothing to commit, working tree clean";
            continue;
          }
          const c = id();
          R.commits[c] = {
            parents: [tip(), R.merging].filter(Boolean),
            tree: { ...R.wt },
            msg,
            branch: R.head,
          };
          R.branches[R.head] = c;
          o.out = `[${R.head} ${c}] ${msg}${R.merging ? " (merge commit)" : ""}`;
          R.merging = null;
        } else if (cmd === "branch") {
          need(rest && !(rest in R.branches), `branch '${rest}' exists or invalid`);
          need(tip(), "cannot branch before first commit");
          R.branches[rest] = tip();
          o.out = `branch ${rest} at ${tip()}`;
        } else if (cmd === "checkout") {
          need(rest in R.branches, `unknown branch '${rest}'`);
          need(!dirty() && !R.merging, "local changes would be overwritten: commit first");
          R.head = rest;
          R.wt = { ...tree(tip()) };
          o.out = `on ${rest}`;
        } else if (cmd === "merge") {
          need(rest in R.branches && rest !== R.head, `cannot merge '${rest}'`);
          need(!dirty(), "commit or discard changes before merging");
          const a = tip(),
            b = R.branches[rest],
            base = lca(a, b);
          if (anc(a).has(b)) o.out = "Already up to date.";
          else if (base === a) {
            R.branches[R.head] = b;
            R.wt = { ...tree(b) };
            o.out = `Fast-forward to ${b}`;
          } else {
            const T = [tree(base), tree(a), tree(b)],
              files = new Set(T.flatMap((t) => Object.keys(t))),
              res = { ...tree(a) },
              conflicts = [];
            for (const fl of files) {
              const [x, y, z] = T.map((t) => t[fl]);
              if (y === z) {
                if (y === undefined) delete res[fl];
                else res[fl] = y;
              } else if (x === y) {
                if (z === undefined) delete res[fl];
                else res[fl] = z;
              } else if (x === z) {
                /* ours */
              } else {
                conflicts.push(fl);
                res[fl] = `<<<<<<< ${R.head}\n${y}\n=======\n${z}\n>>>>>>> ${rest}`;
              }
            }
            R.wt = res;
            R.merging = b;
            o.out = conflicts.length
              ? `CONFLICT in ${conflicts.join(", ")}. Resolve (write the file), then commit.`
              : `Merged ${rest} cleanly (base ${base}); run commit to record the merge`;
            if (!conflicts.length) R.wt = res;
          }
        } else if (cmd === "status")
          o.out = `On ${R.head}${R.merging ? " (merge in progress)" : ""}; ${
            Object.entries(R.wt)
              .filter(([k, v]) => v !== tree(tip())[k] || /^<<<<<<</.test(v))
              .map(([k, v]) => `${/^<<<<<<</.test(v) ? "both modified" : "modified"}: ${k}`)
              .join("; ") || "clean"
          }`;
        else if (cmd === "log")
          o.out = [...anc(tip())]
            .sort()
            .reverse()
            .map(
              (c) => `${c} ${R.commits[c].msg}${R.commits[c].parents.length > 1 ? " [merge]" : ""}`,
            )
            .join("\n");
        else throw new VErr(`git: '${cmd}' is not a supported command`);
      } catch (e) {
        o.out = `error: ${e.message}`;
      }
    }
    return {
      transcript: out,
      branches: R.branches,
      head: R.head,
      workingTree: R.wt,
      commits: Object.entries(R.commits).map(([k, c]) => ({
        id: k,
        parents: c.parents,
        msg: c.msg,
        branch: c.branch,
      })),
      conflictOpen: !!R.merging,
    };
  },
});
