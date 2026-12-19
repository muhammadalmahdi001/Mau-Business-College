// A44 DEV017 — dependency inventory: every installed package from package-lock.json with direct/transitive, production/development, missing integrity hashes and duplicated versions.
import { parseLock, inventorySummary } from "./a44-dev-rules.js";
import { readRel, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { mustBeDev, bounded, asTableOf, type Actor } from "./a44-kit.js";

export function load() {
  const lock = readRel("package-lock.json");
  const pkg = readRel("package.json");
  if (!lock || !pkg) return null;
  const p = JSON.parse(pkg) as {
    name?: string;
    version?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const direct = new Set([
    ...Object.keys(p.dependencies ?? {}),
    ...Object.keys(p.devDependencies ?? {}),
  ]);
  return {
    name: p.name ?? "app",
    version: p.version ?? "0.0.0",
    packages: parseLock(JSON.parse(lock), direct),
  };
}
export async function summary(actor: Actor) {
  mustBeDev(actor);
  const l = load();
  if (!l) return { available: false, note: NOT_DEPLOYED };
  return { available: true, name: l.name, version: l.version, ...inventorySummary(l.packages) };
}
export async function list(
  actor: Actor,
  o: { q?: string; scope?: "prod" | "dev" | "direct"; limit?: number } = {},
) {
  mustBeDev(actor);
  const l = load();
  if (!l) return { available: false, note: NOT_DEPLOYED, rows: [] };
  let rows = l.packages;
  if (o.scope === "prod") rows = rows.filter((r) => !r.dev);
  if (o.scope === "dev") rows = rows.filter((r) => r.dev);
  if (o.scope === "direct") rows = rows.filter((r) => r.direct);
  if (o.q) rows = rows.filter((r) => r.name.toLowerCase().includes(o.q!.toLowerCase()));
  return {
    available: true,
    total: rows.length,
    rows: rows
      .slice(0, bounded(o.limit, 100, 1, 1000))
      .map((r) => ({
        name: r.name,
        version: r.version,
        direct: r.direct,
        dev: r.dev,
        license: r.license,
      })),
  };
}
export async function table(actor: Actor) {
  const r = await list(actor, { limit: 1000 });
  return asTableOf(
    "dev-deps",
    "Dependency inventory",
    [
      { key: "name", label: "Package" },
      { key: "version", label: "Version" },
      { key: "direct", label: "Direct" },
      { key: "dev", label: "Dev only" },
      { key: "license", label: "Licence" },
    ],
    r.rows as unknown as Record<string, unknown>[],
    r.available ? undefined : r.note,
  );
}
