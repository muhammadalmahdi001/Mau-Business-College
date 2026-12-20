import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    decisionNotifiedAt: string;
    lodgedAt: string;
    windowDays: number;
    excludeWeekends?: boolean;
    lateReason?: string;
  },
  { withinTime: boolean; deadline: string; lateAccepted: boolean; needsDiscretion: boolean }
>(
  {
    code: "POE-APPEAL-004",
    name: "Enforce configured appeal deadlines",
    roles: "any",
    covers: ["POE-APPEAL-005"],
  },
  ({ decisionNotifiedAt, lodgedAt, windowDays, excludeWeekends, lateReason }) => {
    ensure(windowDays > 0, "window must be positive");
    let d = new Date(decisionNotifiedAt);
    let left = windowDays;
    while (left > 0) {
      d = new Date(d.getTime() + 86400000);
      if (!excludeWeekends || (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)) left--;
    }
    const dl = d.toISOString();
    const within = new Date(lodgedAt).getTime() <= d.getTime();
    return {
      withinTime: within,
      deadline: dl,
      lateAccepted: false,
      needsDiscretion: !within && (lateReason ?? "").trim().length >= 20,
    };
  },
);
