import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { PANELS, PANEL_BY_CODE } from "../../src/frontend/b5/panels/specs/registry";
import { coerce, initialValues, headline } from "../../src/frontend/b5/kit/coerce";
import { SERVICES_BY_CODE } from "../../src/backend/services";
import type { Actor } from "../../src/backend/core/types";

const ADMIN: Actor = {
  id: "U-admin",
  roles: [
    "system_admin",
    "institution_admin",
    "registrar",
    "qa_officer",
    "programme_coordinator",
    "internal_assessor",
    "internal_verifier",
    "trainer",
  ],
};

test("POE-FRONT-PANELS: every panel is wired to a service that exists and has a unique code", () => {
  const seen = new Set<string>();
  for (const p of PANELS) {
    assert.ok(SERVICES_BY_CODE[p.code], `${p.code} has no backend service`);
    assert.ok(!seen.has(p.code), `duplicate panel ${p.code}`);
    seen.add(p.code);
  }
  assert.ok(PANELS.length >= 100, `only ${PANELS.length} panels`);
  assert.equal(Object.keys(PANEL_BY_CODE).length, PANELS.length);
});

test("POE-FRONT-PANELS: every panel's default form values build a request that the real service accepts or refuses with a domain error (never crashes)", async () => {
  const clock = { now: new Date("2026-10-22T09:00:00Z") };
  const app = createApp({ secret: "z".repeat(40), clock: () => clock.now });
  await seedDemo(app);
  const bad: string[] = [];
  const outcomes: Record<string, string> = {};
  for (const p of PANELS) {
    const c = coerce(p, initialValues(p.fields));
    if (!c.ok) {
      if (p.fields.some((f) => f.required && f.default === undefined)) {
        outcomes[p.code] = "needs input";
        continue;
      }
      bad.push(`${p.code}: default form invalid: ${JSON.stringify(c.errors)}`);
      continue;
    }
    try {
      await app.rt.call(p.code, c.value, ADMIN);
      outcomes[p.code] = "ok";
    } catch (e: any) {
      const status = e?.status;
      if ((typeof status === "number" && status >= 400 && status < 500) || status === 503)
        outcomes[p.code] = `${status} ${e.code ?? ""}`;
      else bad.push(`${p.code}: crashed: ${e?.stack?.split("\n").slice(0, 2).join(" | ") ?? e}`);
    }
  }
  app.close();
  const ok = Object.values(outcomes).filter((v) => v === "ok").length;
  console.log(`panels: ${PANELS.length}, ran clean: ${ok}`);
  console.log(
    Object.entries(outcomes)
      .filter(([, v]) => v !== "ok")
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
  );
  assert.deepEqual(bad, []);
});

test("POE-FRONT-COERCE: coercion rejects bad numbers, bad JSON and missing required fields before any request is made", () => {
  const spec = {
    code: "X",
    title: "t",
    group: "g",
    blurb: "",
    fields: [
      { name: "a", label: "A", type: "number" as const, required: true, min: 1, max: 5 },
      { name: "j", label: "J", type: "json" as const },
      { name: "l", label: "L", type: "list" as const },
      { name: "d", label: "D", type: "date" as const },
    ],
  };
  assert.equal(coerce(spec, { a: "", j: "", l: "", d: "" }).ok, false);
  assert.match(coerce(spec, { a: "9", j: "", l: "", d: "" }).errors.a, /at most 5/);
  assert.match(coerce(spec, { a: "2", j: "{oops", l: "", d: "" }).errors.j, /not valid JSON/);
  assert.match(coerce(spec, { a: "2", j: "", l: "", d: "2026-13-45" }).errors.d, /date/);
  const ok = coerce(spec, { a: "2", j: '{"x":1}', l: "a, b\nc", d: "2026-01-31" });
  assert.deepEqual(ok.value, { a: 2, j: { x: 1 }, l: ["a", "b", "c"], d: "2026-01-31" });
});

test("POE-FRONT-COERCE: op-style panels only send the fields that belong to the chosen operation, and cannot pollute prototypes", () => {
  const p = PANEL_BY_CODE["POE-SEC-018"];
  const v = {
    ...initialValues(p.fields),
    op: "record",
    portfolioId: "P1",
    kind: "export",
    limit: "99",
  };
  const c = coerce(p, v);
  assert.ok(c.ok);
  assert.equal((c.value as any).limit, undefined);
  assert.equal((c.value as any).kind, "export");
  const evil = {
    code: "X",
    title: "",
    group: "",
    blurb: "",
    fields: [{ name: "a", label: "a", type: "text" as const, path: "__proto__.polluted" }],
  };
  coerce(evil, { a: "x" });
  assert.equal(({} as any).polluted, undefined);
});

test("POE-FRONT-HEADLINE: the headline picks up ok/valid/status without guessing", () => {
  assert.deepEqual(headline({ valid: false }), { tone: "bad", label: "valid: no" });
  assert.equal(headline({ status: "healthy" })?.tone, "good");
  assert.equal(headline({ status: "unhealthy" })?.tone, "bad");
  assert.equal(headline([]), null);
});
