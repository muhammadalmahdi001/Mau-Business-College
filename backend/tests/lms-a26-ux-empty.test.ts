import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const dir = (d: string) => new URL(`../../frontend/src/pages/${d}/`, import.meta.url);
test("every student/trainer page that renders EmptyState imports it, and at least 30 uses exist", () => {
  let uses = 0;
  for (const d of ["student", "trainer"]) {
    for (const f of readdirSync(dir(d)).filter((x) => x.endsWith(".tsx"))) {
      const s = readFileSync(new URL(f, dir(d)), "utf8");
      const n = (s.match(/<EmptyState\b/g) ?? []).length;
      uses += n;
      if (n)
        assert.match(
          s,
          /import \{[^}]*EmptyState[^}]*\} from "..\/..\/components\/portal\/StateViews"/,
          `${d}/${f} uses EmptyState without importing it`,
        );
    }
  }
  assert.ok(uses >= 30, `only ${uses} EmptyState uses`);
});
test("converted empty states carry guidance (a hint)", () => {
  for (const d of ["student", "trainer"]) {
    for (const f of readdirSync(dir(d)).filter((x) => x.endsWith(".tsx"))) {
      const s = readFileSync(new URL(f, dir(d)), "utf8");
      for (const m of s.matchAll(/<EmptyState title="No [^"]*" \/>/g))
        assert.fail(`${d}/${f}: ${m[0]} has no hint`);
    }
  }
});
