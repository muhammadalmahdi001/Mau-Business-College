import { defineService, ensure, needRt, PoeError } from "../../core/service";
import { checkSample, validShape, type Shape } from "../../core/contract";
import { callIntegration, loadIntegration } from "../../runtime/integration";
import { C3 } from "../../runtime/collections";

/** What the subsystem posts to the gradebook (POE-INT-005): the fields the gradebook must accept and the outcome values it must understand. */
export const GRADE_POST_SHAPE: Shape = {
  id: "string",
  registrationNo: "string",
  unit: "?string",
  outcome: "string",
  source: "string",
};
export interface GradebookContract {
  id: "current";
  documentedBy: string;
  documentVersion: string;
  outcomeMap: Record<string, string>;
  postShape: Shape;
  status: "documented" | "verified" | "mismatch" | "unreachable";
  problems: string[];
  verifiedAt?: string;
  verifiedBy?: string;
}
type In =
  | {
      op: "document";
      documentedBy: string;
      documentVersion: string;
      outcomeMap: Record<string, string>;
      postShape?: Shape;
    }
  | { op: "verify"; registrationNo: string }
  | { op: "translate"; outcome: string }
  | { op: "status" };
export const POE_OUTCOMES = ["competent", "not_yet_competent", "incomplete"];
/**
 * Integration with the existing LMS gradebook under a DOCUMENTED contract. The college records which document defines the contract and
 * how each subsystem outcome maps to the gradebook's own value; `verify` reads a real grade record back for a named learner and checks
 * it has the documented fields; `translate` gives the gradebook's value for an outcome and refuses an unmapped one instead of guessing.
 * Grade posting (POE-INT-005) is held while the contract is known to be mismatched or unreachable. Written against a mock gradebook; not yet run against the real one, so black.
 */
export default defineService<In, any>(
  {
    code: "POE-DEC-013",
    name: "Integrate with the existing LMS gradebook using documented contracts",
    roles: ["system_admin", "institution_admin", "registrar"],
    covers: ["POE-INT-005"],
  },
  async (i, ctx) => {
    const rt = needRt(ctx);
    const get = () => rt.store.get<GradebookContract>(C3.gradebookContract, "current");
    const put = (c: GradebookContract) => rt.store.put(C3.gradebookContract, "current", c);
    if (i.op === "status") return { contract: get() };
    if (i.op === "translate") {
      const c = get();
      if (!c)
        throw new PoeError(
          "CONTRACT_NOT_DOCUMENTED",
          "record the gradebook contract first (op: document)",
          409,
        );
      const v = c.outcomeMap[i.outcome];
      if (!v)
        throw new PoeError(
          "OUTCOME_NOT_MAPPED",
          `the gradebook contract has no value for '${i.outcome}'; it will not be guessed`,
          422,
        );
      return { outcome: i.outcome, gradebookValue: v };
    }
    if (i.op === "document") {
      ensure(
        i.documentedBy.trim().length >= 5 && i.documentVersion.trim().length >= 1,
        "name the gradebook's contract document and its version",
      );
      const shape = i.postShape ?? GRADE_POST_SHAPE;
      ensure(validShape(shape), "the field list is not valid");
      ensure(
        ["id", "registrationNo", "outcome"].every((k) => k in shape && !shape[k].startsWith("?")),
        "id, registrationNo and outcome must be required fields",
      );
      const missing = POE_OUTCOMES.filter((o) => !i.outcomeMap[o]?.trim());
      ensure(
        !missing.length,
        `map every subsystem outcome to a gradebook value (missing: ${missing.join(", ")})`,
      );
      const vals = Object.values(i.outcomeMap).map((v) => v.trim().toLowerCase());
      ensure(new Set(vals).size === vals.length, "two outcomes map to the same gradebook value");
      const c: GradebookContract = {
        id: "current",
        documentedBy: i.documentedBy.trim(),
        documentVersion: i.documentVersion.trim(),
        outcomeMap: Object.fromEntries(Object.entries(i.outcomeMap).map(([k, v]) => [k, v.trim()])),
        postShape: shape,
        status: "documented",
        problems: [],
      };
      put(c);
      rt.audit({
        actor: ctx.actor.id,
        action: "gradebook.contract_documented",
        entity: "integration",
        entityId: "gradebook",
        data: { documentedBy: c.documentedBy, version: c.documentVersion },
      });
      return { contract: c };
    }
    const c = get();
    if (!c)
      throw new PoeError(
        "CONTRACT_NOT_DOCUMENTED",
        "record the gradebook contract first (op: document)",
        409,
      );
    loadIntegration(rt, "gradebook");
    ensure(!!i.registrationNo, "give the registration number of a learner who has a grade record");
    const r = await callIntegration<any>(rt, "gradebook", {
      path: "grades",
      query: { registrationNo: i.registrationNo },
    });
    if (!r.ok) {
      const u: GradebookContract = {
        ...c,
        status: "unreachable",
        problems: [`the gradebook answered HTTP ${r.status}${r.error ? `: ${r.error}` : ""}`],
      };
      put(u);
      return { contract: u };
    }
    const items: unknown[] = Array.isArray(r.body)
      ? r.body
      : Array.isArray(r.body?.items)
        ? r.body.items
        : [];
    const res = checkSample(items, c.postShape);
    const known = new Set(Object.values(c.outcomeMap));
    const unknown = items
      .slice(0, 20)
      .map((x: any) => x?.outcome)
      .filter((o) => typeof o === "string" && !known.has(o));
    const problems = [
      ...res.problems,
      ...[...new Set(unknown)].map(
        (o) =>
          `the gradebook returned the outcome value '${o}', which is not in the documented mapping`,
      ),
    ];
    const u: GradebookContract = {
      ...c,
      status: problems.length ? "mismatch" : "verified",
      problems,
      verifiedAt: problems.length ? undefined : ctx.now().toISOString(),
      verifiedBy: problems.length ? undefined : ctx.actor.id,
    };
    put(u);
    rt.audit({
      actor: ctx.actor.id,
      action: problems.length ? "gradebook.contract_mismatch" : "gradebook.contract_verified",
      entity: "integration",
      entityId: "gradebook",
      data: { checked: res.checked, problems: problems.length },
    });
    return { contract: u };
  },
);
