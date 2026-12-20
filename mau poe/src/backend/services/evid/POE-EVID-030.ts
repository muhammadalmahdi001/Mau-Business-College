import { defineService } from "../../core/service";
export default defineService<
  {
    individual: boolean;
    teamSize?: number;
    contributionStatement?: string;
    teammateConfirmations?: string[];
  },
  { acceptable: boolean; problems: string[] }
>(
  { code: "POE-EVID-030", name: "Record the learner's contribution to team work", roles: "any" },
  (i) => {
    const p: string[] = [];
    if (!i.individual) {
      if ((i.teamSize ?? 0) < 2) p.push("team size must be at least 2 for collaborative evidence");
      if ((i.contributionStatement ?? "").trim().split(/\s+/).filter(Boolean).length < 25)
        p.push("contribution statement must be at least 25 words");
      if (!i.teammateConfirmations?.length)
        p.push("at least one teammate/supervisor confirmation is expected");
    }
    return { acceptable: p.length === 0, problems: p };
  },
);
