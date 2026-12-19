// The register is checked against the repository: every file it names exists, every test it cites contains that INT code, black rows give a
// reason, no code in the source is missing from the register, and the batch-1 entries are untouched. A register that cannot be checked is a claim.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { ROOT } from "../helpers/stack.mjs";

const reg = JSON.parse(readFileSync(join(ROOT, "integration/INT_FEATURE_REGISTER.json"), "utf8")),
  b2 = JSON.parse(readFileSync(join(ROOT, "integration/INT_BATCH2_REGISTER.json"), "utf8")),
  num = (c) => +c.split("-")[1];
const mentions = (text) => {
  const out = new Set();
  for (const m of text.matchAll(/INT-(\d+)(?:\s*(?:\.\.|to|–)\s*(?:INT-)?(\d+))?/g)) {
    const a = +m[1],
      b = m[2] ? +m[2] : a;
    for (let i = a; i <= Math.min(b, a + 80); i++) out.add(i);
  }
  for (const m of text.matchAll(/INT-(\d+)\s*\/\s*INT-(\d+)/g)) {
    out.add(+m[1]);
    out.add(+m[2]);
  }
  return out;
};
const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name === "data"
      ? []
      : e.isDirectory()
        ? walk(join(d, e.name))
        : [join(d, e.name)],
  );

test("the batch-2 register is complete, contiguous and has a valid status and a reason for every black row", () => {
  const codes = b2.features.map((f) => f.code);
  assert.deepEqual(
    codes,
    Array.from({ length: 63 }, (_, i) => `INT-${149 + i}`),
    "INT-149 to INT-211, each once, in order",
  );
  for (const f of b2.features) {
    assert.ok(["green", "yellow", "black"].includes(f.status), f.code);
    assert.ok(f.name.length > 8 && f.does.length > 30, `${f.code} needs a name and a description`);
    if (f.status === "black") assert.ok(f.black.length > 30, `${f.code} is black without a reason`);
    else assert.equal(f.black, "", `${f.code} has a black reason but is not black`);
    if (f.status !== "green")
      assert.ok(
        f.unproven.length > 20 || f.black.length > 20,
        `${f.code} is ${f.status} without naming the gap`,
      );
  }
  assert.deepEqual(
    b2.features.filter((f) => f.status === "black").map((f) => f.code),
    ["INT-161", "INT-198", "INT-207"],
  );
  assert.ok(b2.features.filter((f) => f.status === "green").length >= 40);
});
test("every file, test and evidence file the register names exists, and every cited test mentions the code it is cited for", () => {
  for (const f of b2.features) {
    for (const p of f.files)
      assert.ok(existsSync(join(ROOT, p)), `${f.code}: file ${p} does not exist`);
    for (const p of f.evidence)
      assert.ok(existsSync(join(ROOT, p)), `${f.code}: evidence ${p} does not exist`);
    if (f.status !== "black")
      assert.ok(
        f.tests.length || f.evidence.length,
        `${f.code} (${f.status}) cites no test and no evidence`,
      );
    for (const t of f.tests) {
      assert.ok(existsSync(join(ROOT, t)), `${f.code}: test ${t} does not exist`);
      assert.ok(
        mentions(readFileSync(join(ROOT, t), "utf8")).has(num(f.code)),
        `${f.code}: ${t} never mentions ${f.code}`,
      );
    }
  }
});
test("every INT-149+ code that appears in the source exists in the register, and the main register holds batch 1 untouched plus batch 2", () => {
  const known = new Set(b2.features.map((f) => num(f.code))),
    seen = new Map();
  for (const d of ["integration", "shared", "launcher", "tools", "deployment"])
    for (const f of walk(join(ROOT, d))) {
      if (
        ![".mjs", ".js", ".html", ".yml", ".py", ".json", ".md"].includes(extname(f)) ||
        statSync(f).size > 2e6 ||
        f.includes("frozen-v1")
      )
        continue;
      for (const m of readFileSync(f, "utf8").matchAll(/INT-(\d{3})/g))
        if (+m[1] >= 149) seen.set(+m[1], f);
    }
  for (const [n, f] of seen)
    assert.ok(
      known.has(n) && n <= 211,
      `INT-${n} appears in ${f.replace(ROOT, "")} but is not in the register`,
    );
  const batch1 = reg.filter((r) => num(r.code) < 149);
  assert.equal(batch1.length, 48);
  assert.equal(reg.length, 48 + 63);
  assert.equal(new Set(reg.map((r) => r.code)).size, reg.length);
  for (const r of batch1)
    assert.ok(!("status" in r), `${r.code}: batch 1 entries are left as they were`);
  for (const f of b2.features) assert.equal(reg.find((r) => r.code === f.code).status, f.status);
});
test("the readiness-item table covers the whole production-readiness list and refers only to registered features", () => {
  const items = b2.prd_items;
  assert.equal(items.length, 88);
  assert.equal(new Set(items.map((i) => i.code)).size, 88);
  const known = new Set([
    ...b2.features.map((f) => f.code),
    ...reg.filter((r) => num(r.code) < 149).map((r) => r.code),
  ]);
  for (const it of items) {
    assert.match(it.code, /^PRD-(VER|FLW|PRT|SEC|OPS|PRF|UXA|DAT|QLT|ORG)-\d\d$/);
    assert.ok(it.status && it.note !== undefined);
    for (const c of it.int.split(/,\s*/).filter((x) => x !== "-"))
      assert.ok(known.has(c), `${it.code} cites unknown ${c}`);
  }
  for (const f of b2.features)
    for (const p of f.prd.filter((x) => x.startsWith("PRD-")))
      assert.ok(
        items.some((i) => i.code === p),
        `${f.code} cites unknown ${p}`,
      );
  assert.ok(existsSync(join(ROOT, "documentation/integration/BATCH2_REGISTER.xlsx")));
});
