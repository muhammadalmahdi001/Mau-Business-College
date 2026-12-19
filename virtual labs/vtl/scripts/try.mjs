// Dev helper: node scripts/try.mjs IPL-201 [IPL-202 ...]  -> runs each service on defaults and prints the result (trimmed)
import { loadRegistry } from "../core/registry.mjs";
import { Store } from "../core/store.mjs";
import { makeCtx, coerce } from "../core/app.mjs";
import fs from "node:fs";
const reg = await loadRegistry(),
  st = new Store(fs.mkdtempSync("/tmp/vtl-try-"));
const ids = process.argv.slice(2).filter((a) => !a.startsWith("--")),
  full = process.argv.includes("--full");
const want = ids.length ? ids : [...reg.keys()].filter((k) => +k.split("-")[1] >= 200);
for (const id of want) {
  const s = reg.get(id);
  if (!s) {
    console.log(id, "NOT FOUND");
    continue;
  }
  try {
    const r = await s.run(
      coerce(s, {}),
      makeCtx(st, reg, {
        id: "student1",
        name: "s",
        role: s.actor === "student" ? "student" : "admin",
      }),
    );
    const { svg, ...rest } = r;
    const t = JSON.stringify(rest);
    console.log(id, "OK", svg ? "[svg]" : "", full ? t : t.slice(0, 700));
  } catch (e) {
    console.log(id, "FAIL", e.message.slice(0, 200), full ? e.stack : "");
  }
}
