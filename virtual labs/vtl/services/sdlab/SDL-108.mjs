import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { lines, merge3 } from "../../core/lib/diff.mjs";
export default svc({
  id: "SDL-108",
  lab: "SDLAB",
  title: "Three-way merge with conflict detection",
  summary:
    "Merges two edited versions of a file against their common ancestor (diff3 principle): non-overlapping edits merge automatically, overlapping different edits produce conflict markers, and a chosen resolution strategy can be applied.",
  fields: [
    f("base", "area", "name: lab\nversion: 1\nowner: ict\ntimeout: 30\nmode: strict"),
    f("ours", "area", "name: lab\nversion: 2\nowner: ict\ntimeout: 30\nmode: strict"),
    f("theirs", "area", "name: lab\nversion: 1\nowner: ict\ntimeout: 60\nmode: relaxed"),
    f("strategy", "text", "markers", "", ["markers", "ours", "theirs"]),
  ],
  run(i) {
    const B = lines(i.base),
      O = lines(i.ours),
      T = lines(i.theirs);
    const r = merge3(B, O, T);
    let out = r.merged;
    if (r.conflicts && i.strategy !== "markers") {
      const keep = [];
      let mode = null;
      for (const l of out) {
        if (l === "<<<<<<< ours") mode = "o";
        else if (l === "=======" && mode) mode = "t";
        else if (l === ">>>>>>> theirs") mode = null;
        else if (
          !mode ||
          (mode === "o" && i.strategy === "ours") ||
          (mode === "t" && i.strategy === "theirs")
        )
          keep.push(l);
      }
      out = keep;
    }
    const at = [];
    r.merged.forEach((l, k) => {
      if (l === "<<<<<<< ours") at.push(k + 1);
    });
    return {
      mergedText: out.join("\n"),
      conflicts: r.conflicts,
      conflictStartLines: at,
      autoMergedRegions: r.autoMerged,
      clean: r.conflicts === 0,
      strategyApplied: r.conflicts ? i.strategy : "n/a",
      advice: r.conflicts
        ? "Both sides changed the same lines differently: a person must decide. Never pick a side blindly in configuration or security files."
        : "Changes were independent: safe to merge, but run the tests, since textually clean merges can still be semantically wrong.",
    };
  },
});
