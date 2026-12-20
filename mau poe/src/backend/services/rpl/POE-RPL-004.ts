import { defineService } from "../../core/service";
export default defineService<
  {
    experiences: Array<{
      employer: string;
      role: string;
      from: string;
      to?: string;
      referee: { name: string; contact: string; contactedOn?: string; confirmed?: boolean };
    }>;
    asOf: string;
  },
  {
    totalMonths: number;
    overlaps: Array<{ a: string; b: string }>;
    unverifiedReferees: string[];
    problems: string[];
  }
>(
  {
    code: "POE-RPL-004",
    name: "Capture workplace experience references",
    roles: ["student", "rpl_assessor"],
  },
  ({ experiences, asOf }) => {
    const problems: string[] = [];
    const ivs = experiences.map((e) => ({ e, s: Date.parse(e.from), t: Date.parse(e.to ?? asOf) }));
    for (const { e, s, t } of ivs) {
      if (isNaN(s) || t < s) problems.push(`${e.employer}: invalid dates`);
      if (!/\S+@\S+\.\S+|\+?\d[\d\s-]{7,}/.test(e.referee.contact))
        problems.push(`${e.employer}: referee contact invalid`);
    }
    const overlaps: Array<{ a: string; b: string }> = [];
    for (let i = 0; i < ivs.length; i++)
      for (let j = i + 1; j < ivs.length; j++)
        if (ivs[i].s < ivs[j].t && ivs[j].s < ivs[i].t)
          overlaps.push({ a: ivs[i].e.employer, b: ivs[j].e.employer });
    const merged = [...ivs]
      .sort((a, b) => a.s - b.s)
      .reduce<Array<[number, number]>>((m, x) => {
        const l = m[m.length - 1];
        if (l && x.s <= l[1]) l[1] = Math.max(l[1], x.t);
        else m.push([x.s, x.t]);
        return m;
      }, []);
    const months = Math.round(merged.reduce((a, [s, t]) => a + (t - s), 0) / (30.4375 * 86400000));
    return {
      totalMonths: months,
      overlaps,
      unverifiedReferees: experiences.filter((e) => !e.referee.confirmed).map((e) => e.employer),
      problems,
    };
  },
);
