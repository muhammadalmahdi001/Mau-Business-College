import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import { runJs, deepEq } from "../../core/sandbox.mjs";
export default svc({
  id: "SDL-015",
  lab: "SDLAB",
  title: "Code quality & style checker",
  summary:
    "Static checks on JavaScript: var, loose equality, naming, line length, tabs/space mix, long functions, deep nesting, console leftovers, TODOs; returns line-anchored findings and a score.",
  fields: [
    f(
      "code",
      "area",
      'var total_count = 0;\nfunction CalcTotal(items) {\n\tfor (var i = 0; i < items.length; i++) {\n\t    if (items[i].price == 0) { console.log("free", items[i]); }\n        total_count += items[i].price;   \n    }\n    // TODO handle discounts\n    return total_count;\n}\n',
    ),
    f("maxLine", "number", 100),
  ],
  run(i) {
    const L = String(i.code).split("\n"),
      F = [];
    const add = (line, rule, msg, w) => F.push({ line, rule, msg, w });
    let depth = 0,
      fnStart = null,
      fnDepth = 0;
    L.forEach((s, k) => {
      const n = k + 1;
      if (s.length > i.maxLine) add(n, "max-len", `${s.length} chars > ${i.maxLine}`, 1);
      if (/[ \t]+$/.test(s)) add(n, "trailing-space", "trailing whitespace", 0.5);
      if (/^\t/.test(s) && /^ +\S/.test(L.find((x) => /^ +\S/.test(x)) || ""))
        add(n, "mixed-indent", "tabs mixed with spaces in this file", 1);
      if (/\bvar\s/.test(s)) add(n, "no-var", "use let/const instead of var", 2);
      if (/[^=!]==[^=]/.test(s) || /!=[^=]/.test(s))
        add(n, "eqeqeq", "use === / !== (strict equality)", 2);
      if (/console\.(log|debug)/.test(s)) add(n, "no-console", "remove debugging output", 1);
      if (/TODO|FIXME/.test(s)) add(n, "todo", "unresolved TODO/FIXME", 0.5);
      let m;
      if (
        (m = s.match(/\b(?:let|const|var)\s+([A-Za-z_$][\w$]*)/)) &&
        /_[a-z]/.test(m[1]) &&
        !/^[A-Z_0-9]+$/.test(m[1])
      )
        add(n, "camelcase", `variable "${m[1]}" should be camelCase`, 1);
      if ((m = s.match(/function\s+([A-Za-z_$][\w$]*)/)) && /^[A-Z]/.test(m[1]))
        add(
          n,
          "naming",
          `function "${m[1]}" should start lower-case (PascalCase is for classes/constructors)`,
          1,
        );
      const o = (s.match(/\{/g) || []).length,
        c = (s.match(/\}/g) || []).length;
      if (/function\s|=>\s*\{/.test(s) && fnStart === null) {
        fnStart = n;
        fnDepth = depth;
      }
      depth += o - c;
      if (depth > 4) add(n, "max-depth", `nesting depth ${depth} > 4`, 1.5);
      if (fnStart !== null && depth <= fnDepth) {
        if (n - fnStart + 1 > 40)
          add(fnStart, "max-lines-per-function", `function is ${n - fnStart + 1} lines (> 40)`, 2);
        fnStart = null;
      }
    });
    const pen = sum(F.map((x) => x.w));
    return {
      score: Math.max(0, round(100 - pen * 3, 0)),
      findings: F.sort((a, b) => a.line - b.line).map(({ w, ...x }) => x),
      summary: F.reduce((o, x) => ((o[x.rule] = (o[x.rule] || 0) + 1), o), {}),
      lines: L.length,
    };
  },
});
