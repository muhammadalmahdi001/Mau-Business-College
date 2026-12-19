import test from "node:test";
import assert from "node:assert/strict";
import { mergeNavLinks } from "../../frontend/src/lib/nav-links.ts";

test("shared entries are appended once and never duplicate the page's own", () => {
  const own = [
    { to: "/a", label: "A" },
    { to: "/b", label: "B" },
  ];
  const out = mergeNavLinks(own, [
    { to: "/b", label: "B2" },
    { to: "/c", label: "C" },
  ]);
  assert.deepEqual(
    out.map((l) => l.to),
    ["/a", "/b", "/c"],
  );
  assert.equal(out[1].label, "B"); // the page's own label wins
});
test("nothing to add returns the same list", () => {
  const own = [{ to: "/a", label: "A" }];
  assert.equal(mergeNavLinks(own, [{ to: "/a", label: "A" }]), own);
});
