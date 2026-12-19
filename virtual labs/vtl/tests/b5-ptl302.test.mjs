// Batch 5: PTL-302.
import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import { parseCsv, toCsv, parseTable } from "../core/lib/csv.mjs";
import { tokens } from "../services/ptllab/PTL-302.mjs";
import { loadRegistry } from "../core/registry.mjs";
test("PTL-302 CSV: quotes, commas, embedded newlines and escaped quotes round-trip; ragged rows and unterminated quotes are errors", () => {
  const rows = [
    ["a", "b,c", 'say "hi"'],
    ["line1\nline2", "", "z"],
  ];
  assert.deepEqual(parseCsv(toCsv(rows)), [
    ["a", "b,c", 'say "hi"'],
    ["line1\nline2", "", "z"],
  ]);
  assert.deepEqual(parseTable('Unit Code,Unit Title\r\nX1,"A, B"\r\n'), [
    { unit_code: "X1", unit_title: "A, B" },
  ]);
  assert.throws(() => parseCsv('a,"b'), /unterminated/);
  assert.throws(() => parseTable("a,b\n1,2,3"), /3 fields/);
  assert.throws(() => parseTable("a,b"), /header row and at least one/);
  assert.deepEqual(tokens("Configuring the routers and switches"), ["configur", "rout", "switch"]);
});
test("PTL-302 default sample inventory: relevant services land on the right units, the nonsense unit is a gap, CSV has the traceability columns and one row per unit", async () => {
  const r = await call("PTL-302"),
    U = Object.fromEntries(r.units_detail.map((u) => [u.unit, u]));
  const top = (u) => U[u].topServices.map((s) => s.feature);
  assert.ok(
    top("SAMPLE-ICT-01").some((id) => /^IPL-/.test(id)),
    "network unit should draw on IPLAB services: " + top("SAMPLE-ICT-01"),
  );
  assert.ok(top("SAMPLE-ICT-02").some((id) => /^ICTL-/.test(id)));
  assert.ok(top("SAMPLE-ICT-03").some((id) => /^SDL-/.test(id)));
  assert.ok(top("SAMPLE-ICT-04").some((id) => /^CYB-|^SDL-/.test(id)));
  assert.ok(top("SAMPLE-BUS-01").some((id) => /^BNK-/.test(id)));
  assert.ok(top("SAMPLE-BUS-02").some((id) => /^RM-/.test(id)));
  assert.equal(U["SAMPLE-GEN-01"].status, "gap");
  assert.ok(r.gaps.some((g) => /basket/.test(g)));
  const csv = parseCsv(r.csv);
  assert.equal(
    csv[0].join(),
    "unit_code,unit_title,programme,level,credit_factor,practical_outcome,feature_ids,assessment_route,physical_or_workplace_required,status",
  );
  assert.equal(csv.length, 8);
  assert.equal(csv.find((x) => x[0] === "SAMPLE-GEN-01")[9], "gap");
  assert.equal(csv.find((x) => x[0] === "SAMPLE-ICT-02")[8], "yes");
  assert.equal(csv.find((x) => x[0] === "SAMPLE-ICT-03")[8], "no");
  assert.ok(r.links > 10);
});
test("PTL-302 retrieval accuracy: a unit written from each of 30 sampled services' own titles ranks that service in the top 3 for its unit; overrides, exclusions, threshold, lab filter and save behave", async () => {
  const reg = await loadRegistry(),
    svcs = [...reg.values()].filter((_, k) => k % 11 === 0).slice(0, 30),
    inv =
      "unit_code,unit_title,performance_criteria\n" +
      svcs.map((s) => `U-${s.id},"${s.title.replace(/"/g, "")}",""`).join("\n");
  const r = await call("PTL-302", { inventory: inv, perFeature: 10, threshold: 0.05 });
  let hit = 0;
  for (const s of svcs) {
    const u = r.units_detail.find((x) => x.unit === `U-${s.id}`);
    if (u.topServices.slice(0, 3).some((t) => t.feature === s.id)) hit++;
  }
  assert.ok(hit / svcs.length >= 0.9, `top-3 retrieval ${hit}/${svcs.length}`);
  const st = mkStore(),
    c = ctxFor(st, "trainer1", "trainer"),
    one =
      "unit_code,unit_title,performance_criteria\nA1,Basket weaving,reeds\nA2,SQL databases,queries";
  const o = await call(
    "PTL-302",
    { inventory: one, overrides: { A1: ["SDL-301"] }, exclude: { A2: ["SDL-301"] }, save: "yes" },
    c,
  );
  const a1 = o.units_detail.find((u) => u.unit === "A1");
  assert.deepEqual(
    a1.topServices.map((t) => [t.feature, t.source]),
    [["SDL-301", "trainer override"]],
  );
  assert.ok(
    !o.units_detail.find((u) => u.unit === "A2").topServices.some((t) => t.feature === "SDL-301"),
  );
  assert.equal(
    c.sys.get("unit-map").links.some((l) => l.unit === "A1" && l.feature === "SDL-301"),
    true,
  );
  const none = await call("PTL-302", { inventory: one, threshold: 0.9 });
  assert.equal(none.links, 0);
  assert.equal(none.gaps.length, 2);
  const lab = await call("PTL-302", { inventory: one, labs: ["SDLAB"] });
  assert.ok(lab.services < 40 && lab.services >= 3);
  await assert.rejects(() => call("PTL-302", { inventory: one, labs: ["NOPE"] }), /no services/);
  await assert.rejects(
    () => call("PTL-302", { inventory: "unit_code,unit_title\nA,x\nA,y" }),
    /duplicate unit code/,
  );
  await assert.rejects(
    () => call("PTL-302", { inventory: one, overrides: { ZZ: ["SDL-301"] } }),
    /unknown unit/,
  );
  await assert.rejects(
    () => call("PTL-302", { inventory: "unit_code,unit_title\n,x" }),
    /unit_code and unit_title/,
  );
});
