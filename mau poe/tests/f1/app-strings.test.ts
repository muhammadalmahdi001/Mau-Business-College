import { test } from "node:test";
import assert from "node:assert/strict";
import { en } from "../../src/frontend/app/i18n/en";
import { enStaff } from "../../src/frontend/app/i18n/en-staff";
import { enF3 } from "../../src/frontend/app/i18n/en-f3";
import { sw } from "../../src/frontend/app/i18n/sw";

// Words a learner should never meet. System names, codes and technical terms stay out of every screen string.
const BANNED =
  /\b(service|endpoint|api|token|json|queue|job|payload|backend|database|null|undefined|exception|stack trace)\b|POE-[A-Z]+-\d{3}|\b[A-Z]{3,5}-\d{3}\b/i;

test("no learner-facing string uses banned technical words", () => {
  const bad = Object.entries(en)
    .filter(([k, v]) => !(k in enStaff) && !(k in enF3) && BANNED.test(v))
    .map(([k, v]) => `${k}: ${v}`);
  assert.deepEqual(bad, []);
  const badSw = Object.entries(sw)
    .filter(([, v]) => BANNED.test(String(v)))
    .map(([k]) => k);
  assert.deepEqual(badSw, []);
});
test("every Kiswahili key exists in English, and placeholders match", () => {
  for (const [k, v] of Object.entries(sw)) {
    const base = (en as Record<string, string>)[k];
    assert.ok(base !== undefined, `unknown key ${k}`);
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    assert.equal(ph(String(v)), ph(base), `placeholders differ in ${k}`);
  }
});
test("plural keys come in pairs", () => {
  const keys = Object.keys(en);
  for (const k of keys.filter((x) => x.endsWith("_one")))
    assert.ok(keys.includes(k.replace(/_one$/, "_other")), `${k} has no _other`);
});
