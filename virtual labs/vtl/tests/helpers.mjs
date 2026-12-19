import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadRegistry } from "../core/registry.mjs";
import { Store } from "../core/store.mjs";
import { makeCtx, coerce } from "../core/app.mjs";
export const reg = await loadRegistry();
export const mkStore = () => new Store(fs.mkdtempSync(path.join(os.tmpdir(), "vtl-t-")));
export const ctxFor = (store, id, role = "student") => makeCtx(store, reg, { id, name: id, role });
export const call = async (id, over = {}, ctx) => {
  const s = reg.get(id);
  if (!s) throw new Error("no service " + id);
  return s.run(
    coerce(s, over),
    ctx || ctxFor(mkStore(), "student1", s.actor === "student" ? "student" : "trainer"),
  );
};
