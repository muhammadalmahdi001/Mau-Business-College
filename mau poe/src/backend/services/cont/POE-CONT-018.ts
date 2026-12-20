import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc } from "../../runtime/domain";
import type { FeedbackDoc } from "./POE-CONT-004";
import { C2 } from "../../runtime/collections";
/** What a learner is allowed to see, and how each thing is labelled. Feedback is always "provisional"; an assessor's decision is "recorded" until the portfolio reaches a verified state and the verification window closes (then "approved"); a corrected decision shows the correction. Nothing marked provisional is ever returned as a result, and a learner sees no outcome at all while the portfolio is still under review unless results are released. */
export default defineService<
  { portfolioId: string; resultsReleased?: boolean },
  {
    items: Array<{
      type: "feedback" | "decision";
      id: string;
      label: "provisional" | "recorded" | "approved" | "corrected" | "withheld";
      text: string;
      outcome?: string;
      at: string;
    }>;
    notice: string;
  }
>(
  {
    code: "POE-CONT-018",
    name: "Distinguish provisional feedback from approved results",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "qa_officer",
      "registrar",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const learner = p.learnerId === ctx.actor.id;
    if (!learner && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    const approved = ["verified", "archived"].includes(p.state);
    const items: Array<{
      type: "feedback" | "decision";
      id: string;
      label: "provisional" | "recorded" | "approved" | "corrected" | "withheld";
      text: string;
      outcome?: string;
      at: string;
    }> = [];
    for (const f of rt.store
      .list<FeedbackDoc>(C2.feedback, (x) => x.portfolioId === p.id && !x.withdrawnAt)
      .map((x) => x.doc))
      items.push({
        type: "feedback",
        id: f.id,
        label: "provisional",
        text: `${f.text} Next step: ${f.nextStep}`,
        at: f.givenAt,
      });
    for (const d of rt.store
      .list<DecisionDoc>(C.decision, (x) => x.portfolioId === p.id)
      .map((x) => x.doc)) {
      const hide = learner && !approved && !i.resultsReleased;
      items.push({
        type: "decision",
        id: d.id,
        label: hide
          ? "withheld"
          : d.status === "corrected"
            ? "corrected"
            : approved
              ? "approved"
              : "recorded",
        text: hide
          ? "An assessment decision has been recorded. Results are released after verification."
          : (d.rationale ?? ""),
        outcome: hide ? undefined : d.outcome,
        at: d.decidedAt,
      });
    }
    return {
      items: items.sort((a, b) => b.at.localeCompare(a.at)),
      notice: approved
        ? "Approved results are final unless an appeal succeeds."
        : "Feedback is provisional guidance. Results become approved only after verification.",
    };
  },
);
