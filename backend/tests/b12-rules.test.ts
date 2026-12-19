import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/b12-rules.js";
test("small groups are hidden, never just one of them", () => {
  assert.deepEqual(R.suppress({ a: 20, b: 9, c: 2 }), { shown: { a: 20 }, hiddenGroups: 2 });
  assert.deepEqual(R.suppress({ a: 20, b: 3, c: 2 }), { shown: { a: 20 }, hiddenGroups: 2 });
});
test("redaction hides secrets and password hashes, not ordinary values", () => {
  const h = "$2b$10$" + "a".repeat(53);
  assert.deepEqual(
    R.redact({ passwordHash: "x", note: h, token: "t", contentHash: "abc", secret: false }),
    { passwordHash: R.REDACTED, note: R.REDACTED, token: "t", contentHash: "abc", secret: false },
  );
});
test("exports are bounded and lose forbidden columns", () => {
  const out = R.boundCsv('name,passwordHash\n"a,b",x\nc,y\nd,z\n', 2);
  assert.equal(out.truncated, true);
  assert.equal(out.total, 3);
  assert.ok(out.csv.startsWith('name\n"a,b"\nc\n'));
});
test("networks, hours, permissions and step-up", () => {
  assert.ok(R.inCidr("::ffff:10.1.2.3", "10.0.0.0/8"));
  assert.ok(!R.inCidr("11.0.0.1", "10.0.0.0/8"));
  assert.ok(!R.validCidr("10.0.0/8"));
  const rule = {
    name: "r",
    pathPrefix: "/ledger",
    roles: [],
    allowCidr: "",
    fromHour: 8,
    toHour: 17,
    active: true,
  };
  assert.ok(R.contextViolation([rule], { path: "/ledger/x", role: "A", ip: "1.1.1.1", hour: 20 }));
  assert.equal(
    R.contextViolation([rule], { path: "/ledger/x", role: "A", ip: "1.1.1.1", hour: 9 }),
    null,
  );
  assert.equal(R.permissionFor("GET", "/registry-b10-dpr/x").name, "REGISTRY_B10_DPR.READ");
  assert.ok(R.needsStepUp("POST", "/registry-b12/permissions"));
  assert.ok(!R.needsStepUp("GET", "/courses"));
});
test("spreadsheet and PDF tables share the same bounds", () => {
  const o = R.boundTable(
    ["Name", "Password"],
    [
      ["a", "1"],
      ["b", "2"],
      ["c", "3"],
    ],
    2,
  );
  assert.deepEqual(o, { columns: ["Name"], rows: [["a"], ["b"]], truncated: true });
});
