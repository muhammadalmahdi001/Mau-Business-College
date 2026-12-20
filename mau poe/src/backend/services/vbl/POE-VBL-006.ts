import { defineService } from "../../core/service";

export interface MeetingParticipant {
  learnerId: string;
  role: "chair" | "secretary" | "member";
  contributions: number;
  actionsTaken: number;
  minutesWritten?: boolean;
}
export interface MeetingOutput {
  perLearner: Array<{
    learnerId: string;
    communication: boolean;
    teamwork: boolean;
    reasons: string[];
  }>;
  meetingValid: boolean;
  problems: string[];
}

/** Suggests communication and teamwork evidence from a simulated meeting using what each learner actually did; chairs and secretaries are held to their role duties. */
export default defineService<
  {
    meeting: {
      id: string;
      durationMin: number;
      agendaItems: number;
      minutesRecorded: boolean;
      participants: MeetingParticipant[];
    };
    minContributions: number;
    minActions: number;
    minDurationMin: number;
  },
  MeetingOutput
>(
  {
    code: "POE-VBL-006",
    name: "Link simulated business meetings to communication and teamwork criteria",
    roles: ["trainer", "internal_assessor", "system_admin"],
  },
  ({ meeting, minContributions, minActions, minDurationMin }) => {
    const problems: string[] = [];
    if (meeting.participants.length < 3)
      problems.push("a meeting needs at least three participants to show teamwork");
    if (meeting.durationMin < minDurationMin)
      problems.push(
        `the meeting lasted ${meeting.durationMin} min; at least ${minDurationMin} min is expected`,
      );
    if (!meeting.minutesRecorded) problems.push("no minutes were recorded");
    if (!meeting.participants.some((p) => p.role === "chair"))
      problems.push("no chair was appointed");
    const perLearner = meeting.participants.map((p) => {
      const reasons: string[] = [];
      const communication =
        p.contributions >= minContributions && (p.role !== "secretary" || !!p.minutesWritten);
      if (p.contributions < minContributions)
        reasons.push(
          `${p.contributions} contribution(s); ${minContributions} needed for communication`,
        );
      if (p.role === "secretary" && !p.minutesWritten)
        reasons.push("the secretary did not write the minutes");
      const teamwork = p.actionsTaken >= minActions && meeting.participants.length >= 3;
      if (p.actionsTaken < minActions)
        reasons.push(`${p.actionsTaken} action(s) taken; ${minActions} needed for teamwork`);
      return { learnerId: p.learnerId, communication, teamwork, reasons };
    });
    return { perLearner, meetingValid: problems.length === 0, problems };
  },
);
