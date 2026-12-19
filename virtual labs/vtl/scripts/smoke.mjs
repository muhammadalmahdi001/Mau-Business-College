import { loadRegistry } from "../core/registry.mjs";
import { Store } from "../core/store.mjs";
import { makeCtx, coerce } from "../core/app.mjs";
import fs from "node:fs";
const dir = fs.mkdtempSync("/tmp/vtl-"),
  reg = await loadRegistry(),
  st = new Store(dir);
let bad = 0;
for (const s of reg.values()) {
  try {
    const ctx = makeCtx(st, reg, {
      id: "student1",
      role: s.actor === "student" ? "student" : "trainer",
    });
    const r = await s.run(coerce(s, {}), ctx);
    if (r === undefined || r === null) throw new Error("empty result");
  } catch (e) {
    bad++;
    console.log("FAIL", s.id, e.message);
  }
}
console.log(reg.size, "services,", bad, "failures");

if (bad) process.exit(1);
