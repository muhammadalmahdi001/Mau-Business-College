import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
import type { Reflection } from "./reflection-core";
export interface AiPolicy {
  allowedUses: string[];
  prohibitedUses: string[];
  disclosureRequiredFor: Array<"reflection" | "written_work" | "all">;
  maxToolsListed: number;
}
export const DEFAULT_POLICY: AiPolicy = {
  allowedUses: [
    "spelling_grammar",
    "translation",
    "brainstorming",
    "explaining_concepts",
    "formatting",
  ],
  prohibitedUses: [
    "writing_whole_text",
    "generating_evidence",
    "impersonating_workplace_record",
    "answering_assessment_questions",
  ],
  disclosureRequiredFor: ["reflection", "written_work"],
  maxToolsListed: 5,
};
type In =
  | { op: "policy" }
  | { op: "set_policy"; policy: AiPolicy }
  | {
      op: "declare";
      portfolioId: string;
      evidenceId?: string;
      kind: Reflection["kind"];
      used: boolean;
      tools?: string[];
      uses?: string[];
      howUsed?: string;
    }
  | { op: "report"; portfolioId: string };
/**
 * Disclosure of permitted AI assistance. The policy (what is allowed / prohibited) is configuration; `declare` records, against a specific reflection, whether AI was used, which tools and
 * which allowed uses — and REFUSES a declaration that lists a prohibited use (the learner is told to redo that part themselves rather than being able to "disclose their way" around the rule).
 * "No AI used" is also a recorded declaration. `report` lists reflections with no declaration where one is required.
 */
export default defineService<In, any>(
  {
    code: "POE-REF-013",
    name: "Support disclosure of permitted AI assistance where required",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "qa_officer",
      "institution_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const policy = { ...DEFAULT_POLICY, ...(rt.store.get<AiPolicy>(C.config, "ai.policy") ?? {}) };
    if (i.op === "policy") return { policy };
    if (i.op === "set_policy") {
      ensure(
        ctx.actor.roles.some((r) =>
          ["institution_admin", "programme_coordinator", "qa_officer"].includes(r),
        ),
        "only an administrator, coordinator or QA officer sets the AI policy",
      );
      const p = i.policy;
      ensure(
        p.allowedUses.every((u) => /^[a-z_]{3,40}$/.test(u)) &&
          p.prohibitedUses.every((u) => /^[a-z_]{3,40}$/.test(u)),
        "use lowercase_with_underscores for uses",
      );
      ensure(
        !p.allowedUses.some((u) => p.prohibitedUses.includes(u)),
        "a use cannot be both allowed and prohibited",
      );
      ensure(p.maxToolsListed >= 1 && p.maxToolsListed <= 20, "maxToolsListed must be 1-20");
      rt.store.put(C.config, "ai.policy", p);
      rt.audit({
        actor: ctx.actor.id,
        action: "config.ai_policy_changed",
        entity: "config",
        entityId: "ai.policy",
      });
      return { policy: p };
    }
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const own = p.learnerId === ctx.actor.id;
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (!own && !staff) throw forbidden("not your portfolio");
    if (i.op === "report") {
      const need = policy.disclosureRequiredFor;
      const refl = rt.store
        .list<Reflection>(C2.reflections, (r) => r.portfolioId === p.id)
        .map((x) => x.doc);
      const missing =
        need.includes("reflection") || need.includes("all")
          ? refl.filter((r) => !r.aiAssistance).map((r) => ({ id: r.id, kind: r.kind }))
          : [];
      return {
        reflections: refl.length,
        disclosed: refl.filter((r) => r.aiAssistance).length,
        aiUsed: refl.filter((r) => r.aiAssistance?.used).length,
        missingDisclosure: missing,
      };
    }
    if (!own) throw forbidden("only the learner declares their own AI use");
    const key = `${p.id}:${i.evidenceId ?? "-"}:${i.kind}`;
    const r = rt.store.get<Reflection>(C2.reflections, key);
    if (!r) throw notFound("save the reflection first, then declare how it was written");
    if (!["draft", "active", "returned"].includes(p.state))
      throw conflict(`portfolio is ${p.state}`);
    if (!i.used) {
      rt.store.put(C2.reflections, key, {
        ...r,
        aiAssistance: { used: false, tools: [], howUsed: "", declaredAt: ctx.now().toISOString() },
      });
      return { recorded: true, used: false };
    }
    const uses = i.uses ?? [];
    ensure(uses.length > 0, "say what you used it for");
    const bad = uses.filter((u) => policy.prohibitedUses.includes(u));
    if (bad.length)
      throw conflict(
        `these uses are not permitted: ${bad.join(", ")}. Write that part yourself and declare again.`,
      );
    const unknown = uses.filter((u) => !policy.allowedUses.includes(u));
    ensure(!unknown.length, `not on the list of permitted uses: ${unknown.join(", ")}`);
    const tools = (i.tools ?? []).map((t) => t.trim()).filter(Boolean);
    ensure(
      tools.length >= 1 && tools.length <= policy.maxToolsListed,
      `name 1-${policy.maxToolsListed} tools`,
    );
    ensure(
      (i.howUsed ?? "").trim().split(/\s+/).length >= 6,
      "describe in at least 6 words how you used it",
    );
    rt.store.put(C2.reflections, key, {
      ...r,
      aiAssistance: {
        used: true,
        tools,
        howUsed: i.howUsed!.trim(),
        declaredAt: ctx.now().toISOString(),
      },
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "reflection.ai_declared",
      entity: "portfolio",
      entityId: p.id,
      data: { kind: i.kind, uses },
    });
    return { recorded: true, used: true, uses, tools };
  },
);
