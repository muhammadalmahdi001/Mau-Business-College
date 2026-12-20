import { defineService } from "../../core/service";
import { words } from "../../core/validate";

export interface FeedbackInput {
  text: string;
  kind: "formative" | "summative";
  criterionRefs: string[];
  nextSteps: string[];
  outcomeIsCompetent?: boolean;
  minWords?: number;
}
export interface FeedbackOutput {
  acceptable: boolean;
  problems: string[];
  status: "provisional" | "final";
  wordsPerSentence: number;
  wordCount: number;
}

/** Quality-checks learner-facing assessor feedback: specific, tied to criteria, actionable when not yet competent, and labelled provisional or final. */
export default defineService<FeedbackInput, FeedbackOutput>(
  {
    code: "POE-ASSR-016",
    name: "Support assessor feedback",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "trainer"],
  },
  ({ text, kind, criterionRefs, nextSteps, outcomeIsCompetent, minWords = 20 }) => {
    const problems: string[] = [];
    const wordCount = words(text);
    if (wordCount < minWords)
      problems.push(`feedback has ${wordCount} words; at least ${minWords} are expected`);
    if (criterionRefs.length === 0) problems.push("link the feedback to at least one criterion");
    if (outcomeIsCompetent === false && nextSteps.filter((s) => s.trim().length >= 10).length === 0)
      problems.push("give at least one concrete next step when the outcome is not yet competent");
    if (/\b(lazy|stupid|useless|hopeless)\b/i.test(text))
      problems.push("feedback contains language about the person rather than the work");
    if (/\b(internal only|do not share with learner)\b/i.test(text))
      problems.push("feedback is marked internal but is addressed to the learner");
    const sentences = text.split(/[.!?]+\s/).filter((s) => s.trim()).length || 1;
    return {
      acceptable: problems.length === 0,
      problems,
      status: kind === "formative" ? "provisional" : "final",
      wordsPerSentence: Math.round((wordCount / sentences) * 10) / 10,
      wordCount,
    };
  },
);
