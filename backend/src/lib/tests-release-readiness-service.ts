// A45 TST040 — release readiness: one verdict from every pack's last run plus the static gates.
import * as K from "./a45-tst-kit.js";
import { expect, eq, all, type Check } from "./a45-tst-rules.js";
import { readiness, mayDeclareReady, PACKS, type ReadinessItem } from "./a45-tst-rules.js";
import { existsRel } from "./a44-dev-fs.js";
const CODE = "TST040";
export const CHECKS: Check[] = [
  {
    name: "an all-pass list is ready",
    run: () =>
      eq(
        readiness([{ key: "a", label: "a", state: "pass", detail: "", blocking: true }]).verdict,
        "ready",
        "verdict",
      ),
  },
  {
    name: "a blocking failure blocks",
    run: () =>
      eq(
        readiness([{ key: "a", label: "a", state: "fail", detail: "", blocking: true }]).verdict,
        "blocked",
        "verdict",
      ),
  },
  {
    name: "unchecked blocking gates block",
    run: () =>
      eq(
        readiness([{ key: "a", label: "a", state: "unknown", detail: "", blocking: true }]).verdict,
        "blocked",
        "verdict",
      ),
  },
  {
    name: "every pack file is in the repository",
    run: () => {
      const m = PACKS.filter((p) => !existsRel(p.file)).map((p) => p.code);
      return m.length ? `Missing test files: ${m.join(", ")}` : null;
    },
  },
];
/** TST040 — release readiness: one verdict from every pack's last run plus the static gates. — where the pack stands: test file, test count, roles exercised, last recorded run. */
export const status = (actor: K.Actor) => K.packStatus(actor, CODE);
export const selfCheck = (actor: K.Actor) => K.selfCheck(actor, CODE, CHECKS);
export const record = (actor: K.Actor, run: Parameters<typeof K.recordRun>[2]) =>
  K.recordRun(actor, CODE, run);
export const history = (actor: K.Actor, limit?: number) => K.runHistory(actor, CODE, limit);
export const findings = (actor: K.Actor, st?: string) => K.findings(actor, CODE, st);
export const details = async (actor: K.Actor) => {
  K.mustSeeTests(actor);
  return { code: CODE, checks: CHECKS.map((c) => c.name) };
};
/** Pulls the last run of every pack into one readiness verdict. Packs marked black count as untested rather than failed. */
export async function verdict(actor: K.Actor) {
  K.mustSeeTests(actor);
  const items: ReadinessItem[] = [];
  for (const p of PACKS.filter((x) => x.code !== CODE)) {
    const s = await K.packStatus(actor, p.code);
    const state: ReadinessItem["state"] =
      s.state === "passing"
        ? "pass"
        : s.state === "untested_here"
          ? "black"
          : s.state === "not_run" || s.state === "stale"
            ? "unknown"
            : "fail";
    items.push({
      key: p.code,
      label: p.title,
      state,
      detail: s.reason,
      blocking: state !== "black",
    });
  }
  const r = readiness(items);
  return { ...r, ready: mayDeclareReady(r), items, checkedAt: new Date() };
}
/** Marks a finding from any pack as dealt with. */
export const resolveFinding = (actor: K.Actor, id: string) => K.resolveFinding(actor, id);
