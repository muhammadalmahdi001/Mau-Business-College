// A44 DEV013 — feature configuration documentation: finds every environment variable the code reads, shows which are missing from .env.example or have no default, lists admin-set learning policies, and writes the result as Markdown.
import { prisma } from "./prisma.js";
import { envUsage, envExampleNames } from "./a44-dev-rules.js";
import { walkFiles, readRel, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { mustBeDev, type Actor } from "./a44-kit.js";

export async function report(actor: Actor) {
  mustBeDev(actor);
  const files = walkFiles("src", [".ts"]);
  if (!files.length) return { available: false, note: NOT_DEPLOYED };
  const use = envUsage(files);
  const ex = envExampleNames(readRel(".env.example") ?? "");
  const rows = use.map((u) => ({
    ...u,
    documented: ex.has(u.name),
    secret: /(SECRET|KEY|TOKEN|PASSWORD|DSN)/.test(u.name),
  }));
  const policies = await prisma.a44PolicyValue
    .findMany({ take: 200, orderBy: { key: "asc" } })
    .catch(() => []);
  return {
    available: true,
    variables: rows.length,
    undocumented: rows.filter((r) => !r.documented).length,
    requiredNoDefault: rows.filter((r) => !r.hasDefault && !r.documented).length,
    rows,
    policies: policies.map((p) => ({
      key: p.key,
      scope: p.scope,
      scopeId: p.scopeId,
      value: p.value,
    })),
  };
}
export async function markdown(actor: Actor) {
  const r = await report(actor);
  if (!r.available || !r.rows || !r.policies)
    return { markdown: `# Configuration\n\n${r.note ?? "Not available."}\n` };
  const lines = [
    "# Configuration reference",
    "",
    `${r.variables} environment variables are read by the API; ${r.undocumented} are missing from .env.example.`,
    "",
    "| Variable | Default in code | In .env.example | Secret | Used in |",
    "|---|---|---|---|---|",
    ...r.rows.map(
      (x) =>
        `| ${x.name} | ${x.hasDefault ? "yes" : "no"} | ${x.documented ? "yes" : "NO"} | ${x.secret ? "yes" : ""} | ${x.files.join(", ")} |`,
    ),
  ];
  if (r.policies.length)
    lines.push(
      "",
      "## Learning policies set by administrators",
      "",
      ...r.policies.map(
        (p) =>
          `- ${p.key} (${p.scope}${p.scopeId ? ":" + p.scopeId : ""}) = ${JSON.stringify(p.value)}`,
      ),
    );
  return { markdown: lines.join("\n") };
}
