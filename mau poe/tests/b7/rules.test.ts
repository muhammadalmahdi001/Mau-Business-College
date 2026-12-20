import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SERVICES_BY_CODE } from "../../src/backend/services";
import { PoeError } from "../../src/backend/core/service";

// Rule-enforcement evidence for stateless services. tests/b7/baselines.json holds, per feature, a request that the real service accepted when it ran inside the
// existing feature tests (captured from those runs, not invented). For each feature we prove the service is not a rubber stamp: a single-field change to that valid
// request must be REFUSED (typed 4xx error) or must flip the verdict (a true flag becomes false, or a list of problems/errors/reasons/warnings gains entries).
type Rec = { code: string; input: any; roles: string[]; id: string; now: string };
const BASE: Record<string, Rec> = JSON.parse(
  readFileSync(new URL("./baselines.json", import.meta.url), "utf8"),
);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const LISTY =
  /^(problems|errors|reasons|warnings|violations|issues|missing|gaps|failures|blockers|conflicts)$/i;
type Path = Array<string | number>;
function leaves(v: any, p: Path = [], out: Path[] = [], d = 0): Path[] {
  if (d > 4) return out;
  if (Array.isArray(v)) {
    if (p.length) out.push(p);
    v.slice(0, 3).forEach((x, i) => leaves(x, [...p, i], out, d + 1));
  } else if (v && typeof v === "object")
    for (const k of Object.keys(v)) leaves(v[k], [...p, k], out, d + 1);
  else out.push(p);
  return out;
}
const get = (o: any, p: Path) => p.reduce((a, k) => (a == null ? undefined : a[k]), o);
function mutate(o: any, p: Path, how: string): any {
  const c = clone(o);
  const parent = get(c, p.slice(0, -1));
  const k = p[p.length - 1];
  const cur = parent[k];
  if (how === "delete") {
    if (Array.isArray(parent)) parent.splice(k as number, 1);
    else delete parent[k];
  } else if (how === "null") parent[k] = null;
  else if (how === "empty")
    parent[k] =
      typeof cur === "string"
        ? ""
        : Array.isArray(cur)
          ? []
          : typeof cur === "number"
            ? -1
            : typeof cur === "boolean"
              ? !cur
              : null;
  else if (how === "huge")
    parent[k] = typeof cur === "number" ? 1e9 : typeof cur === "string" ? "x".repeat(5000) : cur;
  return c;
}
function worse(base: any, out: any, path: Path = []): boolean {
  if (base === true && out === false) return true;
  if (
    Array.isArray(base) &&
    Array.isArray(out) &&
    LISTY.test(String(path[path.length - 1] ?? "")) &&
    out.length > base.length
  )
    return true;
  if (base && out && typeof base === "object" && typeof out === "object" && !Array.isArray(base))
    for (const k of Object.keys(base)) if (worse(base[k], out[k], [...path, k])) return true;
  return false;
}
const run = (code: string, input: unknown, r: Rec) =>
  SERVICES_BY_CODE[code].execute(input as never, {
    actor: { id: r.id, roles: r.roles as any },
    now: () => new Date(r.now),
  });

// Features whose recorded request is a calculation or advisory (no input is refused and no verdict can flip), or whose outcome this detector cannot see. They get NO rule-enforcement
// credit from this file and stay open in the blue register until a hand-written failure-path test exists.
export const UNPROVEN = new Set([
  "POE-ACC-008",
  "POE-ADM-018",
  "POE-ASMT-019",
  "POE-ASMT-035",
  "POE-ASMT-037",
  "POE-ASSR-030",
  "POE-AUD-006",
  "POE-AUD-010",
  "POE-CDACC-030",
  "POE-CORE-011",
  "POE-CORE-013",
  "POE-DEC-015",
  "POE-DEC-016",
  "POE-DEC-020",
  "POE-EVID-041",
  "POE-FOL-021",
  "POE-NITA-040",
  "POE-NOT-005",
  "POE-NOT-015",
  "POE-QUAL-011",
  "POE-QUAL-019",
  "POE-QUAL-030",
  "POE-SEC-020",
  "POE-SUB-024",
  "POE-VBL-017",
  "POE-VBL-019",
]);
for (const [code, rec] of Object.entries(BASE).sort()) {
  if (!SERVICES_BY_CODE[code] || UNPROVEN.has(code)) continue;
  test(`${code}: rules are enforced - a single-field change to a valid request is refused or flips the verdict`, async () => {
    const base = await run(code, clone(rec.input), rec); // the recorded request must still be accepted
    let refused = 0,
      flipped = 0;
    const tried = [];
    for (const p of leaves(rec.input))
      for (const how of ["delete", "null", "empty", "huge"]) {
        if (!p.length) continue;
        let m;
        try {
          m = mutate(rec.input, p, how);
        } catch {
          continue;
        }
        tried.push(p.join("."));
        try {
          const out = await run(code, m, rec);
          if (worse(base, out)) flipped++;
        } catch (e) {
          if (e instanceof PoeError && e.status >= 400 && e.status < 500 && e.status !== 403)
            refused++;
          else if (!(e instanceof PoeError))
            assert.fail(`raw crash on ${p.join(".")}/${how}: ${(e as Error).message}`);
        }
      }
    assert.ok(
      refused + flipped > 0,
      `none of ${tried.length} single-field changes was refused or lowered the verdict (service accepts anything or the request has no checked fields)`,
    );
  });
}
