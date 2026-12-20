import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    instructions: {
      taskTitle: string;
      whatToDo: string;
      whatToSubmit: string[];
      assessedCriteria: string[];
      timeAllowedMin: number;
      resourcesAllowed: string[];
      aiPolicy: "prohibited" | "permitted_with_disclosure" | "permitted";
      reassessmentInfo: string;
      adjustmentsInfo: string;
      dueOn?: string;
    };
  },
  { valid: boolean; problems: string[]; readabilityWordsPerSentence: number }
>(
  {
    code: "POE-ASMT-004",
    name: "Record assessment instructions for learners",
    roles: ["trainer", "internal_assessor", "qa_officer"],
  },
  ({ instructions: i }) => {
    const p = new Problems();
    p.check(i.taskTitle.trim().length >= 5, "title required");
    p.check(words(i.whatToDo) >= 20, "explain what the learner must do (20+ words)");
    p.check(i.whatToSubmit.length > 0, "say what must be submitted");
    p.check(i.assessedCriteria.length > 0, "tell learners which criteria are assessed");
    p.check(i.timeAllowedMin > 0, "time allowed required");
    p.check(words(i.reassessmentInfo) >= 5, "explain reassessment arrangements");
    p.check(words(i.adjustmentsInfo) >= 5, "explain how to request adjustments");
    const sentences = i.whatToDo.split(/[.!?]+/).filter((s) => s.trim());
    const wps = sentences.length ? Math.round((words(i.whatToDo) / sentences.length) * 10) / 10 : 0;
    p.check(wps <= 30, "sentences are too long for learner instructions (average over 30 words)");
    return { valid: p.ok, problems: p.list, readabilityWordsPerSentence: wps };
  },
);
