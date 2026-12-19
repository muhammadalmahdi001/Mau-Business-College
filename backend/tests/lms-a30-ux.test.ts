// A30 UX003/UX004 — no native confirm dialogs left in the app, and server errors land beside the field they concern.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { splitServerError } from "../../frontend/src/lib/field-errors.ts";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}
test("UX003: no window.confirm / bare confirm( calls remain in frontend/src", () => {
  const bad = walk(new URL("../../frontend/src", import.meta.url).pathname).filter(
    (f) =>
      !/useConfirm|confirmAction/.test(f) &&
      /(window\.confirm\(|(?<!await )(?<![.\w])confirm\()/.test(
        readFileSync(f, "utf8").replace(/\/\/.*$/gm, ""),
      ),
  );
  assert.deepEqual(bad, []);
});
test("UX004: a message naming a field is attached to it, otherwise it stays form-level", () => {
  const f = { subject: ["subject"], body: ["details", "body"] };
  assert.deepEqual(splitServerError("Subject must be at least 3 characters.", f), {
    field: "subject",
    form: null,
  });
  assert.deepEqual(splitServerError("Please add some details.", f), { field: "body", form: null });
  assert.deepEqual(splitServerError("Too many tickets today.", f), {
    field: null,
    form: "Too many tickets today.",
  });
  assert.deepEqual(splitServerError(null, f), { field: null, form: null });
  assert.equal(splitServerError("Subjects differ", f).field, null); // whole-word match only
});
