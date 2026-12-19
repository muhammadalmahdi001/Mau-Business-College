// A44 DEV023 — static security analysis: scans the TypeScript source for risky patterns (eval, shell strings, unsafe SQL, switched-off TLS, weak randomness, open CORS) and reports them by severity; tests are skipped.
import { staticSecurity, type Finding } from "./a44-dev-rules.js";
import { walkFiles, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { mustBeDev, audit, asTableOf, type Actor } from "./a44-kit.js";

export const analyse = (files: { file: string; text: string }[]): Finding[] =>
  files.flatMap((f) => staticSecurity(f.file, f.text));
export async function run(actor: Actor, o: { minSeverity?: "low" | "medium" | "high" } = {}) {
  mustBeDev(actor);
  const files = walkFiles("src", [".ts"]);
  if (!files.length) return { available: false, note: NOT_DEPLOYED, findings: [] as Finding[] };
  const rank = { low: 0, medium: 1, high: 2 };
  const all = analyse(files).filter((f) => rank[f.severity] >= rank[o.minSeverity ?? "low"]);
  const byRule = new Map<string, number>();
  for (const f of all) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  await audit(actor.id, "dev.static_security", "Repo", "src", {
    scanned: files.length,
    findings: all.length,
  });
  return {
    available: true,
    scanned: files.length,
    high: all.filter((f) => f.severity === "high").length,
    medium: all.filter((f) => f.severity === "medium").length,
    low: all.filter((f) => f.severity === "low").length,
    byRule: [...byRule.entries()]
      .map(([rule, count]) => ({ rule, count }))
      .sort((a, b) => b.count - a.count),
    findings: all.sort((a, b) => rank[b.severity] - rank[a.severity]).slice(0, 300),
  };
}
export async function table(actor: Actor) {
  const r = await run(actor);
  return asTableOf(
    "dev-static-security",
    "Static security analysis",
    [
      { key: "file", label: "File" },
      { key: "line", label: "Line" },
      { key: "rule", label: "Rule" },
      { key: "severity", label: "Severity" },
      { key: "detail", label: "Problem" },
    ],
    r.findings as unknown as Record<string, unknown>[],
    r.available ? undefined : r.note,
  );
}
