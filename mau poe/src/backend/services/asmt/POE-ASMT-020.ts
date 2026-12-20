import { defineService, ensure, forbidden } from "../../core/service";
export interface Tool {
  id: string;
  version: number;
  status: "draft" | "in_validation" | "approved" | "retired";
  authorId: string;
  validatedBy?: string;
  approvedBy?: string;
}
const NEXT: Record<string, string[]> = {
  draft: ["in_validation"],
  in_validation: ["approved", "draft"],
  approved: ["retired"],
  retired: [],
};
/** Approval workflow with separation of duties: author != validator != approver. */
export default defineService<{ tool: Tool; to: Tool["status"]; note?: string }, Tool>(
  {
    code: "POE-ASMT-020",
    name: "Support assessment tool approval workflows",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator", "internal_assessor"],
    covers: ["POE-ASMT-021", "POE-ASMT-036"],
  },
  ({ tool, to }, ctx) => {
    ensure((NEXT[tool.status] ?? []).includes(to), `tool cannot move ${tool.status} -> ${to}`);
    if (to === "approved") {
      ensure(!!tool.validatedBy, "tool must be validated before approval");
      if (ctx.actor.id === tool.authorId || ctx.actor.id === tool.validatedBy)
        throw forbidden("approver must differ from author and validator");
      return { ...tool, status: to, approvedBy: ctx.actor.id };
    }
    if (to === "in_validation") {
      if (ctx.actor.id === tool.authorId) throw forbidden("validator must differ from the author");
      return { ...tool, status: to, validatedBy: ctx.actor.id };
    }
    return { ...tool, status: to };
  },
);
