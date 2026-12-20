import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { DecisionDoc } from "../../runtime/domain";
export interface AssessmentTool {
  id: string;
  name: string;
  version: string;
  method: string;
  approvedBy?: string;
  approvedAt?: string;
  retired?: boolean;
  documentRef?: string;
}
type In =
  | { op: "register"; tool: Omit<AssessmentTool, "approvedBy" | "approvedAt" | "retired"> }
  | { op: "approve"; id: string }
  | { op: "link"; decisionId: string; toolId: string }
  | { op: "audit"; portfolioId?: string };
/** Every decision must record the assessment tool used (observation checklist, marking guide, oral question set…) in its approved version. `register` + `approve` (a different person approves) maintain the tool register; `link` ties a decision to an approved, non-retired tool (once; a change is a correction); `audit` lists decisions with no tool or a retired/unapproved one. */
export default defineService<In, any>(
  {
    code: "POE-ASMT-038",
    name: "Record the assessment tool used for every decision",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "external_assessor",
      "programme_coordinator",
      "qa_officer",
      "internal_verifier",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C2.tools;
    const now = ctx.now().toISOString();
    const key = (id: string, v: string) => `${id}@${v}`;
    if (i.op === "audit") {
      const tools = new Map(rt.store.list<AssessmentTool>(col).map((x) => [x.id, x.doc]));
      const ds = rt.store
        .list<
          DecisionDoc & { toolRef?: string }
        >(C.decision, (d) => d.status === "final" && (!i.portfolioId || d.portfolioId === i.portfolioId))
        .map((x) => x.doc);
      const bad = ds
        .map((d) => {
          const t = d.toolRef ? tools.get(d.toolRef) : undefined;
          return {
            decisionId: d.id,
            portfolioId: d.portfolioId,
            problem: !d.toolRef
              ? "no tool recorded"
              : !t
                ? "tool not in the register"
                : !t.approvedAt
                  ? "tool was not approved"
                  : t.retired
                    ? "tool has been retired"
                    : null,
          };
        })
        .filter((x) => x.problem);
      return { decisions: ds.length, withoutValidTool: bad.length, problems: bad };
    }
    if (i.op === "register") {
      const t = i.tool;
      ensure(
        /^[A-Za-z0-9._-]{2,40}$/.test(t.id) && /^[\w.-]{1,20}$/.test(t.version),
        "tool id/version are invalid",
      );
      ensure(t.name.trim().length >= 3, "name the tool");
      const k = key(t.id, t.version);
      if (rt.store.get(col, k))
        throw conflict("that version is already registered; bump the version");
      rt.store.put(col, k, { ...t, name: t.name.trim() } satisfies AssessmentTool);
      rt.audit({ actor: ctx.actor.id, action: "tool.registered", entity: "tool", entityId: k });
      return { toolRef: k };
    }
    if (i.op === "approve") {
      const t = rt.store.get<AssessmentTool & { registeredBy?: string }>(col, i.id);
      if (!t) throw notFound("tool not found; use id@version");
      if (t.approvedAt) throw conflict("already approved");
      ensure(
        ctx.actor.roles.some((r) => ["programme_coordinator", "qa_officer"].includes(r)),
        "a coordinator or QA officer approves tools",
      );
      rt.store.put(col, i.id, { ...t, approvedBy: ctx.actor.id, approvedAt: now });
      rt.audit({ actor: ctx.actor.id, action: "tool.approved", entity: "tool", entityId: i.id });
      return { approved: true };
    }
    const d = rt.store.get<DecisionDoc & { toolRef?: string }>(C.decision, i.decisionId);
    if (!d) throw notFound("decision not found");
    if (d.decidedBy !== ctx.actor.id)
      throw forbidden("only the assessor who made the decision records its tool");
    if (d.toolRef)
      throw conflict(
        `a tool (${d.toolRef}) is already recorded; correct the decision to change it`,
      );
    const t = rt.store.get<AssessmentTool>(col, i.toolId);
    if (!t) throw notFound("tool not found; use id@version");
    ensure(!!t.approvedAt, "that tool version has not been approved");
    ensure(!t.retired, "that tool version is retired");
    rt.store.put(C.decision, d.id, { ...d, toolRef: i.toolId });
    rt.audit({
      actor: ctx.actor.id,
      action: "decision.tool_recorded",
      entity: "decision",
      entityId: d.id,
      data: { toolRef: i.toolId },
    });
    return { linked: true };
  },
);
