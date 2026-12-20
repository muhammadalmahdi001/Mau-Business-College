import { defineService } from "../../core/service";
import { Problems, isoOk } from "../../core/validate";
export default defineService<
  {
    openedOn: string;
    submittedOn?: string;
    programmeStart: string;
    programmeEnd?: string;
    deadline?: string;
  },
  { valid: boolean; problems: string[]; late: boolean; daysOpen?: number }
>(
  { code: "POE-ID-008", name: "Capture portfolio opening and submission dates", roles: "any" },
  ({ openedOn, submittedOn, programmeStart, programmeEnd, deadline }) => {
    const p = new Problems();
    p.check(isoOk(openedOn), "opening date invalid");
    p.check(openedOn >= programmeStart, "opened before programme start");
    if (programmeEnd) p.check(openedOn <= programmeEnd, "opened after programme end");
    if (submittedOn) {
      p.check(isoOk(submittedOn), "submission date invalid");
      p.check(submittedOn >= openedOn, "submitted before it was opened");
    }
    const late = !!(submittedOn && deadline && submittedOn > deadline);
    return {
      valid: p.ok,
      problems: p.list,
      late,
      daysOpen:
        submittedOn && isoOk(submittedOn) && isoOk(openedOn)
          ? Math.floor((Date.parse(submittedOn) - Date.parse(openedOn)) / 86400000)
          : undefined,
    };
  },
);
