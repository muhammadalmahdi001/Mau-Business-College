import test from "node:test";
import assert from "node:assert/strict";
import { scrubMetadata } from "../src/lib/audit-scrub.js";
import * as D from "../src/lib/a44-dev-rules.js";
import { redact } from "../src/lib/a45-ai-rules.js";
import { userRef } from "../src/lib/a45-ai-rules.js";
// A45 TST021 — data privacy: secrets never reach the audit log, errors are scrubbed, exports pseudonymise, personal data is redacted.
test("audit metadata drops secrets at every depth", () => {
  const m = scrubMetadata({
    ok: 1,
    password: "x",
    nested: { token: "t", fine: 2, deeper: [{ apiKey: "k", n: 1 }] },
    Authorization: "Bearer abc",
    otp: "123456",
    cookie: "c",
  })!;
  const s = JSON.stringify(m);
  for (const bad of ["password", "token", "apiKey", "Authorization", "otp", "cookie"])
    assert.ok(!s.includes(`"${bad}"`), bad);
  assert.equal((m as any).ok, 1);
  assert.equal((m as any).nested.fine, 2);
});
test("long metadata strings are shortened and deep nesting is cut", () => {
  const m = scrubMetadata({ big: "a".repeat(2000) })!;
  assert.ok(String((m as any).big).length < 600);
  let deep: any = { v: 1 };
  for (let i = 0; i < 10; i++) deep = { x: deep };
  assert.ok(JSON.stringify(scrubMetadata(deep)).includes("too deep"));
  assert.equal(scrubMetadata(undefined), undefined);
});
test("error messages hide tokens, passwords and emails", () => {
  const s = D.scrubError("fail Bearer abc.def.ghi password=hunter2 user a.b@example.com");
  assert.ok(!s.includes("abc.def.ghi"));
  assert.ok(!s.includes("hunter2"));
  assert.ok(!s.includes("a.b@example.com"));
});
test("secrets are shown only as a short preview", () => {
  assert.ok(D.redact("sk_live_ABCDEFGHIJKLMNOP").length < 14);
  assert.equal(D.redact("short"), "****");
});
test("personal data patterns are redacted from AI input", () => {
  const r = redact("ID 12345678 email x@y.co phone +254712345678 card 4111 1111 1111 1111");
  assert.ok(r.total >= 2);
  assert.ok(!r.text.includes("x@y.co"));
  assert.ok(!r.text.includes("4111 1111 1111 1111"));
});
test("exports use a salted pseudonym, never the user id", () => {
  const a = userRef("user-1", "salt1");
  assert.notEqual(a, "user-1");
  assert.equal(a, userRef("user-1", "salt1"));
  assert.notEqual(a, userRef("user-1", "salt2"));
  assert.equal(a.length, 10);
});
test("the secret scanner finds a committed key and ignores test files", () => {
  const f = D.scanSecrets("src/x.ts", 'const k = "AKIAABCDEFGHIJKLMNOP";\n');
  assert.ok(f.length >= 1);
  assert.ok(D.secretFileSkipped("node_modules/a/b.js"));
  assert.ok(D.secretFileSkipped("logo.png"));
});
