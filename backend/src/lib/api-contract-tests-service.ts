// A44 DEV005 — API contract tests: checks the OpenAPI document is internally sound (path parameters, success and error responses, request bodies, no duplicates) and validates real response bodies against a documented schema.
import { opsOf, contractFindings, validateJson } from "./a44-dev-rules.js";
import { NOT_DEPLOYED } from "./a44-dev-fs.js";
import { loadSpec } from "./api-authentication-testing-service.js";
import { fail, mustBeDev, type Actor } from "./a44-kit.js";

export async function check(actor: Actor) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return { available: false, note: NOT_DEPLOYED };
  const ops = opsOf(spec);
  const f = contractFindings(ops, spec.components?.schemas ?? {});
  const byRule = new Map<string, number>();
  for (const x of f) byRule.set(x.rule, (byRule.get(x.rule) ?? 0) + 1);
  return {
    available: true,
    openapi: spec.openapi,
    operations: ops.length,
    findings: f.length,
    high: f.filter((x) => x.severity === "high").length,
    passes: f.every((x) => x.severity !== "high"),
    byRule: [...byRule.entries()].map(([rule, count]) => ({ rule, count })),
    list: f.slice(0, 200),
  };
}
/** Validates a response body against a named component schema (for example ErrorBody). */
export async function validateBody(actor: Actor, schemaName: string, body: unknown) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return fail(503, NOT_DEPLOYED);
  const s = spec.components?.schemas?.[schemaName];
  if (!s) return fail(404, `No schema called ${schemaName}.`);
  const problems = validateJson(body, s);
  return { schema: schemaName, valid: problems.length === 0, problems };
}
export async function schemas(actor: Actor) {
  mustBeDev(actor);
  const spec = loadSpec();
  if (!spec) return { available: false, note: NOT_DEPLOYED, names: [] as string[] };
  return { available: true, names: Object.keys(spec.components?.schemas ?? {}) };
}
