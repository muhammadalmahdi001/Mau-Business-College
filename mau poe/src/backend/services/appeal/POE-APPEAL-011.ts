import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface AppealOutcomeNotice {
  appealRef: string;
  learnerName: string;
  overall: "upheld" | "partly_upheld" | "not_upheld";
  summary: string;
  reassessmentDueOn?: string;
  furtherReviewBody?: string;
  furtherReviewDeadline?: string;
}
export interface AppealNoticeOutput {
  to: string;
  subject: string;
  body: string;
  dedupeKey: string;
  statesFurtherRights: boolean;
}

/** Composes the appeal outcome letter: plain statement of the result, reassessment dates when upheld, and the next level of review when not upheld. */
export default defineService<
  { learnerId: string; notice: AppealOutcomeNotice },
  AppealNoticeOutput
>(
  {
    code: "POE-APPEAL-011",
    name: "Notify the learner of the outcome",
    roles: ["programme_coordinator", "qa_officer", "registrar", "system_admin"],
  },
  ({ learnerId, notice: n }) => {
    ensure(n.summary.trim().length >= 30, "the summary needs at least 30 characters");
    if (n.overall !== "not_upheld")
      ensure(!!n.reassessmentDueOn, "an upheld appeal notice must give the reassessment date");
    if (n.overall === "not_upheld")
      ensure(
        !!n.furtherReviewBody && !!n.furtherReviewDeadline,
        "a not-upheld notice must say where and by when the learner can seek further review",
      );
    const result = { upheld: "upheld", partly_upheld: "partly upheld", not_upheld: "not upheld" }[
      n.overall
    ];
    const lines = [
      `Dear ${n.learnerName},`,
      "",
      `Your appeal ${n.appealRef} has been ${result}.`,
      "",
      n.summary.trim(),
    ];
    if (n.overall !== "not_upheld")
      lines.push("", `Your reassessment is due on ${n.reassessmentDueOn!.slice(0, 10)}.`);
    else
      lines.push(
        "",
        `If you remain dissatisfied you may ask ${n.furtherReviewBody} to review the process by ${n.furtherReviewDeadline!.slice(0, 10)}.`,
      );
    return {
      to: learnerId,
      subject: `Appeal ${n.appealRef}: outcome`,
      body: lines.join("\n"),
      dedupeKey: sha256Hex(`${n.appealRef}|${n.overall}`).slice(0, 24),
      statesFurtherRights: n.overall === "not_upheld",
    };
  },
);
