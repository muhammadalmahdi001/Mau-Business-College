import { defineService, ensure, forbidden, needRt, notFound, conflict } from "../../core/service";
import { sha256Hex } from "../../core/hash";
import { loadRegister, loadTap, testsByCode } from "../../core/testreport";
import { C3 } from "../../runtime/collections";

export interface Acceptance {
  code: string;
  decision: "accepted" | "rejected";
  by: string;
  at: string;
  notes: string;
  registerRowSha256: string;
  tapSha256: string;
  passingTests: number;
  status: string;
  riskAccepted?: string;
}
type In =
  | { op: "report"; tap?: string; registerCsv?: string; ns?: string }
  | {
      op: "signoff";
      code: string;
      decision: "accepted" | "rejected";
      notes: string;
      riskAccepted?: string;
      tap?: string;
      registerCsv?: string;
    }
  | { op: "history"; code: string };
const rowHash = (r: object) => sha256Hex(JSON.stringify(r));
/**
 * Feature-by-feature acceptance. `report` lists every feature in the register with the evidence behind it (service file, the tests
 * named for it that passed or failed in the supplied runner output) and whether a person has signed it off; a sign-off that was given
 * for a different version of the register row or different test output is shown as STALE and does not count.
 * `signoff` records a named person's decision. It refuses a feature that is not built, a built feature with no passing test or any
 * failing test, a sign-off by the person who recorded the previous decision on the same feature (a second person must confirm a
 * change), and a black (untested against the real system) feature unless the risk is stated in words.
 */
export default defineService<In, any>(
  {
    code: "POE-TST-030",
    name: "Produce a feature-by-feature acceptance report",
    roles: ["qa_officer", "institution_admin", "system_admin", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    if (i.op === "history")
      return {
        history: rt.store
          .list<Acceptance>(C3.acceptance, (a) => a.code === i.code)
          .map((x) => x.doc)
          .sort((a, b) => a.at.localeCompare(b.at)),
      };
    const tapText = loadTap(i.tap);
    const tapSha = sha256Hex(tapText);
    const { passed, failed } = testsByCode(tapText);
    const rows = loadRegister(i.registerCsv);
    const latest = (code: string) =>
      rt.store
        .list<Acceptance>(C3.acceptance, (a) => a.code === code)
        .map((x) => x.doc)
        .sort((a, b) => b.at.localeCompare(a.at))[0];
    const view = (r: (typeof rows)[number]) => {
      const p = passed[r.code] ?? 0;
      const f = failed[r.code] ?? 0;
      const a = latest(r.code);
      const rh = rowHash({ c: r.code, s: r.status, f: r.service, t: r.tests });
      const stale =
        !!a && (a.registerRowSha256 !== rh || (a.tapSha256 !== tapSha && p !== a.passingTests));
      return {
        code: r.code,
        feature: r.feature,
        status: r.status,
        service: r.service,
        passingTests: p,
        failingTests: f,
        signoff: a ? { decision: a.decision, by: a.by, at: a.at, stale, notes: a.notes } : null,
        accepted: !!a && a.decision === "accepted" && !stale,
        rowSha256: rh,
      };
    };
    if (i.op === "report") {
      const list = rows.filter((r) => !i.ns || r.ns === i.ns).map(view);
      const built = list.filter((x) => x.status === "BUILT" || x.status === "BLACK");
      const by = (f: (x: (typeof list)[number]) => boolean) => list.filter(f).length;
      return {
        total: list.length,
        built: by((x) => x.status === "BUILT"),
        black: by((x) => x.status === "BLACK"),
        notBuilt: by((x) => x.status === "PARTIAL" || x.status === "UNBUILT"),
        accepted: by((x) => x.accepted),
        rejected: by((x) => x.signoff?.decision === "rejected"),
        stale: by((x) => !!x.signoff?.stale),
        awaitingSignoff: built.filter((x) => !x.signoff).length,
        withFailingTests: by((x) => x.failingTests > 0),
        tapSha256: tapSha,
        features: list,
      };
    }
    const r = rows.find((x) => x.code === i.code);
    if (!r) throw notFound(`feature ${i.code} is not in the register`);
    const v = view(r);
    ensure(i.notes.trim().length >= 10, "write the reason for the decision (10+ characters)");
    if (i.decision === "accepted") {
      if (r.status !== "BUILT" && r.status !== "BLACK")
        throw conflict(`${i.code} is ${r.status}; only built features can be accepted`);
      if (r.service && v.passingTests === 0)
        throw conflict(
          `${i.code} has no passing test named for it, so there is nothing to accept on`,
        );
      if (v.failingTests > 0) throw conflict(`${i.code} has ${v.failingTests} failing test(s)`);
      if (r.status === "BLACK")
        ensure(
          (i.riskAccepted ?? "").trim().length >= 20,
          "this feature was tested only against mocks; state in words the risk you accept (20+ characters)",
        );
    }
    const prev = latest(i.code);
    if (prev && prev.by === ctx.actor.id && prev.decision !== i.decision)
      throw forbidden("a change of decision must be made by a second person");
    const doc: Acceptance = {
      code: i.code,
      decision: i.decision,
      by: ctx.actor.id,
      at: ctx.now().toISOString(),
      notes: i.notes.trim(),
      registerRowSha256: v.rowSha256,
      tapSha256: tapSha,
      passingTests: v.passingTests,
      status: r.status,
      riskAccepted: i.riskAccepted?.trim(),
    };
    const id = `ACC-${i.code}-${String(rt.store.nextSeq(`acceptance.${i.code}`)).padStart(3, "0")}`;
    rt.store.put(C3.acceptance, id, doc);
    rt.audit({
      actor: ctx.actor.id,
      action: `acceptance.${i.decision}`,
      entity: "feature",
      entityId: i.code,
      data: { status: r.status, tests: v.passingTests },
    });
    rt.bus.publish(
      "qa.acceptance_recorded",
      { code: i.code, decision: i.decision },
      { actor: ctx.actor.id },
    );
    return { recorded: id, ...doc };
  },
);
