import { test } from "node:test";
import assert from "node:assert/strict";
import { bibliography, inTextCitation } from "../src/lib/library-citation";

const a = {
  title: "Business Basics",
  author: "Jane Doe",
  type: "BOOK",
  metadata: { year: "2021" },
};
const b = {
  title: "Accounting Today",
  author: "Amos Lee; Jane Doe",
  type: "BOOK",
  metadata: { year: "2019" },
};
test("in-text forms per style", () => {
  assert.equal(inTextCitation(a, "apa"), "(Doe, 2021)");
  assert.equal(inTextCitation(a, "mla"), "(Doe)");
  assert.equal(inTextCitation(b, "apa"), "(Lee & Doe, 2019)");
  assert.equal(
    inTextCitation({ ...a, author: "A One; B Two; C Three" }, "harvard"),
    "(One et al., 2021)",
  );
  assert.equal(
    inTextCitation({ title: "Untitled Guide", type: "WEB" }, "apa"),
    "(Untitled Guide, n.d.)",
  );
});
test("bibliography sorted and de-duplicated", () => {
  const out = bibliography([a, b, a], "apa");
  assert.equal(out.entries.length, 2);
  assert.ok(out.entries[0].citation.localeCompare(out.entries[1].citation) <= 0);
  assert.ok(out.text.includes("\n\n"));
});
