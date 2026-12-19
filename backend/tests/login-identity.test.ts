import { test } from "node:test";
import assert from "node:assert/strict";
import { loginIdentityWhere } from "../src/lib/login-identity.js";

test("login identity matches email without case sensitivity", () => {
  assert.deepEqual(loginIdentityWhere("  Admin@Example.org  "), {
    email: { equals: "Admin@Example.org", mode: "insensitive" },
  });
});

test("login identity matches a student, admission or staff number", () => {
  const eq = { equals: "STU-2026-000009", mode: "insensitive" };
  assert.deepEqual(loginIdentityWhere("STU-2026-000009"), {
    OR: [
      { student: { is: { OR: [{ studentNumber: eq }, { admissionNumber: eq }] } } },
      { staff: { is: { staffNumber: eq } } },
      { trainer: { is: { staffNumber: eq } } },
    ],
  });
});
