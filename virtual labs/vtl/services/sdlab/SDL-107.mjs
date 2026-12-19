import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { analyseSource } from "../../core/lib/jscomplexity.mjs";
// Complexity metrics from a real JavaScript parse (acorn, ES2025): per-function McCabe cyclomatic complexity, SonarSource cognitive complexity with a
// line-by-line breakdown, control-structure nesting depth, size, parameters, and refactoring risk. See core/lib/jscomplexity.mjs for the exact counting rules.
export default svc({
  id: "SDL-107",
  lab: "SDLAB",
  title: "Cyclomatic & nesting complexity analyser",
  summary:
    "Parses JavaScript properly (ES2025: classes, getters, async/generators, optional chaining, regex and template literals, modules or scripts) and reports for every function McCabe cyclomatic complexity, SonarSource cognitive complexity with the exact lines that earn each point, maximum nesting depth, size and refactoring risk. Syntax errors are reported with line and column.",
  fields: [
    f(
      "code",
      "area",
      'function grade(m, late, coursework) {\n  if (m < 0 || m > 100) { throw new Error("bad"); }\n  let g = "F";\n  if (m >= 70) g = "A"; else if (m >= 60) g = "B"; else if (m >= 50) { if (!late && coursework) g = "C"; else g = "D"; }\n  for (const x of [1,2,3]) { while (x > 5) { if (x % 2) break; } }\n  return late ? g + "*" : g;\n}\nconst add = (a, b) => { return a + b; };',
    ),
    f("thresholdModerate", "number", 10),
    f("thresholdHigh", "number", 20),
    f("cognitiveThreshold", "number", 15),
  ],
  run(i) {
    need(typeof i.code === "string" && i.code.trim().length > 0, "paste some JavaScript");
    need(i.code.length <= 200000, "code limited to 200000 characters");
    need(
      i.thresholdModerate >= 1 && i.thresholdHigh > i.thresholdModerate,
      "thresholdHigh must be greater than thresholdModerate (both >= 1)",
    );
    need(i.cognitiveThreshold >= 1, "cognitiveThreshold must be at least 1");
    const { rows, mode, functionCount } = analyseSource(i.code, i);
    need(rows.length, "no functions or statements found");
    const fns = [...rows].sort(
        (a, b) => b.cyclomatic - a.cyclomatic || b.cognitiveScore - a.cognitiveScore,
      ),
      real = fns.filter((r) => r.kind !== "program");
    return {
      parsedAs: mode === "module" ? "ES module" : "classic script",
      functionCount,
      functions: fns,
      worst: (real[0] || fns[0]).function,
      worstCognitive: [...(real.length ? real : fns)].sort(
        (a, b) => b.cognitiveScore - a.cognitiveScore,
      )[0].function,
      averageCyclomatic:
        Math.round(
          ((real.length ? real : fns).reduce((s, r) => s + r.cyclomatic, 0) /
            (real.length ? real : fns).length) *
            100,
        ) / 100,
      note: "Cyclomatic complexity (McCabe) = decision points + 1 inside the function body, nested functions excluded (they have their own row) - it is the minimum number of tests for basis-path coverage. Cognitive complexity follows SonarSource: nesting makes the same construct cost more, nested functions count towards their parent. Optional chaining and default parameter values are reported as implicitBranches but not added to cyclomatic.",
    };
  },
});
