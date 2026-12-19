// Feature register, derived from EVIDENCE, never asserted:
//   BUILT   (green)  = default run passes AND a dedicated test file asserts on the feature ID AND no declared limitation
//   PARTIAL (yellow) = default run passes but (a) a limitation is declared in the module (`partial`) or (b) no dedicated test yet
//   BLACK   (black)  = fully written, default run passes, no declared limitation, but part of it could not be verified in the build environment (e.g. no browser): `untested` names the missing tool. Only verification remains.
//   UNBUILT (blank)  = listed in docs/UNBUILT_BACKLOG.json (known, not built) - or BROKEN if a built module's default run fails
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { coerce } from "./app.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEDICATED_PAGES = {
  "IPL-109": "topology.html",
  "AUT-201": "timetable.html",
  "AUT-202": "seating.html",
};
export async function buildRegister(registry, store, makeCtx) {
  const testsDir = path.join(ROOT, "tests"),
    tests = fs.existsSync(testsDir)
      ? fs
          .readdirSync(testsDir)
          .filter((x) => x.endsWith(".test.mjs") && x !== "registry.test.mjs")
          .map((x) => fs.readFileSync(path.join(testsDir, x), "utf8"))
          .join("\n")
      : "";
  const rows = [],
    ctx = makeCtx(store, registry, { id: "register-probe", name: "probe", role: "admin" });
  for (const s of [...registry.values()].sort((a, b) =>
    a.id.localeCompare(b.id, "en", { numeric: true }),
  )) {
    let run = "PASS",
      ms = 0,
      hasSvg = false;
    const t0 = Date.now();
    try {
      const r = await s.run(coerce(s, {}), ctx);
      hasSvg = !!(r && typeof r.svg === "string");
    } catch (e) {
      run = `FAIL: ${e.message}`;
    }
    ms = Date.now() - t0;
    const tested = new RegExp(`['"\`]${s.id}['"\`]`).test(tests),
      n = +s.id.split("-")[1];
    const status =
      run !== "PASS" ? "BROKEN" : s.partial || !tested ? "PARTIAL" : s.untested ? "BLACK" : "BUILT";
    rows.push({
      id: s.id,
      lab: s.lab,
      title: s.title,
      batch: n >= 300 ? 4 : n >= 200 ? 3 : n >= 100 ? 2 : 1,
      status,
      run,
      tested,
      partial: s.partial || (tested ? "" : "No dedicated test assertion yet"),
      untested: s.untested || "",
      actor: s.actor,
      autonomous: s.auto ? s.auto.every : "",
      ui: DEDICATED_PAGES[s.id]
        ? `dedicated page (${DEDICATED_PAGES[s.id]})`
        : hasSvg
          ? "form + chart"
          : "schema form",
      stateful: s.stateful,
      summary: s.summary,
      ms,
    });
  }
  const bl = path.join(ROOT, "docs", "UNBUILT_BACKLOG.json"),
    backlog = fs.existsSync(bl) ? JSON.parse(fs.readFileSync(bl, "utf8")) : [];
  for (const b of backlog)
    if (!registry.has(b.id))
      rows.push({
        id: b.id,
        lab: b.lab,
        title: b.title,
        batch: null,
        status: "UNBUILT",
        run: "",
        tested: false,
        partial: b.reason,
        actor: "",
        autonomous: "",
        ui: "",
        stateful: false,
        summary: b.reason,
        ms: 0,
      });
  const count = (st) => rows.filter((r) => r.status === st).length;
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      built: count("BUILT"),
      partial: count("PARTIAL"),
      black: count("BLACK"),
      unbuilt: count("UNBUILT"),
      broken: count("BROKEN"),
      all: rows.length,
      batch2: rows.filter((r) => r.batch === 2).length,
      batch3: rows.filter((r) => r.batch === 3).length,
      batch4: rows.filter((r) => r.batch === 4).length,
    },
    rows,
  };
}
