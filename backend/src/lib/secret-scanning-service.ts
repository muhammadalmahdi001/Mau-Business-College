// A44 DEV027 — secret scanning: looks through source and config files for keys, tokens, private keys and passwords in database URLs; placeholders are ignored and every match is shown redacted.
import { scanSecrets, secretFileSkipped, type SecretFinding } from "./a44-dev-rules.js";
import { walkFiles, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { mustBeDev, audit, asTableOf, type Actor } from "./a44-kit.js";

export function scanTexts(files: { file: string; text: string }[]): SecretFinding[] {
  return files
    .filter((f) => !secretFileSkipped(f.file))
    .flatMap((f) => scanSecrets(f.file, f.text));
}
export async function scan(actor: Actor, sub = "") {
  mustBeDev(actor);
  const files = [
    ...walkFiles(sub ? `${sub}` : "src", [
      ".ts",
      ".tsx",
      ".js",
      ".mjs",
      ".json",
      ".yml",
      ".yaml",
      ".env",
      ".sh",
      ".md",
    ]),
    ...(sub ? [] : walkFiles("scripts", [".ts", ".mjs", ".sh"])),
  ];
  if (!files.length)
    return { available: false, note: NOT_DEPLOYED, findings: [] as SecretFinding[] };
  const findings = scanTexts(files);
  await audit(actor.id, "dev.secret_scan", "Repo", sub || "src", {
    scanned: files.length,
    findings: findings.length,
  });
  return {
    available: true,
    scanned: files.length,
    high: findings.filter((f) => f.severity === "high").length,
    medium: findings.filter((f) => f.severity === "medium").length,
    passes: findings.filter((f) => f.severity === "high").length === 0,
    findings: findings.slice(0, 200),
  };
}
export async function table(actor: Actor) {
  const r = await scan(actor);
  return asTableOf(
    "dev-secrets",
    "Secret scan",
    [
      { key: "file", label: "File" },
      { key: "line", label: "Line" },
      { key: "rule", label: "Rule" },
      { key: "severity", label: "Severity" },
      { key: "preview", label: "Match (redacted)" },
    ],
    r.findings as unknown as Record<string, unknown>[],
    r.available ? undefined : r.note,
  );
}
