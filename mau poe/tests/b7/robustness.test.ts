import test from "node:test";
import assert from "node:assert/strict";
import { SERVICES_BY_CODE } from "../../src/backend/services";
import { createApp } from "../../src/backend/runtime/app";
import { PoeError } from "../../src/backend/core/service";

// Boundary robustness for the whole catalogue: a malformed request must always end in a typed error (PoeError), never a raw crash that the
// gateway would have to guess about. Each service is called with inputs that no real client should send.
const ROLES: any[] = [
  "system_admin",
  "institution_admin",
  "registrar",
  "qa_officer",
  "programme_coordinator",
  "internal_assessor",
  "internal_verifier",
  "trainer",
  "student",
  "centre_manager",
  "external_verifier",
];
const HOSTILE: unknown[] = [
  undefined,
  null,
  {},
  [],
  "x",
  0,
  true,
  { portfolioId: 1, items: "x", evidence: null, plan: 5, portfolio: "p", criteria: {}, op: 7 },
  { op: "__nope__" },
  { a: { b: { c: [] } } },
];

test("ROBUSTNESS: every service answers malformed input with a typed error (4xx, or 503 when an external system is not configured), never a raw crash", async () => {
  const app = createApp({ secret: "robustness-test-secret-0123456789abcdef" });
  const bad: string[] = [];
  for (const [code, s] of Object.entries(SERVICES_BY_CODE)) {
    for (const input of HOSTILE) {
      try {
        await s.execute(input as never, {
          actor: { id: "fuzz", roles: ROLES },
          now: () => new Date("2026-10-22T09:00:00Z"),
          rt: app.rt,
        });
      } catch (e) {
        if (!(e instanceof PoeError) || e.status === 500)
          bad.push(
            `${code}: ${(e as Error)?.constructor?.name}: ${String((e as Error)?.message).slice(0, 80)}`,
          );
      }
    }
  }
  assert.deepEqual(bad, []);
  app.close();
});

test("ROBUSTNESS: input-shape failures are reported as VALIDATION naming each bad field, with the service code and no internal text", async () => {
  const s = SERVICES_BY_CODE["POE-ASSR-001"];
  await assert.rejects(
    async () =>
      s.execute({} as never, {
        actor: { id: "u", roles: ["programme_coordinator"] },
        now: () => new Date(),
      }),
    (e: any) =>
      e instanceof PoeError &&
      e.code === "VALIDATION" &&
      e.status === 422 &&
      /POE-ASSR-001/.test(e.message) &&
      (e.details as { kind?: string; fields?: Array<{ field: string }> } | undefined)?.kind ===
        "input_schema" &&
      (e.details as any).fields.some((f: { field: string }) => f.field === "portfolio") &&
      !/destructure|undefined/.test(e.message + JSON.stringify(e.details)),
  );
});

test("ROBUSTNESS: role checks still run before any input handling (no information leak for unauthorised callers)", async () => {
  const s = SERVICES_BY_CODE["POE-ASSR-001"];
  await assert.rejects(
    async () =>
      s.execute(undefined as never, {
        actor: { id: "u", roles: ["student"] },
        now: () => new Date(),
      }),
    (e: any) => e instanceof PoeError && e.status === 403,
  );
});
