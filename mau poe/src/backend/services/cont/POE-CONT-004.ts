import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export interface FeedbackDoc {
  id: string;
  portfolioId: string;
  evidenceId?: string;
  taskId?: string;
  criterionId?: string;
  from: string;
  text: string;
  nextStep: string;
  givenAt: string;
  provisional: true;
  acknowledgedAt?: string;
  learnerReply?: string;
  withdrawnAt?: string;
}
type In =
  | {
      op: "give";
      portfolioId: string;
      evidenceId?: string;
      taskId?: string;
      criterionId?: string;
      text: string;
      nextStep: string;
    }
  | { op: "acknowledge"; id: string; reply?: string }
  | { op: "withdraw"; id: string; reason: string }
  | { op: "list"; portfolioId: string };
/** Formative feedback: written by the assigned assessor or trainer DURING training, always labelled provisional (it is not a decision and cannot be used as one — see CONT-018). Must say what was good/what to fix and a concrete next step; no outcome words ("competent", "pass", "fail") so it cannot be mistaken for a result. The learner acknowledges and may reply. */
const RESULT_WORDS =
  /\b(not yet competent|competent|passed?|failed?|distinction|credit|merit|result|grade[d]?)\b/i;
export default defineService<In, any>(
  {
    code: "POE-CONT-004",
    name: "Record formative feedback",
    roles: ["trainer", "internal_assessor", "rpl_assessor", "student", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C2.feedback;
    const now = ctx.now().toISOString();
    const portfolio = (id: string) => {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, id);
      if (!p) throw notFound("portfolio not found");
      return p;
    };
    if (i.op === "list") {
      const p = portfolio(i.portfolioId);
      if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
        throw forbidden("not your portfolio");
      return {
        feedback: rt.store
          .list<FeedbackDoc>(col, (f) => f.portfolioId === p.id && !f.withdrawnAt)
          .map((x) => x.doc)
          .sort((a, b) => b.givenAt.localeCompare(a.givenAt)),
        label: "provisional feedback — not an assessment result",
      };
    }
    if (i.op === "give") {
      const p = portfolio(i.portfolioId);
      const ok =
        p.assessorId === ctx.actor.id ||
        p.trainerId === ctx.actor.id ||
        ctx.actor.roles.includes("programme_coordinator");
      if (!ok) throw forbidden("only the learner's trainer or assigned assessor gives feedback");
      if (p.learnerId === ctx.actor.id) throw forbidden("you cannot give yourself feedback");
      const text = i.text.trim();
      const next = i.nextStep.trim();
      ensure(text.split(/\s+/).length >= 8, "feedback needs at least 8 words");
      ensure(next.split(/\s+/).length >= 3, "give a concrete next step");
      ensure(
        !RESULT_WORDS.test(text + " " + next),
        "formative feedback must not state a result; describe what to improve instead",
      );
      const id = `FB-${String(rt.store.nextSeq("feedback.seq")).padStart(7, "0")}`;
      const f: FeedbackDoc = {
        id,
        portfolioId: p.id,
        evidenceId: i.evidenceId,
        taskId: i.taskId,
        criterionId: i.criterionId,
        from: ctx.actor.id,
        text,
        nextStep: next,
        givenAt: now,
        provisional: true,
      };
      rt.store.put(col, id, f);
      rt.bus.publish(
        "feedback.given",
        { feedbackId: id, portfolioId: p.id, learnerId: p.learnerId, userId: p.learnerId },
        { actor: ctx.actor.id, entity: { kind: "feedback", id } },
      );
      return { feedback: f };
    }
    const f = rt.store.get<FeedbackDoc>(col, i.id);
    if (!f) throw notFound("feedback not found");
    const p = portfolio(f.portfolioId);
    if (i.op === "withdraw") {
      if (f.from !== ctx.actor.id) throw forbidden("only the author withdraws feedback");
      ensure(i.reason.trim().length >= 5, "give a reason");
      rt.store.put(col, f.id, { ...f, withdrawnAt: now });
      rt.audit({
        actor: ctx.actor.id,
        action: "feedback.withdrawn",
        entity: "feedback",
        entityId: f.id,
        data: { reason: i.reason },
      });
      return { withdrawn: true };
    }
    if (p.learnerId !== ctx.actor.id) throw forbidden("only the learner acknowledges feedback");
    if (f.acknowledgedAt) throw conflict("already acknowledged");
    rt.store.put(col, f.id, {
      ...f,
      acknowledgedAt: now,
      learnerReply: i.reply?.trim().slice(0, 2000),
    });
    return { acknowledged: true };
  },
);
