import { defineService } from "../../core/service";
/** Oral assessment record: who asked what, candidate's response status per question, recording present, duration plausible, panel independence, and consent for recording. A rating without a question, or "competent" with no recorded response summary, is flagged. */
export default defineService<
  {
    session: {
      candidateId: string;
      date: string;
      panel: string[];
      trainerIds: string[];
      recordingEvidenceId?: string;
      consentToRecord: boolean;
      startedAt: string;
      endedAt: string;
      questions: Array<{
        id: string;
        text: string;
        response?: string;
        rating?: "competent" | "not_yet";
      }>;
    };
    minMinutes?: number;
    minQuestions?: number;
  },
  {
    valid: boolean;
    problems: string[];
    warnings: string[];
    competentCount: number;
    notYetCount: number;
    unanswered: string[];
  }
>(
  {
    code: "POE-CDACC-011",
    name: "Support oral assessment records where required",
    roles: ["internal_assessor", "external_assessor", "programme_coordinator"],
  },
  ({ session: s, minMinutes = 10, minQuestions = 3 }) => {
    const problems: string[] = [];
    const warnings: string[] = [];
    if (!s.panel.length) problems.push("no assessor recorded");
    if (s.panel.some((p) => s.trainerIds.includes(p)))
      warnings.push("an assessor also trained this candidate");
    const mins = (Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 60000;
    if (!(mins > 0)) problems.push("end time is not after start time");
    else if (mins < minMinutes)
      problems.push(`session lasted ${Math.round(mins)} min; at least ${minMinutes} expected`);
    if (s.questions.length < minQuestions)
      problems.push(`only ${s.questions.length} question(s); at least ${minQuestions} expected`);
    if (!s.consentToRecord && s.recordingEvidenceId)
      problems.push("a recording is attached but consent to record is not ticked");
    if (s.consentToRecord && !s.recordingEvidenceId)
      warnings.push("consent given but no recording attached");
    const un: string[] = [];
    for (const q of s.questions) {
      if (!q.text.trim()) problems.push(`question ${q.id} has no text`);
      if (!q.response?.trim()) un.push(q.id);
      if (q.rating && !q.response?.trim())
        problems.push(`question ${q.id} is rated without a recorded response`);
      if (!q.rating) warnings.push(`question ${q.id} has no rating`);
    }
    return {
      valid: !problems.length,
      problems,
      warnings,
      competentCount: s.questions.filter((q) => q.rating === "competent").length,
      notYetCount: s.questions.filter((q) => q.rating === "not_yet").length,
      unanswered: un,
    };
  },
);
