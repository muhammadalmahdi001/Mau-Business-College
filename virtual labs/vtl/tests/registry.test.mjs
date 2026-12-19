import test from "node:test";
import assert from "node:assert/strict";
import { reg, mkStore, ctxFor } from "./helpers.mjs";
import { coerce } from "../core/app.mjs";
test("at least 100 uniquely-identified services, each in its own module", () => {
  assert.ok(reg.size >= 100, `only ${reg.size}`);
});
test("every service has metadata, fields with defaults and a run function", () => {
  for (const s of reg.values()) {
    assert.ok(s.title && s.summary.length > 30, s.id);
    assert.equal(typeof s.run, "function");
    assert.ok(Array.isArray(s.fields) && s.fields.length, s.id);
    for (const f of s.fields)
      assert.ok(["text", "number", "json", "area"].includes(f.type), `${s.id}.${f.name}`);
  }
});
test("every service runs on its default input without error and returns a result", async () => {
  const st = mkStore();
  for (const s of reg.values()) {
    const r = await s.run(
      coerce(s, {}),
      ctxFor(st, "student1", s.actor === "student" ? "student" : "trainer"),
    );
    assert.ok(r && typeof r === "object", s.id);
  }
});
test("no service returns a bare echo of its input (not a CRUD/skeleton)", async () => {
  const st = mkStore();
  for (const s of reg.values()) {
    const inp = coerce(s, {}),
      r = await s.run(inp, ctxFor(st, "student1", s.actor === "student" ? "student" : "trainer"));
    assert.notDeepEqual(r, inp, s.id);
    assert.ok(Object.keys(r).length >= 2, `${s.id} result too thin`);
  }
});
test("invalid input yields a validation error, not a crash", async () => {
  const bad = {
    "IPL-003": { cidr: "300.1.1.1/8" },
    "IPL-002": { mask: "255.0.255.0" },
    "STL-014": { confidencePct: 120 },
    "BNK-016": { months: 0 },
    "CYB-017": { findings: [{ id: "x", vector: "nonsense", criticality: 1 }] },
    "ICTL-018": { cells: { A1: "=SUM(" } },
  };
  for (const [id, o] of Object.entries(bad)) {
    const s = reg.get(id);
    try {
      const r = await s.run(coerce(s, o), ctxFor(mkStore(), "student1"));
      if (id === "ICTL-018") {
        assert.ok(r.errors.length);
        continue;
      }
      assert.fail(id + " should have thrown");
    } catch (e) {
      assert.equal(e.status, 422, `${id}: ${e.message}`);
    }
  }
});
