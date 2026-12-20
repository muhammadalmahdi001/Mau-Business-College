import { defineService } from "../../core/service";
export default defineService<
  {
    flag: {
      key: string;
      enabled: boolean;
      roles?: string[];
      programmeIds?: string[];
      rolloutPct?: number;
      killSwitch?: boolean;
    };
    context: { roles: string[]; programmeId?: string; userBucket: number };
  },
  { on: boolean; reason: string }
>(
  { code: "POE-ADM-021", name: "Support controlled feature flags", roles: "any" },
  ({ flag: f, context: c }) => {
    if (f.killSwitch) return { on: false, reason: "kill switch engaged" };
    if (!f.enabled) return { on: false, reason: "disabled" };
    if (f.roles?.length && !c.roles.some((r) => f.roles?.includes(r)))
      return { on: false, reason: "role not targeted" };
    if (f.programmeIds?.length && (!c.programmeId || !f.programmeIds.includes(c.programmeId)))
      return { on: false, reason: "programme not targeted" };
    if (f.rolloutPct !== undefined && c.userBucket % 100 >= f.rolloutPct)
      return { on: false, reason: "outside rollout percentage" };
    return { on: true, reason: "enabled" };
  },
);
