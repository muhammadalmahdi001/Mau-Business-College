import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { lines, diffOps, unified, applyUnified } from "../../core/lib/diff.mjs";
export default svc({
  id: "SDL-109",
  lab: "SDLAB",
  title: "Diff engine: unified diff, patch apply & verification",
  summary:
    "Computes a line diff (longest common subsequence), prints a standard unified diff with context, applies the patch back to prove it reproduces the new text, and shows a patch being rejected against a different base.",
  fields: [
    f(
      "a",
      "area",
      "def total(items):\n    t = 0\n    for i in items:\n        t += i.price\n    return t\n",
    ),
    f(
      "b",
      "area",
      "def total(items, vat=0.16):\n    t = 0\n    for i in items:\n        t += i.price * i.qty\n    return round(t * (1 + vat), 2)\n",
    ),
    f("otherBase", "area", "def total(items):\n    return sum(i.price for i in items)\n"),
    f("context", "number", 2),
  ],
  run(i) {
    need(i.context >= 0 && i.context <= 10, "context 0-10");
    const A = lines(i.a),
      B = lines(i.b),
      ops = diffOps(A, B),
      patch = unified(A, B, i.context, "a/file", "b/file"),
      add = ops.filter((o) => o.t === "+").length,
      del = ops.filter((o) => o.t === "-").length,
      same = ops.length - add - del;
    let reproduces = false,
      other;
    try {
      reproduces = JSON.stringify(applyUnified(A, patch)) === JSON.stringify(B);
    } catch (e) {
      reproduces = false;
    }
    try {
      applyUnified(lines(i.otherBase), patch);
      other = "applied (unexpected: bases happen to agree)";
    } catch (e) {
      other = `REJECTED: ${e.message}`;
    }
    return {
      unifiedDiff: patch || "(no differences)",
      linesAdded: add,
      linesRemoved: del,
      linesUnchanged: same,
      similarityPct: Math.round(((2 * same) / (A.length + B.length || 1)) * 10000) / 100,
      patchReproducesNewText: reproduces,
      patchAgainstDifferentBase: other,
      lesson:
        "A patch carries context lines so it refuses to apply to the wrong base instead of silently corrupting it.",
    };
  },
});
