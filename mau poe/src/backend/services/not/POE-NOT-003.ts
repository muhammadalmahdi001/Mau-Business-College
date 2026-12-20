import { defineService } from "../../core/service";
export default defineService<
  {
    dueOn: string;
    asOf: string;
    remindersAtDays?: number[];
    alreadySentDays?: number[];
    submitted: boolean;
  },
  {
    send: boolean;
    daysLeft: number;
    reminderDay?: number;
    tone: "friendly" | "urgent" | "overdue" | "none";
  }
>(
  { code: "POE-NOT-003", name: "Notify learners of upcoming deadlines", roles: "any" },
  ({ dueOn, asOf, remindersAtDays = [14, 7, 3, 1], alreadySentDays = [], submitted }) => {
    const left = Math.floor((Date.parse(dueOn) - Date.parse(asOf.slice(0, 10))) / 86400000);
    if (submitted) return { send: false, daysLeft: left, tone: "none" };
    if (left < 0)
      return {
        send: !alreadySentDays.includes(-1),
        daysLeft: left,
        reminderDay: -1,
        tone: "overdue",
      };
    const band = remindersAtDays.filter((d) => left <= d).sort((a, b) => a - b)[0];
    const send = band !== undefined && !alreadySentDays.includes(band);
    return {
      send,
      daysLeft: left,
      reminderDay: send ? band : undefined,
      tone: !send ? "none" : band <= 3 ? "urgent" : "friendly",
    };
  },
);
