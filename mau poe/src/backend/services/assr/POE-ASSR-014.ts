import { defineService, ensure, forbidden } from "../../core/service";

export interface ClarificationRequest {
  id: string;
  evidenceId: string;
  learnerId: string;
  askedBy: string;
  question: string;
  askedAt: string;
  dueAt: string;
  status: "open" | "answered" | "closed";
  answer?: string;
  answeredAt?: string;
  closedAt?: string;
}
export interface ClarificationOutput {
  request: ClarificationRequest;
  overdue: boolean;
  hoursToDue: number | null;
}

/** Lifecycle of an assessor's clarification request: the learner answers, only the asker closes, and overdue requests are flagged. */
export default defineService<
  { request: ClarificationRequest; action: "answer" | "close" | "check"; text?: string },
  ClarificationOutput
>(
  {
    code: "POE-ASSR-014",
    name: "Support requests for clarification or questioning",
    roles: ["internal_assessor", "rpl_assessor", "student"],
  },
  ({ request, action, text }, ctx) => {
    let r = { ...request };
    if (action === "answer") {
      if (ctx.actor.id !== r.learnerId)
        throw forbidden("only the learner who was asked can answer");
      ensure(r.status === "open", `request is ${r.status}; it can only be answered while open`);
      ensure((text ?? "").trim().length >= 5, "the answer needs at least 5 characters");
      r = { ...r, status: "answered", answer: text!.trim(), answeredAt: ctx.now().toISOString() };
    } else if (action === "close") {
      if (ctx.actor.id !== r.askedBy)
        throw forbidden("only the assessor who asked can close the request");
      ensure(r.status === "answered", "a request can be closed only after it has been answered");
      r = { ...r, status: "closed", closedAt: ctx.now().toISOString() };
    }
    const now = ctx.now().getTime();
    const overdue = r.status === "open" && now > Date.parse(r.dueAt);
    return {
      request: r,
      overdue,
      hoursToDue:
        r.status === "open" ? Math.round(((Date.parse(r.dueAt) - now) / 3600000) * 10) / 10 : null,
    };
  },
);
