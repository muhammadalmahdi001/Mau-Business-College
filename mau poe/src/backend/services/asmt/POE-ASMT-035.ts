import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    record: { type: "formative" | "summative"; outcome?: string; feedbackOnly?: boolean };
    asDecision: boolean;
  },
  { allowed: boolean; reason: string }
>(
  {
    code: "POE-ASMT-035",
    name: "Separate formative assessment records from summative decisions",
    roles: "any",
    covers: ["POE-CONT-018"],
  },
  ({ record, asDecision }) => {
    if (asDecision && record.type === "formative")
      return {
        allowed: false,
        reason:
          "formative records cannot be promoted to summative decisions; conduct a summative assessment event",
      };
    ensure(
      !(record.type === "summative" && record.feedbackOnly),
      "summative record needs an outcome",
    );
    return { allowed: true, reason: "ok" };
  },
);
