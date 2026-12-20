import { defineService, ensure } from "../../core/service";

export interface SupervisorItem {
  id: string;
  label: string;
  scope: "observe" | "rate_competence";
  result?: "seen" | "not_seen" | "unable_to_say";
  note?: string;
}
export interface SupervisorChecklistOutput {
  accepted: string[];
  refused: Array<{ id: string; why: string }>;
  outstanding: string[];
  forAssessorOnly: string[];
  corroboratesOnly: true;
}

/** A supervisor can record what they saw; items that require judging competence are refused and left for the assessor, so the checklist only ever corroborates. */
export default defineService<
  {
    items: SupervisorItem[];
    supervisorId: string;
    authorisedScopes: Array<"observe" | "rate_competence">;
  },
  SupervisorChecklistOutput
>(
  {
    code: "POE-WORK-008",
    name: "Support supervisor observation checklists",
    roles: ["attachment_supervisor", "employer_rep"],
  },
  ({ items, supervisorId, authorisedScopes }, ctx) => {
    ensure(
      ctx.actor.id === supervisorId,
      "the checklist is completed by the supervisor named on it",
    );
    const accepted: string[] = [];
    const refused: SupervisorChecklistOutput["refused"] = [];
    const outstanding: string[] = [];
    for (const i of items) {
      if (!i.result) {
        outstanding.push(i.id);
        continue;
      }
      if (!authorisedScopes.includes(i.scope) || i.scope === "rate_competence") {
        refused.push({
          id: i.id,
          why: "judging competence is the assessor's decision, not the supervisor's",
        });
        continue;
      }
      if (i.result !== "seen" && (i.note ?? "").trim().length < 5) {
        refused.push({ id: i.id, why: `explain why it was '${i.result.replace(/_/g, " ")}'` });
        continue;
      }
      accepted.push(i.id);
    }
    return {
      accepted,
      refused,
      outstanding,
      forAssessorOnly: items.filter((i) => i.scope === "rate_competence").map((i) => i.id),
      corroboratesOnly: true,
    };
  },
);
