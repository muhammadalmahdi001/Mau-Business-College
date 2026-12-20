import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SERVICES_BY_CODE } from "../../src/backend/services";
import { INPUT_SCHEMAS } from "../../src/backend/core/input-schemas";
import { PoeError } from "../../src/backend/core/service";

// Field-level request validation, per feature: starting from a request the real service accepted (tests/b7/baselines.json), removing a required field or giving a
// declared field the wrong type must be refused with a 422 that NAMES that field, before any service logic runs.
type Rec = { code: string; input: any; roles: string[]; id: string; now: string };
const BASE: Record<string, Rec> = JSON.parse(
  readFileSync(new URL("./baselines.json", import.meta.url), "utf8"),
);
const WRONG: Record<string, unknown> = {
  s: 12345,
  n: "not a number",
  b: "yes",
  sa: "not a list",
  na: "not a list",
  e: "__not_an_option__",
  o: "not an object",
  a: "not a list",
};
const run = (code: string, input: unknown, r: Rec) =>
  SERVICES_BY_CODE[code].execute(input as never, {
    actor: { id: r.id, roles: r.roles as any },
    now: () => new Date(r.now),
  });
const fieldsOf = (e: unknown): string[] =>
  e instanceof PoeError && e.status === 422
    ? (((e.details as any)?.fields ?? []) as Array<{ field: string }>).map((f) => f.field)
    : [];

for (const [code, rec] of Object.entries(BASE).sort()) {
  const schema = INPUT_SCHEMAS[code];
  if (!schema || !SERVICES_BY_CODE[code]) continue;
  test(`${code}: schema validation names a missing required field and a wrongly typed field`, async () => {
    let checked = 0;
    for (const [name, kind, required] of schema) {
      if (!(name in rec.input)) continue;
      if (required) {
        const m = { ...rec.input };
        delete m[name];
        await assert.rejects(
          async () => run(code, m, rec),
          (e) => fieldsOf(e).includes(name),
          `${code}: missing ${name} was not reported by name`,
        );
        checked++;
      }
      if (kind !== "x" && kind in WRONG) {
        const m = { ...rec.input, [name]: WRONG[kind] };
        await assert.rejects(
          async () => run(code, m, rec),
          (e) => fieldsOf(e).includes(name),
          `${code}: wrong type for ${name} was not reported by name`,
        );
        checked++;
      }
    }
    await assert.rejects(
      async () => run(code, [], rec),
      (e) => fieldsOf(e).includes("(body)"),
    );
  });
}
