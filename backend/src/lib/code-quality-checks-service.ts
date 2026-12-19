// A44 DEV022 — code quality checks: measures file size, very long lines, any-types, type-check suppressions, TODO markers, empty catch blocks and stray console logs across the source, gives a score and the worst files.
import {
  codeQuality,
  qualityFindings,
  qualityScore,
  QUALITY_LIMITS,
  type Quality,
} from "./a44-dev-rules.js";
import { walkFiles, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { mustBeDev, bounded, asTableOf, type Actor } from "./a44-kit.js";

export const measure = (files: { file: string; text: string }[]): Quality[] =>
  files.map((f) => codeQuality(f.file, f.text));
export async function report(actor: Actor, o: { sub?: string; top?: number } = {}) {
  mustBeDev(actor);
  const files = walkFiles(o.sub ?? "src", [".ts", ".tsx"]);
  if (!files.length) return { available: false, note: NOT_DEPLOYED };
  const q = measure(files);
  const f = q.flatMap(qualityFindings);
  const worst = q
    .map((x) => ({ file: x.file, issues: qualityFindings(x).length, lines: x.lines }))
    .filter((x) => x.issues)
    .sort((a, b) => b.issues - a.issues)
    .slice(0, bounded(o.top, 15, 1, 100));
  return {
    available: true,
    files: q.length,
    lines: q.reduce((s, x) => s + x.lines, 0),
    score: qualityScore(q),
    limits: QUALITY_LIMITS,
    findings: f.length,
    worst,
    totals: {
      any: q.reduce((s, x) => s + x.anyCount, 0),
      tsSuppress: q.reduce((s, x) => s + x.tsIgnore, 0),
      todo: q.reduce((s, x) => s + x.todo, 0),
      emptyCatch: q.reduce((s, x) => s + x.emptyCatch, 0),
    },
  };
}
export async function table(actor: Actor) {
  mustBeDev(actor);
  const files = walkFiles("src", [".ts", ".tsx"]);
  const f = measure(files).flatMap(qualityFindings);
  return asTableOf(
    "dev-quality",
    "Code quality findings",
    [
      { key: "file", label: "File" },
      { key: "rule", label: "Rule" },
      { key: "severity", label: "Severity" },
      { key: "detail", label: "Detail" },
    ],
    f.slice(0, 500) as unknown as Record<string, unknown>[],
    files.length ? undefined : NOT_DEPLOYED,
  );
}
